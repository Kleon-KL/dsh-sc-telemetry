/** Alert rules with entry debounce, clear hysteresis and owner/stale resets. Pure except own state. */

export const DEFAULT_THRESHOLDS = Object.freeze({ fuelLowPct: 15, shieldLowPct: 25, highG: 8, altitudeLowM: 300 });
export const ALERT_HOLD_MS = 500;
export const SEVERITY = Object.freeze({ fuelLow: 'warn', shieldLow: 'warn', highG: 'warn', shieldHit: 'crit', lowAltitudeNoGear: 'crit' });
const RECENT_LIMIT = 20;

function ownerOf(snapshot) {
  if (!snapshot?.ship) return null;
  // Same identity as normalize.ownerKey (snapshots carry no instance id).
  return (snapshot.ship.className ?? snapshot.ship.name ?? 'ship') + '|' + (snapshot.pilot?.seatName ?? '');
}
const isWarning = (s) => typeof s === 'string' && s !== '' && !['NOMINAL', 'OFF', 'UNSPECIFIED'].includes(s);
const isGearDown = (g) => g === 'DEPLOYED' || g === 'DEPLOYING';

export function evaluateRules(snapshot, t) {
  const ship = snapshot?.ship;
  const fl = ship?.flight;
  const fuelPct = fl?.hydrogenPct ?? null;
  const shieldPct = ship?.shields?.level != null ? ship.shields.level * 100 : null;
  const g = fl?.gCurrent ?? null;
  const hit = ship?.annunciators?.hit ?? null;
  const radarAlt = fl?.radarAltitudeM ?? null;
  const vs = fl?.verticalSpeedMps ?? null;
  const gear = ship?.gear ?? null;
  const landed = ship?.landed === true;
  const lowAltEnter = radarAlt != null && radarAlt >= 0 && radarAlt < t.altitudeLowM && vs != null && vs < -0.5 && !landed && !isGearDown(gear);
  return {
    fuelLow: { enter: fuelPct != null && fuelPct < t.fuelLowPct, clear: fuelPct == null || fuelPct >= t.fuelLowPct + 2, value: fuelPct == null ? null : Math.round(fuelPct * 10) / 10 },
    shieldLow: { enter: shieldPct != null && shieldPct < t.shieldLowPct, clear: shieldPct == null || shieldPct >= t.shieldLowPct + 5, value: shieldPct == null ? null : Math.round(shieldPct * 10) / 10 },
    shieldHit: { enter: isWarning(hit), clear: hit == null || !isWarning(hit), value: hit },
    highG: { enter: g != null && g > t.highG, clear: g == null || g <= t.highG - 1, value: g == null ? null : Math.round(g * 100) / 100 },
    lowAltitudeNoGear: { enter: lowAltEnter, clear: radarAlt == null || radarAlt >= t.altitudeLowM * 1.2 || vs == null || vs >= -0.1 || isGearDown(gear) || landed, value: radarAlt == null ? null : { radarAltitudeM: Math.round(radarAlt), verticalSpeedMps: vs == null ? null : Math.round(vs * 10) / 10 } },
  };
}

export class AlertTracker {
  constructor({ thresholds = {}, holdMs = ALERT_HOLD_MS } = {}) {
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds };
    this.holdMs = holdMs;
    this.rules = new Map(); // id -> { pendingSince, active, since, value }
    this.recentList = [];
    this.owner = null;
  }

  /** @returns {{active: object[], recent: object[], transitions: object[]}} */
  update(snapshot, now) {
    const transitions = [];
    if (!snapshot || snapshot.stale === true) {
      this._clearAll(now, transitions, 'stale');
      this.owner = null;
      return this._result(transitions);
    }
    const owner = ownerOf(snapshot);
    if (owner === null) { this._clearAll(now, transitions, 'no-ship'); this.owner = null; return this._result(transitions); }
    if (this.owner !== owner) {
      if (this.owner !== null) this._clearAll(now, transitions, 'owner-changed');
      this.owner = owner;
    }
    const judged = evaluateRules(snapshot, this.thresholds);
    for (const id of Object.keys(judged)) {
      const j = judged[id];
      let r = this.rules.get(id);
      if (!r) { r = { pendingSince: null, active: false, since: null, value: null }; this.rules.set(id, r); }
      if (j.value !== null && j.value !== undefined) r.value = j.value;
      if (!r.active) {
        if (j.enter) {
          if (r.pendingSince == null) r.pendingSince = now;
          if (now - r.pendingSince >= this.holdMs) {
            r.active = true; r.since = now; r.pendingSince = null;
            transitions.push({ kind: 'activated', id, severity: SEVERITY[id], since: now, value: r.value });
          }
        } else { r.pendingSince = null; }
      } else if (j.clear) {
        transitions.push({ kind: 'cleared', id, severity: SEVERITY[id], since: r.since, until: now, value: r.value });
        this.recentList.unshift({ id, severity: SEVERITY[id], since: r.since, until: now, value: r.value });
        if (this.recentList.length > RECENT_LIMIT) this.recentList.length = RECENT_LIMIT;
        r.active = false; r.since = null; r.pendingSince = null;
      }
    }
    return this._result(transitions);
  }

  /** Clear everything without evaluating any rule (used on disconnects, owner change and dispose). */
  reset(now, cause = 'reset') {
    const transitions = [];
    this._clearAll(now, transitions, cause);
    this.owner = null;
    return transitions;
  }

  _clearAll(now, transitions, cause) {
    for (const [id, r] of this.rules) {
      if (r.active) {
        transitions.push({ kind: 'cleared', id, severity: SEVERITY[id], since: r.since, until: now, value: r.value });
        this.recentList.unshift({ id, severity: SEVERITY[id], since: r.since, until: now, value: r.value, cause });
        if (this.recentList.length > RECENT_LIMIT) this.recentList.length = RECENT_LIMIT;
      }
      r.active = false; r.since = null; r.pendingSince = null;
    }
  }

  active() {
    const out = [];
    for (const [id, r] of this.rules) if (r.active) out.push({ id, severity: SEVERITY[id], since: r.since, value: r.value });
    return out.sort((a, b) => (a.severity === b.severity ? a.since - b.since : a.severity === 'crit' ? -1 : 1));
  }
  recent() { return this.recentList.slice(); }
  _result(transitions) { return { active: this.active(), recent: this.recent(), transitions }; }
}
