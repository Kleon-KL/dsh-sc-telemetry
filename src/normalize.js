/** Pure normalization of decoded raw frames into JSON-safe snapshots (schema 1).
 * Unknown or out-of-range numbers become null; absent never becomes 0. */

export const SCHEMA = 1;
export const STALE_AFTER_MS = 3000;
export const SEAT_RAW = Symbol.for('dsh-sc-telemetry.seatRaw');
const ABSENT_SENTINEL = 1e30;
const ABSENT_ALTITUDE = ABSENT_SENTINEL;
const MAX_DATE_MS = 8640000000000000;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const nonNeg = (v, max = Number.MAX_SAFE_INTEGER) => (finite(v) && v >= 0 && v <= max ? v : null);
const ratio = (v) => (finite(v) && v >= -0.001 && v <= 1.001 ? Math.min(1, Math.max(0, v)) : null);
const pct100 = (v) => (finite(v) && v >= -0.01 && v <= 100.01 ? Math.min(100, Math.max(0, v)) : null);
const altitude = (v) => (finite(v) && Math.abs(v) < ABSENT_ALTITUDE ? v : null);
const enumVal = (v) => (typeof v === 'string' && v && v !== 'UNSPECIFIED' ? v : null);
const stripEntityId = (s) => (typeof s === 'string' ? s.replace(/_\d{9,}$/, '') : null);

function gauge100(g) {
  if (!g) return null;
  const current = pct100(g.current);
  if (current == null) return null;
  return { current, max: pct100(g.max) };
}
function gaugeUnit(g) {
  if (!g) return null;
  const current = ratio(g.current);
  if (current == null) return null;
  return { current, max: ratio(g.max) };
}
function availability(a) {
  if (!a) return null;
  return { enabled: a.enabled === true, active: a.active === true };
}
function finOrNull(v) { return finite(v) && Math.abs(v) < ABSENT_SENTINEL ? v : null; }

/** @param {object} frame decoded by codec.decodeStreamResponse
 *  @param {{receivedAt?: number, ownerSeat?: string}} opts */
export function normalizeFrame(frame, opts = {}) {
  const receivedAt = opts.receivedAt ?? Date.now();
  const raw = frame ?? {};
  const a = raw.actor ?? null;
  const v = raw.vehicle?.state ?? null;
  const w = raw.weapons ?? null;
  const unverified = [];

  let pilot = null;
  if (a) {
    const vi = a.vitals ?? {};
    const st = a.state ?? {};
    const en = a.environment ?? {};
    const oxygen = gaugeUnit(vi.oxygen);
    if (oxygen) unverified.push('oxygen');
    const bodyTemperatureC = finOrNull(vi.bodyTemperature?.current);
    if (bodyTemperatureC != null) unverified.push('bodyTemperature');
    const intoxicationLevel = Number.isInteger(vi.intoxicationLevel) ? vi.intoxicationLevel : null;
    if (intoxicationLevel != null && intoxicationLevel > 0) unverified.push('intoxication');
    const ambientRadiationRate = finOrNull(en.ambientRadiationRate);
    if (ambientRadiationRate != null) unverified.push('radiation');
    pilot = {
      health: gauge100(vi.health),
      oxygen,
      hunger: gauge100(vi.hunger),
      thirst: gauge100(vi.thirst),
      bodyTemperatureC,
      heartRateBpm: nonNeg(vi.heartRate, 400),
      gravityG: nonNeg(vi.gravity, 100),
      pressureAtm: nonNeg(vi.pressure, 10000),
      intoxicationLevel,
      locomotion: enumVal(st.locomotion),
      crewRole: enumVal(st.crewRole),
      operatorMode: enumVal(st.operatorMode),
      seatName: stripEntityId(st.seatName) || null,
      environment: {
        externalTemperatureC: finOrNull(en.externalTemperature),
        ambientRadiationRate,
        breathableAtmosphere: typeof en.breathableAtmosphere === 'boolean' ? en.breathableAtmosphere : null,
      },
    };
    Object.defineProperty(pilot, SEAT_RAW, {
      value: typeof st.seatName === 'string' && st.seatName ? st.seatName : null,
      enumerable: false,
      configurable: false,
    });
  }

  let ship = null;
  if (v) {
    const fl = v.flight ?? null;
    const ins = fl?.instruments ?? null;
    const fs = fl?.state ?? null;
    const fset = fl?.settings ?? null;
    const sh = v.shields ?? null;
    const pw = v.power ?? null;
    const an = v.annunciators ?? null;
    let flight = null;
    if (ins) {
      const hydrogenFuel = ratio(ins.hydrogenFuel);
      const quantumFuel = ratio(ins.quantumFuel);
      if (quantumFuel != null) unverified.push('quantumFuel');
      const atmosphericDensity = nonNeg(ins.atmosphericDensity, 1e9);
      if (atmosphericDensity != null) unverified.push('atmosphericDensity');
      const headingDeg = finite(ins.heading) && Math.abs(ins.heading) < ABSENT_SENTINEL ? ((ins.heading % 360) + 360) % 360 : null;
      const boostRaw = ins.boost ?? null;
      flight = {
        speedMps: nonNeg(ins.speed, 1e6),
        hydrogenFuel, hydrogenPct: hydrogenFuel == null ? null : hydrogenFuel * 100,
        quantumFuel, quantumPct: quantumFuel == null ? null : quantumFuel * 100,
        gCurrent: finOrNull(ins.gMeter?.current),
        gMax: finOrNull(ins.gMeter?.max),
        boost: boostRaw ? {
          engaged: boostRaw.engaged === true,
          output: ratio(boostRaw.output),
          reserves: ratio(boostRaw.reserves),
          critical: boostRaw.critical === true,
        } : null,
        altitudeM: altitude(ins.altitude),
        radarAltitudeM: altitude(ins.radarAltitude),
        verticalSpeedMps: finOrNull(ins.verticalSpeed),
        atmosphericDensity,
        headingDeg,
      };
    }
    let annunciators = null;
    if (an) {
      annunciators = {};
      for (const k of ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl']) {
        annunciators[k] = typeof an[k] === 'string' ? an[k] : 'UNSPECIFIED';
      }
      for (const k of ['pwr', 'cool', 'misl']) if (enumVal(annunciators[k])) unverified.push(k + 'Light');
    }
    let ifcs = null;
    if (fset) {
      ifcs = {
        coupled: availability(fset.ifcsCoupled),
        esp: availability(fset.ifcsEsp),
        gravityCompensation: availability(fset.ifcsGravityCompensation),
        gSafe: availability(fset.ifcsGSafe),
        cruiseMode: availability(fset.ifcsCruiseMode),
        speedLimiter: availability(fset.ifcsSpeedLimiter),
        proximityAssist: availability(fset.ifcsProximityAssist),
        proximityAssistLanding: availability(fset.ifcsProximityAssistLanding),
        stability: availability(fset.ifcsStability),
        core: availability(fset.ifcsCore),
        windCompensation: availability(fset.ifcsWindCompensation),
        commandBehaviour: availability(fset.ifcsCommandBehaviour),
        gSafeDisabledByBoost: fset.ifcsGSafeDisabledByBoost === true,
      };
    }
    const qt = v.quantumTravel ?? null;
    if (v.lightsEnabled === true) unverified.push('lights');
    ship = {
      name: (typeof v.name === 'string' && v.name.trim()) || null,
      className: (typeof v.className === 'string' && v.className) || null,
      manufacturer: (typeof v.manufacturer === 'string' && v.manufacturer) || null,
      type: enumVal(v.type),
      masterMode: v.masterMode ? { mode: enumVal(v.masterMode.mode), spooled: v.masterMode.spooled === true } : null,
      quantumTravel: qt ? {
        state: enumVal(qt.state),
        spoolRatio: ratio(qt.spoolRatio),
        calibrationRatio: ratio(qt.calibrationRatio),
        destination: qt.destination && (qt.destination.displayName || qt.destination.id)
          ? {
            id: (typeof qt.destination.id === 'string' && qt.destination.id) || null,
            displayName: (typeof qt.destination.displayName === 'string' && qt.destination.displayName) || null,
          }
          : null,
        etaSeconds: nonNeg(qt.etaSeconds, 1e9),
        remainingDistanceM: nonNeg(qt.remainingDistanceM, 1e16),
      } : null,
      landed: typeof fs?.isLanded === 'boolean' ? fs.isLanded : null,
      gear: enumVal(fs?.gear),
      vtol: enumVal(fs?.vtol),
      transformation: enumVal(fs?.transformation),
      lightsEnabled: typeof v.lightsEnabled === 'boolean' ? v.lightsEnabled : null,
      doors: v.doors ? { openState: enumVal(v.doors.openState), lockState: enumVal(v.doors.lockState) } : null,
      power: pw ? {
        powerplants: pw.powerplants === true, engines: pw.engines === true, weapons: pw.weapons === true, coolers: pw.coolers === true,
        lifeSupport: pw.lifeSupport === true, gravityGenerators: pw.gravityGenerators === true, sensors: pw.sensors === true,
        shieldGenerators: pw.shieldGenerators === true, shieldEmitters: pw.shieldEmitters === true,
      } : null,
      shields: sh ? { level: ratio(sh.level), faces: Array.isArray(sh.faces) ? sh.faces.map(ratio) : [] } : null,
      hull: ratio(v.health),
      annunciators,
      ifcs,
      flight,
    };
  }

  let weapons = null;
  if (w) {
    const cm = { decoy: null, noise: null };
    if (Array.isArray(w.countermeasures)) {
      for (const c of w.countermeasures) {
        const key = c.type === 'DECOY' ? 'decoy' : c.type === 'NOISE' ? 'noise' : null;
        if (key && finite(c.amount) && c.amount >= 0) cm[key] = c.amount;
      }
    }
    weapons = {
      presetName: typeof w.presetName === 'string' && w.presetName ? w.presetName : null,
      presetIndex: Number.isInteger(w.presetIndex) ? w.presetIndex : null,
      weapons: Array.isArray(w.weapons) ? w.weapons.map((x) => ({ name: x.name || null, isPowered: x.isPowered === true, readyToFire: x.readyToFire === true, containedInPreset: x.containedInPreset === true })) : [],
      countermeasures: cm,
    };
  }

  const g = raw.game ?? null;
  let game = null;
  if (g) {
    const d = g.debug ?? null;
    let debug = null;
    if (d) {
      const uniMs = Number.isSafeInteger(d.universeTimeUnixMs) && d.universeTimeUnixMs > 0 && d.universeTimeUnixMs <= MAX_DATE_MS ? d.universeTimeUnixMs : null;
      debug = {
        fps: nonNeg(d.fps, 1e4),
        frameTimeMs: nonNeg(d.frameTimeMs, 1e6),
        mainThreadMs: nonNeg(d.mainThreadMs, 1e6),
        renderThreadMs: nonNeg(d.renderThreadMs, 1e6),
        gpuMs: nonNeg(d.gpuMs, 1e6),
        vram: d.vram ? { usedMb: nonNeg(d.vram.usedMb, 1e7), budgetMb: nonNeg(d.vram.budgetMb, 1e7) } : null,
        network: d.network ? {
          pingMs: nonNeg(d.network.pingMs, 1e6),
          packetLossPercent: pct100(d.network.packetLossPercent),
          bitsPerSecondIn: nonNeg(d.network.bitsPerSecondIn, 1e12),
          bitsPerSecondOut: nonNeg(d.network.bitsPerSecondOut, 1e12),
        } : null,
        server: d.server ? {
          fps: nonNeg(d.server.fps, 1e4),
          minFrameTimeMs: nonNeg(d.server.minFrameTimeMs, 1e6),
          maxFrameTimeMs: nonNeg(d.server.maxFrameTimeMs, 1e6),
          hitchCount: nonNeg(d.server.hitchCount, 1e9),
        } : null,
        universeTimeUnixMs: uniMs,
        universeTimeIso: uniMs == null ? null : new Date(uniMs).toISOString(),
        shardId: typeof d.shardId === 'string' && d.shardId ? d.shardId : null,
        shardName: typeof d.shardName === 'string' && d.shardName ? d.shardName : null,
      };
    }
    game = {
      state: enumVal(g.state),
      menuOpen: typeof g.menuOpen === 'boolean' ? g.menuOpen : null,
      gameMode: typeof g.gameMode === 'string' && g.gameMode.trim() ? g.gameMode.trim() : null,
      debug,
    };
  }

  // Balance is account-linked: kept out of publicSnapshot, recordings, history and panels.
  const auec = Number.isSafeInteger(a?.state?.uecBalance) && a.state.uecBalance >= 0 ? a.state.uecBalance : null;
  const out = {
    schema: SCHEMA,
    asOf: new Date(receivedAt).toISOString(),
    stale: false,
    pilot,
    ship,
    weapons,
    game,
    account: auec == null ? null : { auec },
    unverified,
  };
  // Seat the ship data still belongs to while the character data is missing (ownerKey only; never serialized).
  if (!pilot && typeof opts.ownerSeat === 'string' && opts.ownerSeat) {
    Object.defineProperty(out, SEAT_RAW, { value: opts.ownerSeat, enumerable: false, configurable: false });
  }
  return out;
}

/** Snapshot safe for recordings, panels and tools: no per-account balance and no debug/shard info. */
export function publicSnapshot(snapshot) {
  if (!snapshot) return null;
  const game = snapshot.game ? {
    state: snapshot.game.state ?? null,
    menuOpen: typeof snapshot.game.menuOpen === 'boolean' ? snapshot.game.menuOpen : null,
    gameMode: snapshot.game.gameMode ?? null,
  } : null;
  return { schema: snapshot.schema, asOf: snapshot.asOf, stale: snapshot.stale === true, pilot: snapshot.pilot, ship: snapshot.ship, weapons: snapshot.weapons, game, unverified: snapshot.unverified ?? [] };
}

/** Identity used to detect a seat / ship instance change (uses raw seat entity id when available). */
export function ownerKey(snapshot) {
  if (!snapshot?.ship) return null;
  const rawSeat = snapshot.pilot
    ? (snapshot.pilot[SEAT_RAW] ?? snapshot.pilot.seatName ?? '')
    : (snapshot[SEAT_RAW] ?? '');
  return (snapshot.ship.className ?? snapshot.ship.name ?? 'ship') + '|' + rawSeat;
}

export const ANNUNCIATOR_KEYS = ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'];
export function isWarningAnnunciator(state) {
  return typeof state === 'string' && state !== '' && !['NOMINAL', 'OFF', 'UNSPECIFIED'].includes(state);
}
export { finite, ratio, pct100, altitude };
