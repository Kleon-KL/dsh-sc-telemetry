/** Locale-neutral view helpers for the DSH sidebar panel. Pure functions. */

export const DASH = '—';
export const WARNING_STATES = ['MINOR_FLASHING', 'MINOR_ON', 'MAJOR_FLASHING', 'MAJOR_ON'];
export const ANNUNCIATOR_KEYS = ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'];
export const UNVERIFIED_LIGHTS = ['pwr', 'cool', 'misl'];
export const POWER_KEYS = ['powerplants', 'engines', 'weapons', 'coolers', 'lifeSupport', 'gravityGenerators', 'sensors', 'shieldGenerators', 'shieldEmitters'];
export const IFCS_KEYS = ['coupled', 'esp', 'gravityCompensation', 'gSafe', 'cruiseMode', 'speedLimiter', 'proximityAssist', 'proximityAssistLanding', 'stability', 'core', 'windCompensation', 'commandBehaviour'];
export const TREND_KEYS = ['speed', 'altitude', 'shield', 'hydrogen', 'g'];

export function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
export function round(v, d = 0) { const m = 10 ** d; return Math.round(v * m) / m; }
export function num(v, d = 0) { return isNum(v) ? String(round(v, d)) : DASH; }
export function pct(v, d = 0) { return isNum(v) ? num(v, d) + '%' : DASH; }
export function kmh(v) { return isNum(v) ? num(v * 3.6, 0) + ' km/h' : DASH; }
export function mps(v, d = 1) { return isNum(v) ? num(v, d) + ' m/s' : DASH; }
export function metres(v) {
  if (!isNum(v)) return DASH;
  return Math.abs(v) >= 1000 ? num(v / 1000, 2) + ' km' : num(v, 0) + ' m';
}
export function ageText(ms) {
  if (!isNum(ms)) return DASH;
  if (ms < 1500) return Math.round(ms) + ' ms';
  if (ms < 60000) return Math.round(ms / 1000) + ' s';
  if (ms < 3600000) return Math.round(ms / 60000) + ' min';
  return Math.round(ms / 3600000) + ' h';
}
export function clampRatio(v) { return isNum(v) ? Math.max(0, Math.min(1, v)) : null; }
export function warningOn(state) { return typeof state === 'string' && WARNING_STATES.includes(state); }

/** Classify the snapshot endpoint payload. Always locale-neutral: `code` is a dictionary key. */
export function connectionOf(data) {
  const st = data?.status;
  const hasSnapshot = !!data?.snapshot;
  if (!st) return { code: 'error', live: false, waiting: false, canShow: hasSnapshot, ageMs: null, fps: null, reason: null, state: null };
  if (st.state === 'live' && st.stale !== true) {
    return { code: 'live', live: true, waiting: false, canShow: hasSnapshot, ageMs: st.lastFrameAgeMs ?? null, fps: st.fps ?? 0, reason: null, state: 'live' };
  }
  const map = { connecting: 'connecting', idle: 'idle', waiting: 'waiting', stale: 'stale', unauthorized: 'unauthorized', incompatible: 'incompatible' };
  return { code: map[st.state] ?? 'waiting', live: false, waiting: ['connecting', 'idle', 'waiting'].includes(st.state), canShow: hasSnapshot, ageMs: st.lastFrameAgeMs ?? null, fps: st.fps ?? null, reason: st.reason ?? null, state: st.state };
}

export function shipTitle(ship) {
  if (!ship) return { name: null, className: null };
  const name = typeof ship.name === 'string' && ship.name.trim() ? ship.name.split(String.fromCharCode(10)).map((s) => s.trim()).filter(Boolean).join(' / ') : null;
  return { name, className: ship.className || null };
}

export function gaugesOf(snapshot) {
  const s = snapshot?.ship, f = s?.flight;
  const list = [
    { key: 'speed', value: kmh(f?.speedMps), sub: isNum(f?.speedMps) ? num(f.speedMps, 2) + ' m/s' : null, ratio: isNum(f?.speedMps) ? clampRatio(f.speedMps / 1000) : null, tone: '' },
    { key: 'altitude', value: metres(f?.altitudeM), sub: null, ratio: null, tone: '' },
    { key: 'radarAltitude', value: metres(f?.radarAltitudeM), sub: null, ratio: null, tone: '' },
    { key: 'verticalSpeed', value: mps(f?.verticalSpeedMps, 1), sub: null, ratio: isNum(f?.verticalSpeedMps) ? clampRatio(f.verticalSpeedMps / 400 + 0.5) : null, tone: '' },
    { key: 'g', value: num(f?.gCurrent, 2) + ' g', sub: null, subKey: isNum(f?.gMax) ? 'gPeak' : null, subVars: { v: num(f?.gMax, 2) }, ratio: isNum(f?.gCurrent) ? clampRatio(f.gCurrent / 10) : null, tone: isNum(f?.gCurrent) && f.gCurrent > 8 ? 'warn' : '' },
    { key: 'hydrogen', value: pct(f?.hydrogenPct, 1), sub: null, ratio: isNum(f?.hydrogenPct) ? clampRatio(f.hydrogenPct / 100) : null, tone: isNum(f?.hydrogenPct) && f.hydrogenPct < 15 ? 'warn' : '' },
    { key: 'quantum', value: pct(f?.quantumPct, 1), sub: null, ratio: isNum(f?.quantumPct) ? clampRatio(f.quantumPct / 100) : null, tone: '', unverified: true },
    { key: 'shield', value: pct(isNum(s?.shields?.level) ? s.shields.level * 100 : null, 0), sub: null, ratio: isNum(s?.shields?.level) ? clampRatio(s.shields.level) : null, tone: isNum(s?.shields?.level) && s.shields.level * 100 < 25 ? 'warn' : '' },
    { key: 'hull', value: pct(isNum(s?.hull) ? s.hull * 100 : null, 0), sub: null, ratio: isNum(s?.hull) ? clampRatio(s.hull) : null, tone: isNum(s?.hull) && s.hull < 0.3 ? 'warn' : '' },
  ];
  if (f?.boost) {
    list.push({ key: 'boost', value: pct(isNum(f.boost.reserves) ? f.boost.reserves * 100 : null, 0), subKey: f.boost.engaged ? 'boostOn' : 'boostOff', ratio: isNum(f.boost.reserves) ? clampRatio(f.boost.reserves) : null, tone: f.boost.critical ? 'crit' : '', unverified: true });
  }
  return list;
}

export function facesOf(ship) {
  const faces = ship?.shields?.faces;
  if (!Array.isArray(faces) || !faces.length) return [];
  return faces.map((v, i) => ({ key: String(i), value: pct(isNum(v) ? v * 100 : null, 0), ratio: isNum(v) ? clampRatio(v) : null }));
}
export function powerOf(ship) {
  const p = ship?.power;
  if (!p) return [];
  return POWER_KEYS.filter((k) => typeof p[k] === 'boolean').map((k) => ({ key: k, on: p[k] === true }));
}
export function ifcsOf(ship) {
  const f = ship?.ifcs; if (!f) return [];
  return IFCS_KEYS.filter((k) => f[k]).map((k) => ({ key: k, active: f[k].active === true, enabled: f[k].enabled === true }));
}
export function lightsOf(ship) {
  const a = ship?.annunciators; if (!a) return [];
  return ANNUNCIATOR_KEYS.map((k) => ({ key: k, on: warningOn(a[k]), state: a[k] ?? 'UNSPECIFIED', unverified: UNVERIFIED_LIGHTS.includes(k) }));
}
export function pilotCardsOf(snapshot) {
  const p = snapshot?.pilot; if (!p) return [];
  const cards = [];
  if (p.health) cards.push({ key: 'health', value: num(p.health.current, 0) + ' / ' + num(p.health.max, 0), ratio: isNum(p.health.max) && p.health.max > 0 ? clampRatio(p.health.current / p.health.max) : null, tone: p.health.current < 30 ? 'warn' : '' });
  if (p.heartRateBpm != null) cards.push({ key: 'heartRate', value: num(p.heartRateBpm, 0) + ' bpm' });
  if (p.gravityG != null) cards.push({ key: 'gravity', value: num(p.gravityG, 2) + ' g' });
  if (p.pressureAtm != null) cards.push({ key: 'pressure', value: num(p.pressureAtm, 2), subKey: 'pressureNote' });
  if (p.oxygen) cards.push({ key: 'oxygen', value: pct(p.oxygen.current * 100, 0), ratio: clampRatio(p.oxygen.current), unverified: true });
  if (p.hunger) cards.push({ key: 'hunger', value: pct(p.hunger.current, 0), ratio: clampRatio(p.hunger.current / 100), subKey: 'higherIsBetter' });
  if (p.thirst) cards.push({ key: 'thirst', value: pct(p.thirst.current, 0), ratio: clampRatio(p.thirst.current / 100), subKey: 'higherIsBetter' });
  if (p.bodyTemperatureC != null) cards.push({ key: 'bodyTemperature', value: num(p.bodyTemperatureC, 1) + ' °C', unverified: true });
  if (p.environment?.externalTemperatureC != null) cards.push({ key: 'externalTemperature', value: num(p.environment.externalTemperatureC, 1) + ' °C' });
  return cards;
}
export function pilotPlaceOf(pilot) {
  const parts = [];
  if (pilot?.locomotion && pilot.locomotion !== 'UNSPECIFIED') parts.push(pilot.locomotion);
  if (pilot?.crewRole && pilot.crewRole !== 'UNSPECIFIED') parts.push(pilot.crewRole);
  if (pilot?.seatName) parts.push(pilot.seatName);
  return parts;
}

export function alertVars(a) {
  const v = a?.value;
  return {
    fuelLow: { v: pct(v, 1) }, shieldLow: { v: pct(v, 1) }, highG: { v: num(v, 2) },
    shieldHit: { v: String(v ?? '') },
    lowAltitudeNoGear: { alt: num(v?.radarAltitudeM, 0), vs: num(v?.verticalSpeedMps, 1) },
  }[a?.id] ?? {};
}

export function sparkSeries(points, key, width = 260, height = 46, min = null, max = null) {
  const rows = Array.isArray(points) ? points.filter((p) => p && isNum(p[key])) : [];
  if (rows.length < 2) return { points: '', path: '', min: null, max: null, samples: rows.length };
  let lo = min ?? Infinity, hi = max ?? -Infinity;
  for (const p of rows) { if (p[key] < lo) lo = p[key]; if (p[key] > hi) hi = p[key]; }
  if (!(hi > lo)) hi = lo + 1;
  const t0 = rows[0].t, t1 = rows[rows.length - 1].t, span = Math.max(1, t1 - t0);
  const xy = rows.map((p) => [3 + ((p.t - t0) / span) * (width - 6), height - 4 - ((p[key] - lo) / (hi - lo)) * (height - 8)]);
  return { points: xy.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '), path: 'M' + xy.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L'), min: lo, max: hi, samples: rows.length };
}

const TRENDS = {
  speed: { pick: (p) => isNum(p?.speedMps) ? p.speedMps * 3.6 : null, fmt: (v) => num(v, 0) },
  altitude: { pick: (p) => p?.altitudeM ?? null, fmt: (v) => num(v, 0) },
  shield: { pick: (p) => p?.shieldPct ?? null, fmt: (v) => num(v, 0) },
  hydrogen: { pick: (p) => p?.hydrogenPct ?? null, fmt: (v) => num(v, 1) },
  g: { pick: (p) => p?.gCurrent ?? null, fmt: (v) => num(v, 2) },
};
export function trendCards(points) {
  return TREND_KEYS.map((key) => {
    const { pick, fmt } = TRENDS[key];
    const rows = (Array.isArray(points) ? points : []).filter((p) => isNum(p?.t) && isNum(pick(p))).map((p) => ({ t: p.t, v: pick(p) }));
    return { key, ...sparkSeries(rows, 'v'), fmt };
  });
}

/** Full view model; strings not meant for direct display are dictionary keys (suffix Key) or raw enums. */
export function buildShipView(snapshot) {
  const s = snapshot?.ship ?? null;
  return {
    present: !!s, title: shipTitle(s),
    masterMode: s?.masterMode?.mode ?? null, spooled: s?.masterMode?.spooled === true,
    landed: typeof s?.landed === 'boolean' ? s.landed : null, gear: s?.gear ?? null, vtol: s?.vtol ?? null, type: s?.type ?? null,
    lightsOn: typeof s?.lightsEnabled === 'boolean' ? s.lightsEnabled : null, spooledMode: s?.masterMode?.spooled === true,
    gauges: gaugesOf(snapshot), faces: facesOf(s), power: powerOf(s), ifcs: ifcsOf(s), lights: lightsOf(s), pilot: pilotCardsOf(snapshot),
  };
}

/** Client-side pre-check mirroring the Host validator (the Host is authoritative). */
export function passphraseProblem(value) {
  if (typeof value !== 'string' || !value.trim()) return 'empty';
  const v = value.trim();
  if (v.length > 1024) return 'too-long';
  if (!/^[\x21-\x7E]+$/.test(v)) return 'bad-format';
  return null;
}

export function passphraseSourceKey(info) {
  const src = String(info?.source ?? 'none');
  if (src === 'env') return 'source.env';
  if (src === 'memory') return 'source.memory';
  if (src === 'credentials:env' || src === 'credentials:project-env' || src === 'credentials:user-env') return 'source.env';
  if (src === 'credentials' || src.startsWith('credentials:')) return 'source.credentials';
  return 'source.none';
}

export function statusRowsOf(status) {
  if (!status) return [];
  return [
    { labelKey: 'target', value: status.target ?? DASH },
    { labelKey: 'passphrase', value: status.hasPassphrase ? 'passphraseSet' : 'passphraseMissing', isKey: true },
    { labelKey: 'recording', value: status.recording?.active ? 'recordingOn' : 'recordingOff', isKey: true },
    { labelKey: 'decodeErrors', value: String(status.decodeErrors ?? 0) },
  ];
}
