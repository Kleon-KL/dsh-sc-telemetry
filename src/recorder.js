/** Local-only recorder (gzip JSONL) and recap statistics. No raw frames, no credentials, no balances. */

import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { constants as zlibConstants, createGunzip, createGzip } from 'node:zlib';
import { publicSnapshot, STALE_AFTER_MS } from './normalize.js';

export const RECORD_SCHEMA = 1;
export const RECORD_EXT = '.jsonl.gz';
const SAMPLE_INTERVAL_MS = 1000;
// Without a flush, deflate keeps a whole recording in memory and only the 10-byte gzip header reaches
// the disk until stop(): a crash or forced exit of DSH would lose everything. A sync flush keeps the
// compression dictionary, so flushing every 5 s costs ~14% size (measured: 54 -> 62 bytes/sample) and
// bounds what a crash can lose to the last ~5 s. The unterminated file still yields a partial recap.
export const FLUSH_INTERVAL_MS = 5000;
const MAX_RECAP_BYTES = 256 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;

export function recordingsDir(dataDir) { return join(dataDir, 'recordings'); }
function pad(n) { return String(n).padStart(2, '0'); }
export function localStamp(d = new Date()) {
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}
function safeLabel(label) {
  return String(label ?? '').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
}
function isInside(dir, p) {
  const r = resolve(dir), q = resolve(p);
  return q.startsWith(r + sep);
}

const WRITE_FAILED_MESSAGE = 'The recording ended early because writing the file failed; it may be incomplete or empty.';
function failureInfo(s) {
  return { file: s.file, samples: s.samples, startedAt: new Date(s.startedAt).toISOString(), stage: s.failed?.stage ?? 'write', errorCode: s.failed?.code ?? null };
}

function closeStream(stream) {
  if (!stream || stream.closed) return Promise.resolve();
  return new Promise((res) => {
    stream.once('close', res);
    stream.once('error', res);
    stream.destroy();
  });
}

export class Recorder {
  constructor({ dataDir, log = () => {} } = {}) {
    if (!dataDir) throw new Error('dataDir is required');
    this.dataDir = dataDir;
    this.dir = recordingsDir(dataDir);
    this.log = log;
    this.session = null;
    this.lastFailure = null; // a recording that ended on a write/compression error, until reported by stop() or replaced by start()
    this._starting = false;
    this._startPromise = null;
    this._finishPromise = null;
    this._disposed = false;
    this._disposePromise = null;
  }

  get recording() { return !!this.session; }
  get currentInfo() {
    const s = this.session; if (!s) return null;
    return { file: s.file, startedAt: new Date(s.startedAt).toISOString(), samples: s.samples };
  }

  async start(opts = {}) {
    if (this._disposed) return { ok: false, code: 'disposed', message: 'Recorder has been disposed.' };
    if (this.session || this._starting) return { ok: false, code: 'already-recording', message: 'A recording is already running.', file: this.session?.file ?? null };
    this._starting = true;
    const p = this._startImpl(opts);
    this._startPromise = p;
    try {
      return await p;
    } finally {
      if (this._startPromise === p) this._startPromise = null;
      this._starting = false;
    }
  }

  async _startImpl({ label = '', now = Date.now(), firstSnapshot = null } = {}) {
    let stream = null;
    let gz = null;
    let file = null;
    let opened = false;
    try {
      await mkdir(this.dir, { recursive: true });
      if (this._disposed) return { ok: false, code: 'disposed', message: 'Recorder has been disposed.' };
      const lbl = safeLabel(label);
      const base = 'sc-' + localStamp(new Date(now)) + (lbl ? '-' + lbl : '');
      file = join(this.dir, base + RECORD_EXT);
      let n = 1;
      while (existsSync(file)) file = join(this.dir, base + '-' + (++n) + RECORD_EXT);
      stream = createWriteStream(file, { flags: 'wx', mode: 0o600 });
      await new Promise((res, rej) => { stream.once('open', res); stream.once('error', rej); });
      opened = true;
      if (this._disposed) {
        await closeStream(stream);
        await unlink(file).catch(() => {});
        return { ok: false, code: 'disposed', message: 'Recorder has been disposed.' };
      }
      gz = createGzip();
      gz.pipe(stream);
      const startedAt = now;
      const session = { file, stream, gz, startedAt, lastSampleAt: -Infinity, lastFlushAt: startedAt, samples: 0, gapStartedAt: null, closed: false, failed: null };
      gz.on('error', (e) => this._fail(session, 'compression', e));
      stream.on('error', (e) => this._fail(session, 'write', e));
      this.session = session;
      this.lastFailure = null;
      this._line({ type: 'header', schema: RECORD_SCHEMA, app: 'dsh-sc-telemetry', startedAt: new Date(startedAt).toISOString(), sampleIntervalMs: SAMPLE_INTERVAL_MS, redaction: 'normalized; no balance, credentials or raw frames' });
      if (firstSnapshot) this.sample(firstSnapshot, now);
      this._flush(session, now); // the header (and first sample) reach the disk right away
      return { ok: true, file, startedAt: new Date(startedAt).toISOString() };
    } catch (err) {
      // Disk/permission problems (mkdir or open failing) are reported as a result, not thrown into the tool pipeline.
      if (file && this.session?.file === file) this.session = null;
      if (gz && !gz.destroyed) { try { gz.unpipe(stream); gz.destroy(); } catch { /* already gone */ } }
      if (stream) await closeStream(stream);
      if (opened && file) await unlink(file).catch(() => {});
      this.log('record start failed: ' + (err?.message ?? err));
      return { ok: false, code: 'start-failed', message: 'Could not create the recording file: ' + (err?.message ?? err), errorCode: typeof err?.code === 'string' ? err.code : null, dir: this.dir };
    }
  }

  _line(obj) {
    const s = this.session;
    if (!s || s.closed || s.failed) return;
    try { s.gz.write(JSON.stringify(obj) + String.fromCharCode(10)); }
    catch (e) { this._fail(s, 'write', e); }
  }

  /** A write or compression error ends the recording at once. Both streams are torn down so nothing
   *  keeps buffering in memory and stop()/dispose() never wait on a pipe that can no longer close.
   *  The outcome is reported as a failure (never as a normal save) by stop() and status. */
  _fail(s, stage, error) {
    if (s.failed) return;
    s.failed = { stage, code: typeof error?.code === 'string' ? error.code : null };
    this.log('record ' + stage + ' failed: ' + (error?.message ?? error));
    try { s.gz.unpipe(s.stream); } catch { /* already unpiped */ }
    try { if (!s.gz.destroyed) s.gz.destroy(); } catch { /* already destroyed */ }
    try { if (!s.stream.destroyed) s.stream.destroy(); } catch { /* already destroyed */ }
    if (s.closed) return; // stop() is already finishing this session and reports the failure itself
    s.closed = true;
    if (this.session === s) this.session = null;
    this.lastFailure = failureInfo(s);
  }

  /** Write one sanitized snapshot at most once per second. */
  sample(snapshot, now = Date.now()) {
    const s = this.session;
    if (!s || s.closed || !snapshot || snapshot.stale === true) return false;
    // A backward wall-clock step must not stall sampling until the clock catches up again.
    if (now >= s.lastSampleAt && now - s.lastSampleAt < SAMPLE_INTERVAL_MS) return false;
    s.lastSampleAt = now; s.samples++;
    if (s.gapStartedAt != null) { this._line({ type: 'gap', from: new Date(s.gapStartedAt).toISOString(), to: new Date(now).toISOString() }); s.gapStartedAt = null; }
    this._line({ type: 'sample', at: new Date(now).toISOString(), snapshot: publicSnapshot(snapshot) });
    if (now - s.lastFlushAt >= FLUSH_INTERVAL_MS || now < s.lastFlushAt) this._flush(s, now);
    return true;
  }

  /** Push everything written so far through deflate to the file (Z_SYNC_FLUSH keeps the dictionary). */
  _flush(s, now) {
    if (!s || s.closed || s.failed) return;
    s.lastFlushAt = now;
    try { s.gz.flush(zlibConstants.Z_SYNC_FLUSH); }
    catch (e) { this._fail(s, 'compression', e); }
  }

  noteGap(now = Date.now()) {
    const s = this.session;
    if (s && !s.closed && s.gapStartedAt == null) {
      s.gapStartedAt = now;
      this._flush(s, now); // alert clears written just before a gap reach the disk even if no sample follows
    }
  }
  noteAlert(t) {
    const s = this.session;
    if (!s || s.closed) return;
    this._line({ type: 'alert', at: new Date(t.until ?? t.since ?? Date.now()).toISOString(), ...t });
  }
  noteStopped(reason, now = Date.now()) {
    const s = this.session; if (!s || s.closed) return;
    this._line({ type: 'stop', at: new Date(now).toISOString(), reason });
  }

  async stop(reason = 'user', now = Date.now()) {
    // A stop requested while start() is still creating the file applies to that recording.
    if (!this.session && this._startPromise) await this._startPromise.catch(() => {});
    const s = this.session;
    if (!s) {
      const failure = this.lastFailure;
      if (!failure) return { ok: false, code: 'not-recording', message: 'No recording is running.' };
      this.lastFailure = null; // reported once
      return { ok: false, code: 'write-failed', message: WRITE_FAILED_MESSAGE, ...failure };
    }
    // No sample will follow to close an open gap, so write it now.
    if (s.gapStartedAt != null) {
      this._line({ type: 'gap', from: new Date(s.gapStartedAt).toISOString(), to: new Date(Math.max(now, s.gapStartedAt)).toISOString() });
      s.gapStartedAt = null;
    }
    this.noteStopped(reason, now);
    return this._finish(s);
  }

  async _finish(s) {
    if (this.session === s) this.session = null;
    if (s.closed) return { ok: true, file: s.file, samples: s.samples };
    s.closed = true;
    const p = (async () => {
      const drained = s.stream.closed ? Promise.resolve() : new Promise((res) => { s.stream.once('close', res); s.stream.once('error', res); });
      if (!s.failed) s.gz.end();
      await drained;
      if (s.failed) return { ok: false, code: 'write-failed', message: WRITE_FAILED_MESSAGE, ...failureInfo(s) };
      return { ok: true, file: s.file, samples: s.samples, startedAt: new Date(s.startedAt).toISOString() };
    })();
    this._finishPromise = p;
    try { return await p; }
    finally { if (this._finishPromise === p) this._finishPromise = null; }
  }

  /** Flush a valid end record when the plugin is disposed mid-recording.
   *  @param {number} now stop time, from the same clock as the samples */
  async dispose(now = Date.now()) {
    if (this._disposePromise) return this._disposePromise;
    this._disposed = true;
    this._disposePromise = (async () => {
      if (this._startPromise) {
        try { await this._startPromise; } catch { /* ignore */ }
      }
      if (this.session) await this.stop('plugin-disposed', now);
      if (this._finishPromise) {
        try { await this._finishPromise; } catch { /* ignore */ }
      }
    })();
    return this._disposePromise;
  }

  async list() {
    if (!existsSync(this.dir)) return [];
    const names = (await readdir(this.dir)).filter((n) => n.endsWith(RECORD_EXT) && n.startsWith('sc-'));
    const rows = [];
    for (const name of names) {
      const file = join(this.dir, name);
      try {
        const st = await stat(file);
        rows.push({ id: name.slice(0, -RECORD_EXT.length), name, bytes: st.size, modifiedAt: st.mtime.toISOString(), active: this.session?.file === file });
      } catch { /* vanished between readdir and stat */ }
    }
    return rows.sort((a, b) => b.name.localeCompare(a.name));
  }

  /** Resolve a caller-supplied recording id strictly inside recordingsDir. */
  resolveId(id) {
    if (typeof id !== 'string' || !id.startsWith('sc-') || !/^sc-[a-z0-9_\-\u4e00-\u9fff]+$/i.test(id) || id.includes('..')) return null;
    const file = join(this.dir, id + RECORD_EXT);
    return isInside(this.dir, file) ? file : null;
  }

  async _resolveTarget(id) {
    let target = id ? this.resolveId(id) : null;
    let resolvedId = id ?? null;
    if (!id) {
      const rows = await this.list();
      if (!rows.length) return { ok: false, code: 'no-recordings', message: 'No recordings found.' };
      target = join(this.dir, rows[0].name);
      resolvedId = rows[0].id;
    }
    if (!target || !existsSync(target)) return { ok: false, code: 'not-found', message: 'Recording not found.' };
    if (this.session && resolve(target) === resolve(this.session.file)) {
      return { ok: false, code: 'recording-active', message: 'Recording is still in progress. Stop the recording before generating a recap.' };
    }
    const st = await stat(target);
    if (st.size === 0) return { ok: false, code: 'corrupt', reason: 'empty', message: 'Recording file is empty.' };
    if (st.size > MAX_RECAP_BYTES) return { ok: false, code: 'too-large', message: 'Recording is larger than the recap limit.' };
    return { ok: true, id: resolvedId, target };
  }

  async streamEvents(id, onEvent) {
    const loc = await this._resolveTarget(id);
    if (!loc.ok) return loc;
    let skipped = 0, header = null, lineIndex = 0;
    const res = await streamRecordLines(loc.target, {
      maxUncompressedBytes: MAX_UNCOMPRESSED_BYTES,
      onLine: (raw) => {
        const ln = raw.trim();
        if (!ln) return;
        const idx = lineIndex++;
        try {
          const o = JSON.parse(ln);
          if (idx === 0 && o.type === 'header') { header = o; onEvent({ kind: 'header', event: o }); }
          else onEvent({ kind: 'event', event: o });
        } catch {
          skipped++;
        }
      },
    });
    if (!res.ok) return { ok: false, code: 'corrupt', message: 'Recording could not be read as gzip JSONL.' };
    const truncated = res.gunzipError || res.limitExceeded || skipped > 0;
    return { ok: true, id: loc.id, file: loc.target, header, skippedLines: skipped, truncated };
  }

  async readEvents(id) {
    const events = [];
    const r = await this.streamEvents(id, ({ kind, event }) => {
      if (kind === 'event') events.push(event);
    });
    if (!r.ok) return r;
    return { ...r, events };
  }
}

/** Single-pass streaming gunzip line reader. Detects truncated/corrupt streams and enforces an uncompressed byte cap. */
function streamRecordLines(target, { maxUncompressedBytes = MAX_UNCOMPRESSED_BYTES, onLine } = {}) {
  return new Promise((resolve_) => {
    let settled = false;
    let totalBytes = 0;
    let gunzipError = false;
    let limitExceeded = false;
    let remainder = '';
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const src = createReadStream(target);
    const gz = createGunzip();
    const drainLines = () => {
      let nl;
      while ((nl = remainder.indexOf('\n')) !== -1) {
        const line = remainder.slice(0, nl);
        remainder = remainder.slice(nl + 1);
        onLine?.(line);
      }
    };
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      const tail = decoder.decode();
      if (tail) {
        remainder += tail;
        drainLines();
      }
      if (remainder) { try { onLine?.(remainder); } catch { /* ignore */ } remainder = ''; }
      resolve_({ ok, gunzipError, limitExceeded, totalBytes });
    };
    const handleChunk = (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxUncompressedBytes) {
        limitExceeded = true;
        src.destroy();
        gz.destroy();
        finish(true);
        return;
      }
      remainder += decoder.decode(chunk, { stream: true });
      drainLines();
    };
    gz.on('data', handleChunk);
    gz.on('end', () => finish(true));
    gz.on('error', () => {
      gunzipError = true;
      src.destroy();
      finish(totalBytes > 0);
    });
    src.on('error', () => {
      gunzipError = true;
      finish(totalBytes > 0);
    });
    src.pipe(gz);
  });
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);
function updateRange(range, v) {
  if (!num(v)) return range;
  if (!range) return { min: v, max: v };
  if (v < range.min) range.min = v;
  if (v > range.max) range.max = v;
  return range;
}
const WARNING_STATES = new Set(['', 'NOMINAL', 'OFF', 'UNSPECIFIED']);

function createRecapAccumulator() {
  const ships = new Set();
  const roles = new Set();
  const warnings = {};
  const alerts = [];
  let header = null;
  let firstAt = null;
  let lastAt = null;
  let stopAt = null;
  let gapSinceSample = false;
  let sampleCount = 0;
  let gapCount = 0;
  let speedRange = null, speedSum = 0, speedN = 0;
  let gRange = null, gMaxRange = null, altRange = null;
  let minShield = null, minHull = null;
  let fuelRange = null, qfuelRange = null;
  let usedHydrogenPp = 0, hasFuelDrop = false, fuelSamples = 0;
  let prevFuel = null, prevShipKey = null;
  let hasPilot = false, healthMin = null, hrRange = null;

  return {
    pushHeader(h) { header = h; },
    pushEvent(e) {
      if (!e || typeof e !== 'object') return;
      if (e.type === 'gap') { gapCount++; gapSinceSample = true; return; }
      if (e.type === 'stop') { if (typeof e.at === 'string') stopAt = e.at; return; }
      if (e.type === 'alert') { alerts.push({ id: e.id, kind: e.kind, severity: e.severity, at: e.at ?? e.until ?? e.since ?? null }); return; }
      if (e.type !== 'sample' || !e.snapshot || typeof e.at !== 'string') return;
      sampleCount++;
      if (firstAt == null) firstAt = e.at;
      lastAt = e.at;
      gapSinceSample = false;
      const ship = e.snapshot.ship;
      const fl = ship?.flight ?? null;
      const pilot = e.snapshot.pilot;
      if (ship) {
        const shipKey = ship.className || ship.name || null;
        if (shipKey) ships.add(shipKey);
        for (const [k, v] of Object.entries(ship.annunciators ?? {})) {
          if (typeof v === 'string' && !WARNING_STATES.has(v)) warnings[k] = (warnings[k] ?? 0) + 1;
        }
        if (num(ship.shields?.level)) minShield = minShield == null ? ship.shields.level : Math.min(minShield, ship.shields.level);
        if (num(ship.hull)) { const hPct = ship.hull * 100; minHull = minHull == null ? hPct : Math.min(minHull, hPct); }
        if (fl) {
          if (num(fl.speedMps)) { speedRange = updateRange(speedRange, fl.speedMps); speedSum += fl.speedMps; speedN++; }
          gRange = updateRange(gRange, fl.gCurrent);
          gMaxRange = updateRange(gMaxRange, fl.gMax);
          altRange = updateRange(altRange, fl.altitudeM);
          fuelRange = updateRange(fuelRange, fl.hydrogenPct);
          qfuelRange = updateRange(qfuelRange, fl.quantumPct);
          if (num(fl.hydrogenPct)) {
            fuelSamples++;
            if (prevFuel != null && prevShipKey === shipKey && fl.hydrogenPct < prevFuel) {
              usedHydrogenPp += prevFuel - fl.hydrogenPct;
              hasFuelDrop = true;
            }
            prevFuel = fl.hydrogenPct;
            prevShipKey = shipKey;
          }
        }
      }
      if (pilot) {
        hasPilot = true;
        if (pilot.crewRole) roles.add(pilot.crewRole);
        if (num(pilot.health?.current)) healthMin = healthMin == null ? pilot.health.current : Math.min(healthMin, pilot.health.current);
        hrRange = updateRange(hrRange, pilot.heartRateBpm);
      }
    },
    finish({ id = null, file = null, skippedLines = 0, truncated = false } = {}) {
      const startIso = header?.startedAt ?? firstAt ?? null;
      const startMs = Date.parse(startIso ?? '');
      // The stop record marks the end; a file cut off by a crash only has its last sample. A stop
      // written after the wall clock stepped back can be earlier than the last sample: keep the later.
      const stopMs = Date.parse(stopAt ?? '');
      const lastMs = Date.parse(lastAt ?? '');
      const endIso = Number.isFinite(stopMs) && !(lastMs > stopMs) ? stopAt : lastAt;
      const endMs = Date.parse(endIso ?? '');
      // Silence before the stop that no gap record covers (an older file). Samples are up to one
      // interval apart, so only silence longer than the staleness window plus that interval counts.
      const silentGap = endIso === stopAt && stopAt != null && !gapSinceSample
        && endMs - Date.parse(lastAt ?? startIso ?? '') > STALE_AFTER_MS + SAMPLE_INTERVAL_MS;
      const durationS = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs ? Math.round((endMs - startMs) / 1000) : null;
      return {
        schema: 1, id, file, truncated: truncated || skippedLines > 0,
        skippedLines, start: startIso, end: endIso,
        durationS, samples: sampleCount, gaps: gapCount + (silentGap ? 1 : 0),
        alerts,
        ships: [...ships], crewRoles: [...roles],
        speedMps: speedRange, avgSpeedMps: speedN ? speedSum / speedN : null,
        gCurrent: gRange, gMaxReported: gMaxRange,
        altitudeM: altRange,
        minShieldPct: minShield == null ? null : minShield * 100,
        hydrogenPct: fuelRange,
        usedHydrogenPp: hasFuelDrop ? usedHydrogenPp : (fuelSamples >= 2 ? 0 : null),
        quantumPct: qfuelRange,
        minHullPct: minHull,
        warningSampleCounts: warnings,
        pilot: hasPilot ? { healthMin, heartRateBpm: hrRange } : null,
        note: 'Derived only from the local recording of documented telemetry fields. No position, target, kill, death or hit inference (location is not read; actor events only clear seat and ship state and are not recorded).',
      };
    },
  };
}

/** Build a pure summary from parsed events. */
export function buildRecap(parsed) {
  const { header = null, events = [], skippedLines = 0, id = null, file = null, truncated = false } = parsed ?? {};
  const acc = createRecapAccumulator();
  if (header) acc.pushHeader(header);
  for (const e of events) acc.pushEvent(e);
  return acc.finish({ id, file, skippedLines, truncated: truncated || skippedLines > 0 });
}

export async function recapRecording(recorder, id) {
  if (typeof recorder.streamEvents === 'function') {
    const acc = createRecapAccumulator();
    const res = await recorder.streamEvents(id, ({ kind, event }) => {
      if (kind === 'header') acc.pushHeader(event);
      else acc.pushEvent(event);
    });
    if (!res.ok) return res;
    return { ok: true, recap: acc.finish({ id: res.id, file: res.file, skippedLines: res.skippedLines, truncated: res.truncated }) };
  }
  const parsed = await recorder.readEvents(id);
  if (!parsed.ok) return parsed;
  return { ok: true, recap: buildRecap(parsed) };
}
