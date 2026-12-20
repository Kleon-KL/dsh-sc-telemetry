/** In-memory 1 Hz ring of compact trend samples; hard-bounded by the time window. */

export const DEFAULT_HISTORY_MINUTES = 15;

function pickPoint(snapshot, t) {
  const s = snapshot?.ship ?? null;
  const fl = s?.flight ?? null;
  const p = snapshot?.pilot ?? null;
  return {
    t,
    speedMps: fl?.speedMps ?? null,
    altitudeM: fl?.altitudeM ?? null,
    radarAltitudeM: fl?.radarAltitudeM ?? null,
    gCurrent: fl?.gCurrent ?? null,
    gMax: fl?.gMax ?? null,
    shieldPct: s?.shields?.level != null ? s.shields.level * 100 : null,
    hydrogenPct: fl?.hydrogenPct ?? null,
    quantumPct: fl?.quantumPct ?? null,
    hullPct: s?.hull != null ? s.hull * 100 : null,
    healthPct: p?.health?.current ?? null,
    heartRateBpm: p?.heartRateBpm ?? null,
  };
}

export class History {
  constructor({ minutes = DEFAULT_HISTORY_MINUTES } = {}) {
    this.windowMs = Math.max(1, Math.round(minutes)) * 60 * 1000;
    this.points = [];
    this.lastSampleAt = -Infinity;
  }

  /** Append at most one sample per second of sample time; stale snapshots are never recorded. */
  push(snapshot, now, intervalMs = 1000) {
    if (!snapshot || snapshot.stale === true) return false;
    if (now - this.lastSampleAt < intervalMs) return false;
    this.lastSampleAt = now;
    this.points.push(pickPoint(snapshot, now));
    this.trim(now);
    return true;
  }

  trim(now) {
    const cutoff = now - this.windowMs;
    let drop = 0;
    while (drop < this.points.length && this.points[drop].t < cutoff) drop++;
    if (drop > 0) this.points.splice(0, drop);
  }

  snapshot(now) { this.trim(now); return this.points.map((p) => ({ ...p })); }

  /** Force a sample right now regardless of the 1 s interval (used by recorder tick). */
  lastIsRecent(now, intervalMs = 1000) { return now - this.lastSampleAt < intervalMs; }
  clear() { this.points = []; this.lastSampleAt = -Infinity; }
}
