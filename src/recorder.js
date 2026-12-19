/** Local-only recorder (gzip JSONL) and recap statistics. No raw frames, no credentials, no balances. */

import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { finished } from 'node:stream/promises';
import { join, resolve, sep } from 'node:path';
import { gunzipSync, createGunzip, createGzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { publicSnapshot } from './normalize.js';

export const RECORD_SCHEMA = 1;
export const RECORD_EXT = '.jsonl.gz';
const SAMPLE_INTERVAL_MS = 1000;
const MAX_RECAP_BYTES = 256 * 1024 * 1024;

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

export class Recorder {
  constructor({ dataDir, log = () => {} } = {}) {
    if (!dataDir) throw new Error('dataDir is required');
    this.dataDir = dataDir;
    this.dir = recordingsDir(dataDir);
    this.log = log;
    this.session = null;
  }

  get recording() { return !!this.session; }
  get currentInfo() {
    const s = this.session; if (!s) return null;
    return { file: s.file, startedAt: new Date(s.startedAt).toISOString(), samples: s.samples };
  }

  async start({ label = '', now = Date.now(), firstSnapshot = null } = {}) {
    if (this.session) return { ok: false, code: 'already-recording', message: 'A recording is already running.', file: this.session.file };
    await mkdir(this.dir, { recursive: true });
    const lbl = safeLabel(label);
    const base = 'sc-' + localStamp(new Date(now)) + (lbl ? '-' + lbl : '');
    let file = join(this.dir, base + RECORD_EXT), n = 1;
    while (existsSync(file)) file = join(this.dir, base + '-' + (++n) + RECORD_EXT);
    const stream = createWriteStream(file, { flags: 'wx', mode: 0o600 });
    await new Promise((res, rej) => { stream.once('open', res); stream.once('error', rej); });
    const gz = createGzip();
    gz.pipe(stream);
    gz.on('error', (e) => this.log('record compression failed: ' + e.message));
    stream.on('error', (e) => this.log('record write failed: ' + e.message));
    const startedAt = now;
    this.session = { file, stream, gz, startedAt, lastSampleAt: -Infinity, samples: 0, gapStartedAt: null, closed: false };
    this._line({ type: 'header', schema: RECORD_SCHEMA, app: 'dsh-sc-telemetry', startedAt: new Date(startedAt).toISOString(), sampleIntervalMs: SAMPLE_INTERVAL_MS, redaction: 'normalized; no balance, credentials or raw frames' });
    if (firstSnapshot) this.sample(firstSnapshot, now);
    return { ok: true, file, startedAt: new Date(startedAt).toISOString() };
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
    const drained = new Promise((res) => { s.stream.once('close', res); s.stream.once('error', res); });
    s.gz.end();
    await drained;
    return { ok: true, file: s.file, samples: s.samples, startedAt: new Date(s.startedAt).toISOString() };
  }

  /** Flush a valid end record when the plugin is disposed mid-recording. */
  async dispose() {
    if (!this.session) return;
    await this.stop('plugin-disposed');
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
    if (typeof id !== 'string' || !/^[a-z0-9_-]+$/i.test(id) || id.includes('..')) return null;
    const file = join(this.dir, id + RECORD_EXT);
    return isInside(this.dir, file) ? file : null;
  }

  async readEvents(id) {
    let target = id ? this.resolveId(id) : null;
    if (!id) {
      const rows = await this.list();
      if (!rows.length) return { ok: false, code: 'no-recordings', message: 'No recordings found.' };
      target = join(this.dir, rows[0].name);
      id = rows[0].id;
    }
    if (!target || !existsSync(target)) return { ok: false, code: 'not-found', message: 'Recording not found.' };
    const st = await stat(target);
    if (st.size > MAX_RECAP_BYTES) return { ok: false, code: 'too-large', message: 'Recording is larger than the recap limit.' };
    let text;
    try { text = gunzipSync(await readFile(target)).toString('utf8'); }
    catch (e) {
      try { text = await gunzipPartial(await readFile(target)); }
      catch { return { ok: false, code: 'corrupt', message: 'Recording could not be read as gzip JSONL.' }; }
    }
    const lines = text.split(String.fromCharCode(10));
    const events = [];
    let skipped = 0, header = null;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim(); if (!ln) continue;
      try { const o = JSON.parse(ln); if (i === 0 && o.type === 'header') header = o; else events.push(o); }
      catch { skipped++; }
    }
    return { ok: true, id, file: target, header, events, skippedLines: skipped, truncated: skipped > 0 };
  }
}

/** Best-effort partial inflate for a stream cut without its gzip trailer. */
async function gunzipPartial(buf) {
  return new Promise((resolve_, reject) => {
    const chunks = [];
    const gz = createGunzip();
    gz.on('data', (c) => chunks.push(c));
    gz.on('end', () => resolve_(Buffer.concat(chunks).toString('utf8')));
    gz.on('error', () => { if (chunks.length) resolve_(Buffer.concat(chunks).toString('utf8')); else reject(new Error('gunzip failed')); });
    Readable.from([buf]).pipe(gz);
  });
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);
function rangeOf(values) {
  let lo = null, hi = null;
  for (const v of values) { if (!num(v)) continue; if (lo == null || v < lo) lo = v; if (hi == null || v > hi) hi = v; }
  return lo == null ? null : { min: lo, max: hi };
}
function avg(values) { let s = 0, n = 0; for (const v of values) if (num(v)) { s += v; n++; } return n ? s / n : null; }
const WARNING_STATES = new Set(['', 'NOMINAL', 'OFF', 'UNSPECIFIED']);

/** Build a pure summary from parsed events. */
export function buildRecap(parsed) {
  const { header, events = [], skippedLines = 0, id = null } = parsed;
  const samples = events.filter((e) => e.type === 'sample' && e.snapshot && typeof e.at === 'string');
  const alerts = events.filter((e) => e.type === 'alert');
  const gaps = events.filter((e) => e.type === 'gap');
  const first = samples[0], last = samples[samples.length - 1];
  const startMs = Date.parse(header?.startedAt ?? samples[0]?.at ?? '');
  const endMs = Date.parse(last?.at ?? '');
  const durationS = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs ? Math.round((endMs - startMs) / 1000) : null;
  const f = (s) => s?.snapshot?.ship?.flight ?? null;
  const shipSnapshots = samples.map((s) => s.snapshot?.ship).filter(Boolean);
  const pilotSnapshots = samples.map((s) => s.snapshot?.pilot).filter(Boolean);
  const warnings = {};
  for (const s of shipSnapshots) for (const [k, v] of Object.entries(s.annunciators ?? {})) if (typeof v === 'string' && !WARNING_STATES.has(v)) warnings[k] = (warnings[k] ?? 0) + 1;
  const lowShield = samples.map((s) => s.snapshot?.ship?.shields?.level).filter(num);
  const fuel = samples.map((s) => f(s)?.hydrogenPct).filter(num);
  const qfuel = samples.map((s) => f(s)?.quantumPct).filter(num);
  const hull = samples.map((s) => s.snapshot?.ship?.hull).filter(num).map((x) => x * 100);
  const speed = samples.map((s) => f(s)?.speedMps).filter(num);
  const g = samples.map((s) => f(s)?.gCurrent).filter(num);
  const gMax = samples.map((s) => f(s)?.gMax).filter(num);
  const alt = samples.map((s) => f(s)?.altitudeM).filter(num);
  const ships = [...new Set(shipSnapshots.map((s) => s.className || s.name).filter(Boolean))];
  const roles = [...new Set(samples.map((s) => s.snapshot?.pilot?.crewRole).filter(Boolean))];
  const health = pilotSnapshots.map((p) => p.health?.current).filter(num);
  return {
    schema: 1, id, file: parsed.file ?? null, truncated: skippedLines > 0,
    skippedLines, start: header?.startedAt ?? first?.at ?? null, end: last?.at ?? null,
    durationS, samples: samples.length, gaps: gaps.length,
    alerts: alerts.map((a) => ({ id: a.id, kind: a.kind, severity: a.severity, at: a.at ?? a.until ?? a.since ?? null })),
    ships, crewRoles: roles,
    speedMps: rangeOf(speed), avgSpeedMps: avg(speed),
    gCurrent: rangeOf(g), gMaxReported: rangeOf(gMax),
    altitudeM: rangeOf(alt),
    minShieldPct: lowShield.length ? Math.min(...lowShield) * 100 : null,
    hydrogenPct: rangeOf(fuel),
    usedHydrogenPp: fuel.length >= 2 ? fuel[0] - fuel[fuel.length - 1] : null,
    quantumPct: rangeOf(qfuel),
    minHullPct: hull.length ? Math.min(...hull) : null,
    warningSampleCounts: warnings,
    pilot: pilotSnapshots.length ? { healthMin: health.length ? Math.min(...health) : null, heartRateBpm: rangeOf(pilotSnapshots.map((p) => p.heartRateBpm).filter(num)) } : null,
    note: 'Derived only from the local recording of documented telemetry fields. No position, target, kill, death or hit inference.',
  };
}

export async function recapRecording(recorder, id) {
  const parsed = await recorder.readEvents(id);
  if (!parsed.ok) return parsed;
  return { ok: true, recap: buildRecap(parsed) };
}
