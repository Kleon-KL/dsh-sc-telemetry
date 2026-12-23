/** Local-only recorder (gzip JSONL) and recap statistics. No raw frames, no credentials, no balances. */

import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { createGunzip, createGzip } from 'node:zlib';
import { publicSnapshot } from './normalize.js';

export const RECORD_SCHEMA = 1;
export const RECORD_EXT = '.jsonl.gz';
const SAMPLE_INTERVAL_MS = 1000;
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
    this._starting = false;
    this._startPromise = null;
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
      const gz = createGzip();
      gz.pipe(stream);
      gz.on('error', (e) => this.log('record compression failed: ' + e.message));
      stream.on('error', (e) => this.log('record write failed: ' + e.message));
      const startedAt = now;
      this.session = { file, stream, gz, startedAt, lastSampleAt: -Infinity, samples: 0, gapStartedAt: null, closed: false };
      this._line({ type: 'header', schema: RECORD_SCHEMA, app: 'dsh-sc-telemetry', startedAt: new Date(startedAt).toISOString(), sampleIntervalMs: SAMPLE_INTERVAL_MS, redaction: 'normalized; no balance, credentials or raw frames' });
      if (firstSnapshot) this.sample(firstSnapshot, now);
      return { ok: true, file, startedAt: new Date(startedAt).toISOString() };
    } catch (err) {
      if (stream) await closeStream(stream);
      if (opened && file) await unlink(file).catch(() => {});
      throw err;
    }
  }

  _line(obj) {
    const s = this.session;
    if (!s || s.closed) return;
    try { s.gz.write(JSON.stringify(obj) + String.fromCharCode(10)); }
    catch (e) { this.log('record write failed: ' + e.message); }
  }

  /** Write one sanitized snapshot at most once per second. */
  sample(snapshot, now = Date.now()) {
    const s = this.session;
    if (!s || s.closed || !snapshot || snapshot.stale === true) return false;
    if (now - s.lastSampleAt < SAMPLE_INTERVAL_MS) return false;
    s.lastSampleAt = now; s.samples++;
    if (s.gapStartedAt != null) { this._line({ type: 'gap', from: new Date(s.gapStartedAt).toISOString(), to: new Date(now).toISOString() }); s.gapStartedAt = null; }
    this._line({ type: 'sample', at: new Date(now).toISOString(), snapshot: publicSnapshot(snapshot) });
    return true;
  }

  noteGap(now = Date.now()) {
    const s = this.session;
    if (s && !s.closed && s.gapStartedAt == null) s.gapStartedAt = now;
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
    const s = this.session;
    if (!s) return { ok: false, code: 'not-recording', message: 'No recording is running.' };
    this.noteStopped(reason, now);
    return this._finish(s);
  }

  async _finish(s) {
    if (this.session === s) this.session = null;
    if (s.closed) return { ok: true, file: s.file, samples: s.samples };
    s.closed = true;
    const drained = s.stream.closed ? Promise.resolve() : new Promise((res) => { s.stream.once('close', res); s.stream.once('error', res); });
    s.gz.end();
    await drained;
    return { ok: true, file: s.file, samples: s.samples, startedAt: new Date(s.startedAt).toISOString() };
  }

  /** Flush a valid end record when the plugin is disposed mid-recording. */
  async dispose() {
    if (this._disposePromise) return this._disposePromise;
    this._disposed = true;
    this._disposePromise = (async () => {
      if (this._startPromise) {
        try { await this._startPromise; } catch { /* ignore */ }
      }
      if (this.session) await this.stop('plugin-disposed');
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
    if (st.size === 0) return { ok: false, code: 'corrupt', message: 'Recording file is empty.' };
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
        const idx = lineIndex++;
        if (!ln) return;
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
  let sampleCount = 0;
  let gapCount = 0;
  let speedRange = null, speedSum = 0, speedN = 0;
  let gRange = null, gMaxRange = null, altRange = null;
  let minShield = null, minHull = null;
  let fuelRange = null, qfuelRange = null;
  let usedHydrogenPp = 0, hasFuelDrop = false;
  let prevFuel = null, prevShipKey = null;
  let hasPilot = false, healthMin = null, hrRange = null;

  return {
    pushHeader(h) { header = h; },
    pushEvent(e) {
      if (!e || typeof e !== 'object') return;
      if (e.type === 'gap') { gapCount++; return; }
      if (e.type === 'alert') { alerts.push({ id: e.id, kind: e.kind, severity: e.severity, at: e.at ?? e.until ?? e.since ?? null }); return; }
      if (e.type !== 'sample' || !e.snapshot || typeof e.at !== 'string') return;
      sampleCount++;
      if (firstAt == null) firstAt = e.at;
      lastAt = e.at;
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
      const endMs = Date.parse(lastAt ?? '');
      const durationS = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs ? Math.round((endMs - startMs) / 1000) : null;
      return {
        schema: 1, id, file, truncated: truncated || skippedLines > 0,
        skippedLines, start: startIso, end: lastAt,
        durationS, samples: sampleCount, gaps: gapCount,
        alerts,
        ships: [...ships], crewRoles: [...roles],
        speedMps: speedRange, avgSpeedMps: speedN ? speedSum / speedN : null,
        gCurrent: gRange, gMaxReported: gMaxRange,
        altitudeM: altRange,
        minShieldPct: minShield == null ? null : minShield * 100,
        hydrogenPct: fuelRange,
        usedHydrogenPp: hasFuelDrop ? usedHydrogenPp : (sampleCount >= 2 && fuelRange ? 0 : null),
        quantumPct: qfuelRange,
        minHullPct: minHull,
        warningSampleCounts: warnings,
        pilot: hasPilot ? { healthMin, heartRateBpm: hrRange } : null,
        note: 'Derived only from the local recording of documented telemetry fields. No position, target, kill, death or hit inference (official API exposes some location/actor events, not read by this plugin).',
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
