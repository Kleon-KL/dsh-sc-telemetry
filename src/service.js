/** Single owner of the gRPC stream, normalized snapshot, alerts, history and recorder. */

import grpc from './grpc-client.js';
import { EventEmitter } from 'node:events';
import { decodeStreamResponse, WIRE_FIELDS } from './codec.js';
import { normalizeFrame, publicSnapshot, ownerKey, STALE_AFTER_MS } from './normalize.js';
import { AlertTracker, DEFAULT_THRESHOLDS } from './alerts.js';
import { History, DEFAULT_HISTORY_MINUTES } from './sampler.js';
import { Recorder, recapRecording } from './recorder.js';

export const TARGET_HOST = '127.0.0.1';
export const DEFAULT_PORT = 2942;
export const METHOD_STREAM = '/sc.game.telemetry.v1.GameTelemetryService/TelemetryStream';
export const BACKOFF_INITIAL_MS = 500;
export const BACKOFF_MAX_MS = 10000;
const MAX_CONSECUTIVE_DECODE_ERRORS = 20;
const GRPC_UNAUTHENTICATED = grpc.status.UNAUTHENTICATED;
const GRPC_PERMISSION_DENIED = grpc.status.PERMISSION_DENIED;
const GRPC_UNIMPLEMENTED = grpc.status.UNIMPLEMENTED;
const GRPC_CANCELLED = grpc.status.CANCELLED;

export function normalizePort(v, fallback = DEFAULT_PORT) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback;
  return n;
}

export function normalizeThresholds(raw = {}) {
  const t = { ...DEFAULT_THRESHOLDS };
  for (const k of Object.keys(DEFAULT_THRESHOLDS)) {
    const v = Number(raw?.[k]);
    if (Number.isFinite(v) && v >= 0) t[k] = v;
  }
  return t;
}

export function scrub(text, ...secrets) {
  let s = String(text ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret) s = s.split(secret).join('[redacted]');
  }
  return s.slice(0, 240);
}

export function describeRpc(code, details, secret, extraSecret = '') {
  const d = scrub(details ?? '', secret, extraSecret);
  if (code === GRPC_UNAUTHENTICATED || code === GRPC_PERMISSION_DENIED) {
    return { state: 'unauthorized', reason: 'The game refused the telemetry passphrase. In Star Citizen, open Options → Comms, FOIP, VR & Head Tracking and copy the current Game Telemetry Passphrase. It may have been regenerated.' + (d ? ' (gRPC: ' + d + ')' : '') };
  }
  if (code === GRPC_UNIMPLEMENTED) {
    return { state: 'incompatible', reason: 'This game build does not expose the telemetry stream on loopback (UNIMPLEMENTED). Nothing else is attempted.' + (d ? ' (gRPC: ' + d + ')' : '') };
  }
  if (code === grpc.status.UNAVAILABLE) {
    return { state: 'waiting', reason: 'No telemetry stream yet: the game is not running, the character has not spawned, or local telemetry is still starting.' };
  }
  return { state: 'waiting', reason: 'Telemetry stream ended; retrying.' + (d ? ' (gRPC: ' + d + ')' : '') };
}

export class TelemetryService extends EventEmitter {
  constructor({ port = DEFAULT_PORT, dataDir, thresholds = {}, historyMinutes = DEFAULT_HISTORY_MINUTES, clock = () => Date.now(), log = () => {}, passphrase = '', grpcImpl = grpc, backoffInitialMs = BACKOFF_INITIAL_MS, backoffMaxMs = BACKOFF_MAX_MS, staleAfterMs = STALE_AFTER_MS } = {}) {
    super();
    this.port = normalizePort(port);
    this._backoffInitial = backoffInitialMs;
    this._backoffMax = backoffMaxMs;
    this._staleAfter = staleAfterMs;
    this.clock = clock;
    this.log = log;
    this.grpc = grpcImpl;
    this.passphrase = passphrase || '';
    this.passphraseSource = passphrase ? 'memory' : 'none';
    this.recorder = dataDir ? new Recorder({ dataDir, log }) : null;
    this.history = new History({ minutes: historyMinutes });
    this.tracker = new AlertTracker({ thresholds: normalizeThresholds(thresholds) });
    this._client = null;
    this._call = null;
    this._reconnectTimer = null;
    this._staleTimer = null;
    this._wanted = false;
    this._disposed = false;
    this._disposePromise = null;
    this._backoff = backoffInitialMs;
    this._frames = []; // timestamps within the last second
    this._lastFrameAt = null;
    this._lastErrorLogAt = 0;
    this._owner = null;
    this._historyOwner = null; // last non-null owner whose samples are in this.history
    this._raw = null;
    this._merged = null;
    this.decodeErrors = 0;
    this._consecutiveDecodeErrors = 0;
    this.frames = 0;
    this._state = 'idle';
    this._reason = null;
    this._stateSince = clock();
    this._lastError = null;
    this._staleMarked = false;
  }

  get target() { return TARGET_HOST + ':' + this.port; }

  _setState(state, reason = null) {
    if (this._state === state && this._reason === reason) return;
    this._state = state;
    this._reason = reason;
    this._stateSince = this.clock();
  }

  /** Replace the in-memory passphrase. The value is never logged, stored or returned. */
  setPassphrase(value, source = 'memory') {
    const next = typeof value === 'string' ? value.trim() : '';
    const changed = next !== this.passphrase;
    this.passphrase = next;
    this.passphraseSource = next ? source : 'none';
    const rejected = this._state === 'unauthorized' || this._state === 'incompatible';
    // Re-submitting the same value after a rejection is an explicit retry; otherwise nothing changes.
    if (!changed && !(next && rejected)) return false;
    if (!next) {
      // The credential was cleared: stop using any stream still authenticated with the old value.
      const hadLink = !!(this._call || this._reconnectTimer);
      if (hadLink) this._cancelCall();
      this._backoff = this._backoffInitial;
      this._setState('idle', null);
      if (hadLink) this._onStreamStopped('passphrase-cleared');
      return true;
    }
    // Any non-empty change (including while live) cancels the old call and reconnects with the new
    // passphrase so the active stream and UI status always match the latest credential.
    this._setState('idle', null);
    this._backoff = this._backoffInitial;
    this._staleMarked = false;
    if (this._wanted && !this._disposed) { this._cancelCall(); this._start(); }
    return true;
  }

  /** Lazily begin reading. Never connects in the constructor. */
  ensureStarted() {
    if (this._disposed) return this.status();
    this._wanted = true;
    if (this._state === 'unauthorized' || this._state === 'incompatible') return this.status();
    if (!this._call && !this._reconnectTimer) this._start();
    return this.status();
  }

  _start() {
    if (this._disposed || this._call) return;
    this._reconnectTimer = null;
    this._setState('connecting', null);
    const callSecret = this.passphrase;
    const metadata = new this.grpc.Metadata();
    if (callSecret) metadata.set('authorization', 'Bearer ' + callSecret);
    let call;
    try {
      if (!this._client || this._client.getChannel().getTarget() !== this.target) {
        this._closeClient();
        this._client = new this.grpc.Client(this.target, this.grpc.credentials.createInsecure(), { 'grpc.max_receive_message_length': 8 * 1024 * 1024 });
      }
      call = this._client.makeServerStreamRequest(METHOD_STREAM, (x) => x, (x) => x, Buffer.alloc(0), metadata);
    } catch (error) {
      this._setState('waiting', scrub('Could not open the local telemetry stream: ' + (error?.message ?? error), callSecret, this.passphrase));
      this._scheduleReconnect();
      return;
    }
    this._call = call;
    call.on('data', (buf) => {
      if (this._call !== call) return;
      this._onFrame(buf, this.clock());
    });
    call.on('error', (error) => {
      // Status follows and owns reconnection; record only the first error for diagnostics.
      this._lastError = scrub(error?.message ?? String(error), callSecret, this.passphrase);
    });
    call.on('status', (status) => {
      if (this._call !== call) return;
      this._call = null;
      this._onStreamEnd(status?.code, status?.details, callSecret);
    });
  }

  _onStreamEnd(code, details, callSecret = '') {
    if (this._disposed || code === GRPC_CANCELLED) return;
    const verdict = describeRpc(code, details, callSecret, this.passphrase);
    this._lastError = scrub(details ?? '', callSecret, this.passphrase) || null;
    this._setState(verdict.state, verdict.reason);
    this._onStreamStopped('stream-ended');
    if (verdict.state === 'waiting') this._scheduleReconnect();
  }

  _scheduleReconnect() {
    if (this._disposed || this._reconnectTimer) return;
    const delay = this._backoff;
    this._backoff = Math.min(this._backoffMax, this._backoff * 2);
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (this._disposed || !this._wanted) return;
      if (this._state === 'unauthorized' || this._state === 'incompatible') return;
      this._start();
    }, delay);
    this._reconnectTimer.unref?.();
  }

  _cancelCall() {
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    const call = this._call;
    this._call = null;
    if (call) { try { call.cancel(); } catch { /* already settled */ } }
  }

  _closeClient() {
    if (this._client) { try { this._client.close(); } catch { /* already closed */ } this._client = null; }
  }

  _onStreamStopped(cause) {
    this._staleMarked = true;
    this._owner = null;
    this._raw = null;
    this._merged = null;
    this._lastFrameAt = null;
    const transitions = this.tracker.reset(this.clock(), cause);
    this._recordTransitions(transitions);
    this.recorder?.noteGap(this.clock());
  }

  _onFrame(buf, now) {
    let decoded;
    try { decoded = decodeStreamResponse(buf); this._consecutiveDecodeErrors = 0; }
    catch (error) {
      this.decodeErrors++; this._consecutiveDecodeErrors++;
      this._lastError = 'decode: ' + scrub(error?.message ?? String(error), this.passphrase);
      if (this._consecutiveDecodeErrors >= MAX_CONSECUTIVE_DECODE_ERRORS) {
        this._setState('incompatible', 'Frames from the game cannot be decoded with the documented field map (the game may have changed). Stopped reading; data shown before this is no longer updated.');
        this._cancelCall();
        this._onStreamStopped('incompatible');
      }
      return;
    }
    if (!decoded.actor && !decoded.vehicle && !decoded.weapons && !decoded.game && !decoded.events) return; // nothing allowlisted in this message
    const prev = this._merged ?? {};
    const next = { ...prev };
    const clearSeatState = (actor) => (actor?.state ? {
      ...actor,
      state: { ...actor.state, crewRole: 'UNSPECIFIED', seatName: '', operatorMode: 'UNSPECIFIED' },
    } : actor);
    if (decoded.actor) {
      const prevActor = prev.actor ?? {};
      const nextActor = { ...prevActor, ...decoded.actor };
      if (decoded.actor.state && prevActor.state) {
        const ps = prevActor.state;
        const ds = decoded.actor.state;
        const seen = ds[WIRE_FIELDS] instanceof Set ? ds[WIRE_FIELDS] : new Set();
        // A full proto3 ActorFrame carries vitals + environment + a complete ActorState
        // (non-seated locomotion, or SEATED with seatName). In that case omitted non-optional
        // proto3 scalars (such as uecBalance == 0) represent their proto3 default (0).
        const isFullActorFrame = !!(decoded.actor.vitals && decoded.actor.environment);
        const isCompleteState = isFullActorFrame && seen.has('locomotion') && (
          (ds.locomotion !== 'UNSPECIFIED' && ds.locomotion !== 'SEATED')
          || (ds.locomotion === 'SEATED' && seen.has('seatName'))
        );
        if (isCompleteState) {
          nextActor.state = { ...ds };
        } else {
          nextActor.state = {
            ...ds,
            locomotion: seen.has('locomotion') && ds.locomotion !== 'UNSPECIFIED' ? ds.locomotion : (ps.locomotion ?? ds.locomotion),
            crewRole: seen.has('crewRole') ? ds.crewRole : (ps.crewRole ?? ds.crewRole),
            seatName: seen.has('seatName') ? ds.seatName : (ps.seatName ?? ds.seatName),
            operatorMode: seen.has('operatorMode') ? ds.operatorMode : (ps.operatorMode ?? ds.operatorMode),
            uecBalance: seen.has('uecBalance') ? ds.uecBalance : (ps.uecBalance ?? ds.uecBalance),
          };
        }
      }
      next.actor = nextActor;
    }
    if (decoded.vehicle) next.vehicle = decoded.vehicle;
    if (decoded.weapons) next.weapons = decoded.weapons;
    if (decoded.game) next.game = decoded.game;
    if (decoded.events) next.events = decoded.events;
    // Explicit scene-change / seat-exit clears so stale ship/actor sub-frames never linger.
    if (decoded.game && (decoded.game.state === 'FRONT_END' || decoded.game.state === 'LOADING')) {
      next.actor = undefined;
      next.vehicle = undefined;
      next.weapons = undefined;
    }
    const loco = decoded.actor?.state?.locomotion;
    if (loco && loco !== 'UNSPECIFIED' && loco !== 'SEATED' && !decoded.vehicle) {
      next.vehicle = undefined;
      next.weapons = undefined;
      next.actor = clearSeatState(next.actor);
    }
    if (Array.isArray(decoded.events?.events) && decoded.events.events.some((e) => e.type === 'ACTOR_LEAVE_SEAT' || e.type === 'ACTOR_DEAD') && !decoded.vehicle) {
      next.vehicle = undefined;
      next.weapons = undefined;
      next.actor = clearSeatState(next.actor);
    }
    this._merged = next;
    const snapshot = normalizeFrame(next, { receivedAt: now });
    const owner = ownerKey(snapshot);
    if (this._owner !== owner) {
      // A new seat or ship invalidates transient alerts (their clear transitions go to the recording
      // like any other) and the trend history. _owner drops to null on every gap, so history is only
      // cleared when the seat/ship really differs from the last one seen, not on a reconnect.
      this._owner = owner;
      if (owner !== null) {
        this._recordTransitions(this.tracker.reset(now, 'owner-changed'));
        if (this._historyOwner != null && this._historyOwner !== owner) this.history.clear();
        this._historyOwner = owner;
      }
    }
    this._raw = snapshot;
    this._lastFrameAt = now;
    this._staleMarked = false;
    this.frames++;
    this._frames.push(now);
    while (this._frames.length && now - this._frames[0] > 1000) this._frames.shift();
    this._backoff = this._backoffInitial;
    this._setState('live', null);
    const result = this.tracker.update(snapshot, now);
    this._recordTransitions(result.transitions);
    this.recorder?.sample(snapshot, now);
    this.history.push(snapshot, now);
    this.emit('frame', snapshot);
  }

  _recordTransitions(transitions) {
    if (!this.recorder?.recording) return;
    for (const t of transitions ?? []) this.recorder.noteAlert(t);
  }

  /** Check message staleness even when the stream stays open but quiet. */
  tick(now = this.clock()) {
    if (this._lastFrameAt != null && !this._staleMarked && now - this._lastFrameAt > this._staleAfter) {
      this._staleMarked = true;
      this._raw = null;
      this._merged = null;
      this._owner = null;
      const transitions = this.tracker.reset(now, 'stale');
      this._recordTransitions(transitions);
      this.recorder?.noteGap(now);
      this._setState('stale', 'No telemetry frame for more than ' + Math.round(this._staleAfter / 1000) + ' seconds. The data is out of date.');
    }
  }

  _isStale(now) { return this._raw == null || this._state !== 'live' || (this._lastFrameAt != null && now - this._lastFrameAt > this._staleAfter); }

  /** Current public snapshot (no balance, no debug/shard by default), or null when nothing fresh is available. */
  snapshot({ now = this.clock(), includeAccount = false, includeDebug = false } = {}) {
    this.tick(now);
    if (this._raw == null) return null;
    const base = publicSnapshot(this._raw);
    if (includeAccount) base.account = this._raw.account ?? null;
    if (includeDebug && this._raw.game?.debug) base.game = { ...(base.game ?? {}), debug: this._raw.game.debug };
    return base;
  }

  status(now = this.clock()) {
    this.tick(now);
    return {
      schema: 1,
      state: this._state,
      reason: this._reason,
      historyMinutes: Math.round(this.history.windowMs / 60000),
      since: new Date(this._stateSince).toISOString(),
      target: this.target,
      frames: this.frames,
      fps: this._frames.filter((t) => now - t <= 1000).length,
      lastFrameAt: this._lastFrameAt == null ? null : new Date(this._lastFrameAt).toISOString(),
      lastFrameAgeMs: this._lastFrameAt == null ? null : Math.max(0, now - this._lastFrameAt),
      stale: this._isStale(now),
      decodeErrors: this.decodeErrors,
      hasPassphrase: this.passphrase !== '',
      passphraseSource: this.passphraseSource,
      recording: this.recorder ? { active: this.recorder.recording, ...(this.recorder.currentInfo ?? {}) } : null,
      activeAlerts: this.tracker.active().length,
    };
  }

  alerts() { return { active: this.tracker.active(), recent: this.tracker.recent() }; }
  historyPoints(now = this.clock()) { return this.history.snapshot(now); }

  startTicking() {
    if (this._staleTimer || this._disposed) return;
    this._staleTimer = setInterval(() => this.tick(), 500);
    this._staleTimer.unref?.();
  }

  async startRecording(opts) {
    if (this._disposed) return { ok: false, code: 'disposed', message: 'Telemetry service has been disposed.' };
    if (!this.recorder) return { ok: false, code: 'no-data-dir', message: 'No data directory is configured.' };
    return this.recorder.start({ ...opts, now: this.clock(), firstSnapshot: this._raw && !this._staleMarked ? this._raw : null });
  }
  async stopRecording() { return this.recorder ? this.recorder.stop('user', this.clock()) : { ok: false, code: 'no-data-dir', message: 'No data directory is configured.' }; }
  async listRecordings() { return this.recorder ? this.recorder.list() : []; }
  async recap(id) { return this.recorder ? recapRecording(this.recorder, id) : { ok: false, code: 'no-data-dir', message: 'No data directory is configured.' }; }

  /** Stop all I/O and timers. Idempotent. */
  async dispose() {
    if (this._disposePromise) return this._disposePromise;
    this._disposed = true;
    this._wanted = false;
    if (this._staleTimer) { clearInterval(this._staleTimer); this._staleTimer = null; }
    this._cancelCall();
    this._closeClient();
    this.tracker.reset(this.clock(), 'dispose');
    this.history.clear();
    this._historyOwner = null;
    this._raw = null;
    this._merged = null;
    this._lastFrameAt = null;
    this._setState('idle', null);
    this._disposePromise = (async () => {
      try { await this.recorder?.dispose(); } catch (e) { this.log('recorder dispose: ' + e.message); }
      this.removeAllListeners();
    })();
    return this._disposePromise;
  }
}
