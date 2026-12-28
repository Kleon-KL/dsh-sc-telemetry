/** Locale-neutral view helpers for the DSH sidebar panel. Pure functions. */

export const DASH = '—';
export const WARNING_STATES = ['MINOR_FLASHING', 'MINOR_ON', 'MAJOR_FLASHING', 'MAJOR_ON'];
export const ANNUNCIATOR_KEYS = ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'];
export const UNVERIFIED_LIGHTS = ['pwr', 'cool', 'misl'];
export const POWER_KEYS = ['powerplants', 'engines', 'weapons', 'coolers', 'lifeSupport', 'gravityGenerators', 'sensors', 'shieldGenerators', 'shieldEmitters'];
export const IFCS_KEYS = ['coupled', 'esp', 'gravityCompensation', 'gSafe', 'cruiseMode', 'speedLimiter', 'proximityAssist', 'proximityAssistLanding', 'stability', 'core', 'windCompensation', 'commandBehaviour'];
export const TREND_KEYS = ['speed', 'altitude', 'shield', 'hydrogen', 'g'];
export const MFD_PAGES = ['flight', 'systems', 'weapons', 'pilot', 'trends', 'config'];

export function stepMfdPage(current, delta) {
  const idx = MFD_PAGES.indexOf(current);
  const base = idx >= 0 ? idx : 0;
  return MFD_PAGES[(base + delta + MFD_PAGES.length) % MFD_PAGES.length];
}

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
export function compassDir(deg) {
  if (!isNum(deg)) return '';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
export function headingText(deg) {
  if (!isNum(deg)) return DASH;
  const norm = Math.round((((deg % 360) + 360) % 360)) % 360;
  return String(norm).padStart(3, '0') + '°';
}
export function distanceText(m) {
  if (!isNum(m) || m < 0) return DASH;
  const a = Math.abs(m);
  if (a >= 1e9) return num(m / 1e9, 2) + ' Gm';
  if (a >= 1e6) return num(m / 1e6, 2) + ' Mm';
  if (a >= 1e3) return num(m / 1e3, 1) + ' km';
  return num(m, 0) + ' m';
}
export function etaText(sec) {
  if (!isNum(sec) || sec < 0) return DASH;
  const total = Math.round(sec);
  if (total >= 3600) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return h + 'h ' + m + 'm';
  }
  if (total >= 60) {
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + 'm ' + s + 's';
  }
  return total + 's';
}
export function bitrateText(bps) {
  if (!isNum(bps) || bps < 0) return DASH;
  if (bps >= 1e6) return num(bps / 1e6, 2) + ' Mbps';
  if (bps >= 1e3) return num(bps / 1e3, 1) + ' kbps';
  return num(bps, 0) + ' bps';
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

/** Host reasonCode values that have a `reason.<code>` dictionary entry. */
export const REASON_CODES = ['missing', 'rejected', 'unimplemented', 'decode-failed', 'unavailable', 'stream-ended', 'open-failed', 'no-frames'];

/** Dictionary key for the status label: an `unauthorized` state caused by no passphrase at all
 *  reads "no passphrase" instead of "passphrase rejected"; the colors and actions stay the same. */
export function statusLabelKey(code, status) {
  if (code === 'unauthorized' && status?.reasonCode === 'missing') return 'status.noPassphrase';
  return 'status.' + code;
}

/** Banner explanation for a status: a dictionary key + vars when the Host sent a known reasonCode,
 *  otherwise the Host's own fallback text. `detail` is scrubbed technical text shown as-is. */
export function reasonOf(status) {
  if (!status) return null;
  const detail = typeof status.reasonDetail === 'string' && status.reasonDetail ? status.reasonDetail : null;
  if (typeof status.reasonCode === 'string' && REASON_CODES.includes(status.reasonCode)) {
    const seconds = isNum(status.staleAfterMs) && status.staleAfterMs > 0 ? Math.round(status.staleAfterMs / 1000) : 3;
    return { key: 'reason.' + status.reasonCode, vars: { seconds }, text: null, detail };
  }
  if (typeof status.reason === 'string' && status.reason) return { key: null, vars: null, text: status.reason, detail: null };
  return null;
}

export function shipTitle(ship) {
  if (!ship) return { name: null, className: null, manufacturer: null };
  const name = typeof ship.name === 'string' && ship.name.trim() ? ship.name.split(String.fromCharCode(10)).map((s) => s.trim()).filter(Boolean).join(' / ') : null;
  return { name, className: ship.className || null, manufacturer: ship.manufacturer || null };
}

export function gaugesOf(snapshot) {
  const s = snapshot?.ship, f = s?.flight;
  const list = [
    { key: 'speed', value: kmh(f?.speedMps), sub: isNum(f?.speedMps) ? num(f.speedMps, 2) + ' m/s' : null, ratio: isNum(f?.speedMps) ? clampRatio(f.speedMps / 1000) : null, tone: '' },
    { key: 'heading', value: headingText(f?.headingDeg), sub: isNum(f?.headingDeg) ? compassDir(f.headingDeg) : null, ratio: null, tone: '' },
    { key: 'altitude', value: metres(f?.altitudeM), sub: null, ratio: null, tone: '' },
    { key: 'radarAltitude', value: metres(f?.radarAltitudeM), sub: null, ratio: null, tone: '' },
    { key: 'verticalSpeed', value: mps(f?.verticalSpeedMps, 1), sub: null, ratio: isNum(f?.verticalSpeedMps) ? clampRatio(f.verticalSpeedMps / 400 + 0.5) : null, tone: '' },
    { key: 'g', value: isNum(f?.gCurrent) ? num(f.gCurrent, 2) + ' g' : DASH, sub: null, subKey: isNum(f?.gMax) ? 'gPeak' : null, subVars: { v: num(f?.gMax, 2) }, ratio: isNum(f?.gCurrent) ? clampRatio(f.gCurrent / 10) : null, tone: isNum(f?.gCurrent) && f.gCurrent > 8 ? 'warn' : '' },
    { key: 'atmosphericDensity', value: isNum(f?.atmosphericDensity) ? num(f.atmosphericDensity, 4) + ' kg/m³' : DASH, sub: null, ratio: null, tone: '', unverified: true },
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

export function quantumTravelOf(ship) {
  const mode = ship?.masterMode?.mode ?? null;
  const qt = ship?.quantumTravel ?? null;
  const visible = mode === 'NAVIGATION' && !!qt;
  if (!qt) {
    return {
      visible: false, state: null, spoolRatio: null, spoolText: DASH, calibrationRatio: null, calibrationText: DASH,
      destinationName: null, destinationId: null, etaText: DASH, distanceText: DASH, showDestination: false, showTravelStats: false,
    };
  }
  const state = qt.state ?? null;
  const spoolRatio = clampRatio(qt.spoolRatio);
  const calibrationRatio = clampRatio(qt.calibrationRatio);
  const showDestination = state === 'ALIGNING' || state === 'TRAVELING';
  const showTravelStats = state === 'TRAVELING';
  return {
    visible,
    state,
    spoolRatio,
    spoolText: spoolRatio == null ? DASH : pct(spoolRatio * 100, 0),
    calibrationRatio,
    calibrationText: calibrationRatio == null ? DASH : pct(calibrationRatio * 100, 0),
    destinationName: showDestination ? (qt.destination?.displayName ?? null) : null,
    destinationId: showDestination ? (qt.destination?.id ?? null) : null,
    etaText: showTravelStats ? etaText(qt.etaSeconds) : DASH,
    distanceText: showTravelStats ? distanceText(qt.remainingDistanceM) : DASH,
    showDestination,
    showTravelStats,
  };
}

export function weaponsOf(snapshot) {
  const w = snapshot?.weapons ?? null;
  if (!w) {
    return { present: false, presetName: null, presetIndex: null, weapons: [], decoy: null, noise: null };
  }
  return {
    present: true,
    presetName: w.presetName || null,
    presetIndex: isNum(w.presetIndex) ? w.presetIndex : null,
    weapons: Array.isArray(w.weapons) ? w.weapons.map((x, i) => ({
      key: String(i),
      name: x.name || null,
      isPowered: x.isPowered === true,
      readyToFire: x.readyToFire === true,
      containedInPreset: x.containedInPreset === true,
    })) : [],
    decoy: isNum(w.countermeasures?.decoy) ? w.countermeasures.decoy : null,
    noise: isNum(w.countermeasures?.noise) ? w.countermeasures.noise : null,
  };
}

export function gameViewOf(snapshot) {
  const g = snapshot?.game ?? null;
  if (!g) return { present: false, state: null, menuOpen: null, gameMode: null, hasDebug: false, debug: null };
  const d = g.debug ?? null;
  return {
    present: true,
    state: g.state ?? null,
    menuOpen: typeof g.menuOpen === 'boolean' ? g.menuOpen : null,
    gameMode: g.gameMode || null,
    hasDebug: !!d,
    debug: d ? {
      fps: isNum(d.fps) ? num(d.fps, 1) : DASH,
      frameTimeMs: isNum(d.frameTimeMs) ? num(d.frameTimeMs, 2) + ' ms' : DASH,
      mainThreadMs: isNum(d.mainThreadMs) ? num(d.mainThreadMs, 2) + ' ms' : DASH,
      renderThreadMs: isNum(d.renderThreadMs) ? num(d.renderThreadMs, 2) + ' ms' : DASH,
      gpuMs: isNum(d.gpuMs) ? num(d.gpuMs, 2) + ' ms' : DASH,
      vram: d.vram ? (num(d.vram.usedMb, 0) + ' / ' + num(d.vram.budgetMb, 0) + ' MiB') : DASH,
      vramRatio: d.vram && isNum(d.vram.usedMb) && isNum(d.vram.budgetMb) && d.vram.budgetMb > 0 ? clampRatio(d.vram.usedMb / d.vram.budgetMb) : null,
      serverFps: d.server ? (isNum(d.server.fps) ? num(d.server.fps, 1) + ' fps' : DASH) : DASH,
      serverFrameRange: d.server ? (num(d.server.minFrameTimeMs, 1) + ' / ' + num(d.server.maxFrameTimeMs, 1) + ' ms') : DASH,
      serverHitch: d.server ? num(d.server.hitchCount, 0) : DASH,
      pingMs: d.network ? (isNum(d.network.pingMs) ? num(d.network.pingMs, 1) + ' ms' : DASH) : DASH,
      packetLoss: d.network ? pct(d.network.packetLossPercent, 2) : DASH,
      bitrateIn: d.network ? bitrateText(d.network.bitsPerSecondIn) : DASH,
      bitrateOut: d.network ? bitrateText(d.network.bitsPerSecondOut) : DASH,
      universeTime: d.universeTimeIso || DASH,
      shardName: d.shardName || null,
      shardId: d.shardId || null,
    } : null,
  };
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
  return ANNUNCIATOR_KEYS.map((k) => ({ key: k, label: k.toUpperCase(), on: warningOn(a[k]), state: a[k] ?? 'UNSPECIFIED', unverified: UNVERIFIED_LIGHTS.includes(k) }));
}
export function pilotCardsOf(snapshot) {
  const p = snapshot?.pilot; if (!p) return [];
  const cards = [];
  if (p.health) {
    const hr = isNum(p.health.max) && p.health.max > 0 ? clampRatio(p.health.current / p.health.max) : null;
    const low = hr != null ? hr < 0.3 : p.health.current < 30;
    cards.push({ key: 'health', value: num(p.health.current, 0) + ' / ' + num(p.health.max, 0), ratio: hr, tone: low ? 'warn' : '' });
  }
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
  if (pilot?.operatorMode && pilot.operatorMode !== 'UNSPECIFIED') parts.push(pilot.operatorMode);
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
  const rows = Array.isArray(points) ? points.filter((p) => p && isNum(p.t) && isNum(p[key])) : [];
  if (rows.length < 2) return { points: '', path: '', min: null, max: null, samples: rows.length };
  let lo = min ?? Infinity, hi = max ?? -Infinity;
  for (const p of rows) { if (p[key] < lo) lo = p[key]; if (p[key] > hi) hi = p[key]; }
  // A flat series is drawn as a flat line at the bottom; the reported min/max stay the true range
  // (widening hi here used to show a parked ship as "0 – 1 km/h" and full shields as "100 – 101 %").
  const vspan = hi > lo ? hi - lo : 1;
  const t0 = rows[0].t, t1 = rows[rows.length - 1].t, span = Math.max(1, t1 - t0);
  const xy = rows.map((p) => [3 + ((p.t - t0) / span) * (width - 6), height - 4 - ((p[key] - lo) / vspan) * (height - 8)]);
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
    landed: typeof s?.landed === 'boolean' ? s.landed : null, gear: s?.gear ?? null, vtol: s?.vtol ?? null,
    transformation: s?.transformation ?? null, doors: s?.doors ?? null, type: s?.type ?? null,
    lightsOn: typeof s?.lightsEnabled === 'boolean' ? s.lightsEnabled : null, spooledMode: s?.masterMode?.spooled === true,
    quantumTravel: quantumTravelOf(s),
    gauges: gaugesOf(snapshot), faces: facesOf(s), power: powerOf(s), ifcs: ifcsOf(s), lights: lightsOf(s), pilot: pilotCardsOf(snapshot),
  };
}

/** Client-side pre-check mirroring the Host validator (the Host is authoritative). */
export function passphraseProblem(value) {
  if (typeof value !== 'string' || !value.trim()) return 'empty';
  const v = value.trim();
  if (v.length > 1024) return 'too-long';
  if (!/^[\x20-\x7E]+$/.test(v)) return 'bad-format'; // printable ASCII; inner spaces allowed (edges trimmed)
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

export function rampFillWidth(ratio, maxWidth = 180) {
  const r = clampRatio(ratio);
  if (r == null) return 0;
  const w = isNum(maxWidth) && maxWidth > 0 ? maxWidth : 180;
  return Math.round(r * w * 10) / 10;
}

export function shieldSchematicOf(ship) {
  const faces = Array.isArray(ship?.shields?.faces) ? ship.shields.faces : [];
  const toneOf = (r) => (r == null ? '' : r < 0.25 ? 'crit' : r < 0.5 ? 'warn' : '');
  const mk = (id, index, raw) => {
    const r = clampRatio(raw);
    return { id, index, ratio: r, text: r == null ? DASH : pct(r * 100, 0), tone: toneOf(r) };
  };
  let layout = 'none';
  let mapped = [];
  if (faces.length >= 4) {
    layout = 'quad';
    mapped = [mk('front', 0, faces[0]), mk('back', 1, faces[1]), mk('left', 2, faces[2]), mk('right', 3, faces[3])];
  } else if (faces.length === 2) {
    layout = 'dual';
    mapped = [mk('front', 0, faces[0]), mk('back', 1, faces[1])];
  } else if (faces.length === 1) {
    layout = 'bubble';
    mapped = [mk('bubble', 0, faces[0])];
  }
  const lvl = clampRatio(ship?.shields?.level);
  const hull = clampRatio(ship?.hull);
  return {
    layout,
    faces: mapped,
    overallRatio: lvl,
    overallText: lvl == null ? DASH : String(Math.round(lvl * 100)),
    overallTone: toneOf(lvl),
    hullRatio: hull,
    hullText: hull == null ? DASH : String(Math.round(hull * 100)),
    hullTone: toneOf(hull),
  };
}

export function flightIndicatorsOf(ship) {
  if (!ship) return [];
  const isDep = (v) => v === 'DEPLOYED' || v === 'DEPLOYING';
  return [
    { key: 'landed', label: 'LAND', on: ship.landed === true },
    { key: 'gear', label: 'GEAR', on: isDep(ship.gear) },
    { key: 'vtol', label: 'VTOL', on: isDep(ship.vtol) },
    { key: 'xform', label: 'XFORM', on: isDep(ship.transformation) },
    { key: 'doors', label: 'DOORS', on: ship.doors?.openState === 'OPENED' },
    { key: 'lock', label: 'LOCK', on: ship.doors?.lockState === 'LOCKED' },
    { key: 'coupled', label: 'CPLD', on: ship.ifcs?.coupled?.active === true },
    { key: 'gSafe', label: 'GSAF', on: ship.ifcs?.gSafe?.active === true },
    { key: 'cruise', label: 'CRZ', on: ship.ifcs?.cruiseMode?.active === true },
    { key: 'spdLim', label: 'SLIM', on: ship.ifcs?.speedLimiter?.active === true },
  ];
}

export function statusRowsOf(status) {
  if (!status) return [];
  return [
    { labelKey: 'target', value: status.target ?? DASH },
    { labelKey: 'passphrase', value: status.hasPassphrase ? 'passphraseSet' : 'passphraseMissing', isKey: true },
    { labelKey: 'recording', value: status.recording?.active ? 'recordingOn' : status.recording?.failed ? 'recordingFailed' : 'recordingOff', isKey: true },
    { labelKey: 'decodeErrors', value: String(status.decodeErrors ?? 0) },
  ];
}

/** ---------- MFD instrument helpers (pure, locale-neutral) ---------- */

// Bounded tick generation shared by the heading tape and altitude scale.
const MFD_MAX_TICKS = 360;
function mfdFitStep(span, step, maxMarks) {
  const approx = span / step + 1;
  if (isNum(approx) && approx <= maxMarks) return step;
  const factor = isNum(approx) ? Math.ceil(approx / maxMarks) : 0;
  const widened = factor > 0 ? step * factor : NaN;
  if (isNum(widened) && widened > 0 && span / widened + 1 <= maxMarks) return widened;
  return span / Math.max(1, maxMarks - 1);
}

/** Degrees normalized to [0, 360), rounded to 6 decimals; 360 itself becomes 0. */
function mfdNormalizeDeg(v) {
  let d = ((v % 360) + 360) % 360;
  d = round(d, 6);
  return d >= 360 ? 0 : d;
}

/** Heading tape centered on the current heading.
 * Ticks sit on absolute multiples of stepDeg; `offset` is the signed delta from the heading.
 * spanDeg is capped at 360 (a full-circle tape is half-open so the ends never duplicate). */
export function headingTapeOf(headingDeg, opts = {}) {
  if (!isNum(headingDeg)) return { heading: null, marks: [] };
  const o = opts && typeof opts === 'object' ? opts : {};
  const heading = mfdNormalizeDeg(headingDeg);
  const spanRaw = isNum(o.spanDeg) && o.spanDeg > 0 ? o.spanDeg : 80;
  const stepRaw = isNum(o.stepDeg) && o.stepDeg > 0 ? o.stepDeg : 5;
  const span = Math.min(spanRaw, 360);
  const step = mfdFitStep(span, stepRaw, MFD_MAX_TICKS);
  const half = span / 2;
  const low = heading - half;
  const high = heading + half;
  const eps = 1e-9;
  const kStart = Math.ceil(low / step - eps);
  const kEnd = Math.floor(high / step + (span >= 360 ? -eps : eps));
  const marks = [];
  const seen = Object.create(null);
  for (let k = kStart; k <= kEnd; k++) {
    const raw = k * step;
    const offRaw = raw - heading;
    if (offRaw < -half - 1e-6 || offRaw > half + 1e-6) continue;
    const deg = mfdNormalizeDeg(raw);
    const key = String(deg);
    if (seen[key]) continue;
    seen[key] = true;
    let x = 50 + (offRaw / span) * 100;
    if (x < 0) x = 0; else if (x > 100) x = 100;
    marks.push({
      key,
      deg,
      offset: round(offRaw, 6),
      x: round(x, 6),
      major: deg % 15 === 0,
      cardinal: deg % 45 === 0 ? compassDir(deg) : null,
    });
  }
  return { heading, marks };
}

/** Vertical altitude scale centered on the current altitude.
 * Marks are absolute multiples of stepM inside [min, max]; y runs 0 (top, max) .. 100 (bottom, min). */
export function altitudeScaleOf(altitudeM, opts = {}) {
  if (!isNum(altitudeM)) return { value: null, min: null, max: null, marks: [] };
  const o = opts && typeof opts === 'object' ? opts : {};
  const span = isNum(o.spanM) && o.spanM > 0 ? o.spanM : 1000;
  const stepRaw = isNum(o.stepM) && o.stepM > 0 ? o.stepM : 200;
  const min = altitudeM - span / 2;
  const max = altitudeM + span / 2;
  const step = mfdFitStep(span, stepRaw, MFD_MAX_TICKS);
  const eps = 1e-9;
  const outTol = step * 1e-6 + 1e-9;
  const kStart = Math.ceil(min / step - eps);
  const kEnd = Math.floor(max / step + eps);
  const marks = [];
  const seen = Object.create(null);
  for (let k = kStart; k <= kEnd; k++) {
    let m = round(k * step, 6);
    if (m === 0) m = 0;
    if (m < min - outTol || m > max + outTol) continue;
    const key = String(m);
    if (seen[key]) continue;
    seen[key] = true;
    let y = 50 - ((m - altitudeM) / span) * 100;
    if (y < 0) y = 0; else if (y > 100) y = 100;
    marks.push({ key, m, y: round(y, 6) });
  }
  return { value: altitudeM, min, max, marks };
}

/** SVG arc from startDeg clockwise by ratio * sweepDeg (defaults: 135° + 270° of a r=74 circle).
 * A single arc cannot draw 360°; sweepDeg is clamped to 359.999. Coordinates use 2 decimals. */
export function arcPathOf(ratio, opts = {}) {
  if (!isNum(ratio) || ratio <= 0) return '';
  const o = opts && typeof opts === 'object' ? opts : {};
  const cx = isNum(o.cx) ? o.cx : 100;
  const cy = isNum(o.cy) ? o.cy : 100;
  const r = isNum(o.r) && o.r > 0 ? o.r : 74;
  const startDeg = isNum(o.startDeg) ? o.startDeg : 135;
  let sweepDeg = isNum(o.sweepDeg) && o.sweepDeg > 0 ? o.sweepDeg : 270;
  if (sweepDeg > 359.999) sweepDeg = 359.999;
  const clamped = ratio >= 1 ? 1 : ratio;
  const angle = sweepDeg * clamped;
  const rad = Math.PI / 180;
  const x0 = cx + r * Math.cos(startDeg * rad);
  const y0 = cy + r * Math.sin(startDeg * rad);
  const x1 = cx + r * Math.cos((startDeg + angle) * rad);
  const y1 = cy + r * Math.sin((startDeg + angle) * rad);
  const largeArc = angle > 180 ? 1 : 0;
  return 'M ' + num(x0, 2) + ' ' + num(y0, 2) + ' A ' + num(r, 2) + ' ' + num(r, 2) + ' 0 ' + largeArc + ' 1 ' + num(x1, 2) + ' ' + num(y1, 2);
}

/** n LED booleans, left to right: the first round(clamp(ratio) * n) are lit.
 * n is floored and clamped to 1..128; anything non-numeric or <= 0 yields []. */
export function ledSegmentsOf(ratio, n = 20) {
  if (!isNum(n)) return [];
  const count = Math.min(128, Math.floor(n));
  if (count <= 0) return [];
  const r = clampRatio(ratio);
  const lit = r == null ? 0 : Math.round(r * count);
  return Array.from({ length: count }, (_, i) => i < lit);
}

function mfdDimension(v, fallback, max) {
  if (!isNum(v)) return fallback;
  const n = Math.floor(v);
  return n <= 0 ? 0 : n > max ? max : n;
}

/** rows x cols LED booleans (rows top-to-bottom). Lit cells fill from the bottom row upward, left to right.
 * Non-finite dims fall back to (4, 20); finite dims are floored and clamped to 0..64. */
export function ledMatrixOf(ratio, rows = 4, cols = 20) {
  const rowCount = mfdDimension(rows, 4, 64);
  const colCount = mfdDimension(cols, 20, 64);
  const r = clampRatio(ratio);
  const total = r == null ? 0 : Math.round(r * rowCount * colCount);
  const out = [];
  for (let ri = 0; ri < rowCount; ri++) out.push(Array(colCount).fill(false));
  let left = total;
  for (let ri = rowCount - 1; ri >= 0 && left > 0; ri--) {
    for (let ci = 0; ci < colCount && left > 0; ci++) {
      out[ri][ci] = true;
      left--;
    }
  }
  return out;
}

/** Fixed-shape illustrative pulse waveform (not ECG data), one identical 88px cycle per heartbeat.
 * The path holds `cycles` copies spanning 0 .. cycles*cycleWidth; a -cycleWidth CSS translate loops seamlessly.
 * Invalid bpm yields an empty result. width clamps to 1..4096 (default 600); height clamps to 24..512 (default 64). */
export function pulseWaveOf(bpm, width = 600, height = 64) {
  if (!isNum(bpm) || bpm <= 0) {
    return { bpm: null, valid: false, periodMs: null, cycleWidth: 0, cycles: 0, path: '' };
  }
  const w = isNum(width) && width > 0 ? Math.min(width, 4096) : 600;
  const hRaw = isNum(height) && height > 0 ? height : 64;
  const h = Math.min(512, Math.max(24, hRaw));
  const cycleWidth = 88;
  const cycles = Math.max(4, Math.ceil(w / cycleWidth) + 1);
  const yb = h * 0.72;
  const yp = h * 0.65;
  const yq = h * 0.78;
  const yr = h * 0.08;
  const ys = h * 0.94;
  const yrb = h * 0.68;
  const yt = h * 0.55;
  const f = (v) => num(v, 2);
  const parts = [];
  for (let i = 0; i < cycles; i++) {
    const x = i * cycleWidth;
    parts.push(
      'M ' + x + ' ' + f(yb) +
      ' Q ' + (x + 9) + ' ' + f(yp) + ' ' + (x + 12) + ' ' + f(yp) +
      ' Q ' + (x + 15) + ' ' + f(yp) + ' ' + (x + 18) + ' ' + f(yb) +
      ' L ' + (x + 30) + ' ' + f(yb) +
      ' L ' + (x + 33) + ' ' + f(yq) +
      ' L ' + (x + 36) + ' ' + f(yr) +
      ' L ' + (x + 39) + ' ' + f(ys) +
      ' L ' + (x + 42) + ' ' + f(yrb) +
      ' L ' + (x + 45) + ' ' + f(yb) +
      ' L ' + (x + 56) + ' ' + f(yb) +
      ' Q ' + (x + 61) + ' ' + f(yt) + ' ' + (x + 66) + ' ' + f(yt) +
      ' Q ' + (x + 71) + ' ' + f(yt) + ' ' + (x + 76) + ' ' + f(yb) +
      ' L ' + (x + 88) + ' ' + f(yb),
    );
  }
  return {
    bpm,
    valid: true,
    periodMs: 60000 / bpm,
    cycleWidth,
    cycles,
    path: parts.join(' '),
    width: w,
    height: h,
  };
}
