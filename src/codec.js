/**
 * Wire decoder for Star Citizen's local telemetry stream.
 *
 * Field numbers, wire types, and enum names follow the official Star Citizen 5.0
 * Telemetry SDK schema (developers.robertsspaceindustries.com, read-only subset).
 * No protobuf definition or generated stub is shipped. Unmapped fields (such as
 * location, contracts, force_feedback, turret, and action RPCs) are discarded on
 * purpose: produce only the allowlisted fields below.
 */

export class DecodeError extends Error {
  constructor(message) { super(message); this.name = 'DecodeError'; }
}

/** Non-enumerable Set of field names actually decoded from wire bytes for each message. */
export const WIRE_FIELDS = Symbol.for('dsh-sc-telemetry.wireFields');

const MAX_FIELD_NUMBER = 0x1fffffffn; // Protobuf max valid field number: (1 << 29) - 1 = 536870911

function readVarint(buf, pos) {
  let result = 0n, shift = 0n, i = pos;
  for (;;) {
    if (i >= buf.length) throw new DecodeError('truncated varint');
    const b = buf[i++];
    if (shift === 63n && b > 1) throw new DecodeError('varint overflow');
    if (shift > 63n) throw new DecodeError('varint too long');
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [result, i];
    shift += 7n;
  }
}

/** Iterate protobuf fields; yields [fieldNumber, wireType, value]. */
export function* iterFields(buf) {
  let i = 0;
  while (i < buf.length) {
    let tag;
    [tag, i] = readVarint(buf, i);
    const fieldBig = tag >> 3n;
    if (fieldBig < 1n || fieldBig > MAX_FIELD_NUMBER) throw new DecodeError('invalid field number ' + fieldBig);
    const field = Number(fieldBig), wt = Number(tag & 7n);
    if (wt === 0) { let v; [v, i] = readVarint(buf, i); yield [field, wt, v]; }
    else if (wt === 1) { if (i + 8 > buf.length) throw new DecodeError('truncated fixed64'); yield [field, wt, buf.subarray(i, i + 8)]; i += 8; }
    else if (wt === 2) { let len; [len, i] = readVarint(buf, i); const n = Number(len); if (!Number.isSafeInteger(n) || n < 0 || i + n > buf.length) throw new DecodeError('truncated length-delimited field'); yield [field, wt, buf.subarray(i, i + n)]; i += n; }
    else if (wt === 5) { if (i + 4 > buf.length) throw new DecodeError('truncated fixed32'); yield [field, wt, buf.subarray(i, i + 4)]; i += 4; }
    else throw new DecodeError('unsupported wire type ' + wt);
  }
}

const f32 = (v) => new DataView(v.buffer, v.byteOffset, 4).getFloat32(0, true);
const f64 = (v) => new DataView(v.buffer, v.byteOffset, 8).getFloat64(0, true);
const i64 = (v) => Number(BigInt.asIntN(64, v));
const i32 = (v) => Number(BigInt.asIntN(32, v));
const u32 = (v) => Number(BigInt.asUintN(32, v));
const str = (v) => new TextDecoder('utf-8', { fatal: false }).decode(v);

const LOCOMOTION = { 1: 'ON_FOOT', 2: 'EVA', 3: 'SEATED' };
const CREW_ROLE = { 1: 'PILOT', 2: 'GUNNER', 3: 'CREW' };
const VEHICLE_TYPE = { 1: 'SPACESHIP', 2: 'GROUND', 3: 'GRAVLEV', 4: 'BOAT' };
const MASTER_MODE = { 1: 'NAVIGATION', 2: 'SCM', 3: 'STEALTH' };
const DEPLOYMENT = { 1: 'RETRACTED', 2: 'DEPLOYING', 3: 'DEPLOYED', 4: 'RETRACTING' };
const ANNUNCIATOR = { 1: 'NOMINAL', 2: 'OFF', 3: 'MINOR_FLASHING', 4: 'MINOR_ON', 5: 'MAJOR_FLASHING', 6: 'MAJOR_ON' };
const CM_TYPE = { 1: 'DECOY', 2: 'NOISE' };
const OPERATOR_MODE = { 1: 'INACTIVE', 2: 'FLIGHT', 3: 'COMBAT', 4: 'TURRET', 5: 'MISSILE', 6: 'SCANNING', 7: 'MINING', 8: 'QUANTUM_NAVIGATION', 9: 'REFUEL', 11: 'SALVAGE' };
const QT_STATE = { 1: 'OFF', 2: 'IDLE', 3: 'ALIGNING', 4: 'TRAVELING', 5: 'COOLDOWN' };
const GAME_STATE = { 1: 'FRONT_END', 2: 'LOADING', 3: 'IN_GAME' };

const unknownEnum = (map, n) => map[n] ?? (n === 0 ? 'UNSPECIFIED' : 'UNKNOWN_' + n);
const bool = (v) => v !== 0n;

/** Read a message (bytes) using a field spec: { number: [name, kind, extra?] }.
 *  kind: f32|f64|optf32|optf64|opti32|optu32|optstr|bool|int32|int64|uint32|string|enum|msg|repmsg|repf32 with proto3 implicit defaults applied. */
function decodeMessage(data, spec) {
  const out = {};
  const seen = new Set();
  for (const [name, kind] of Object.values(spec)) {
    if (kind === 'msg' || kind === 'repmsg' || kind === 'optf32' || kind === 'optf64' || kind === 'opti32' || kind === 'optu32' || kind === 'optstr') continue;
    if (kind === 'repf32') { out[name] = []; continue; }
    if (kind === 'bool') out[name] = false;
    else if (kind === 'f32' || kind === 'f64') out[name] = 0;
    else if (kind === 'enum') out[name] = 'UNSPECIFIED';
    else if (kind === 'int32' || kind === 'int64' || kind === 'uint32') out[name] = 0;
    else if (kind === 'string') out[name] = '';
  }
  for (const [field, wt, raw] of iterFields(data)) {
    const e = spec[field];
    if (!e) continue; // unknown / undocumented field: drop
    const [name, kind, extra] = e;
    switch (kind) {
      case 'f32':
      case 'optf32': if (wt === 5) { out[name] = f32(raw); seen.add(name); } else if (wt === 1) { out[name] = f64(raw); seen.add(name); } break;
      case 'f64':
      case 'optf64': if (wt === 1) { out[name] = f64(raw); seen.add(name); } break;
      case 'bool': if (wt === 0) { out[name] = bool(raw); seen.add(name); } break;
      case 'int32':
      case 'opti32': if (wt === 0) { out[name] = i32(raw); seen.add(name); } break;
      case 'int64': if (wt === 0) { out[name] = i64(raw); seen.add(name); } break;
      case 'uint32':
      case 'optu32': if (wt === 0) { out[name] = u32(raw); seen.add(name); } break;
      case 'string':
      case 'optstr': if (wt === 2) { out[name] = str(raw); seen.add(name); } break;
      case 'enum': if (wt === 0) { out[name] = unknownEnum(extra, i32(raw)); seen.add(name); } break;
      case 'msg': if (wt === 2) { out[name] = decodeMessage(raw, extra); seen.add(name); } break;
      case 'repmsg': if (wt === 2) { (out[name] ??= []).push(decodeMessage(raw, extra)); seen.add(name); } break;
      case 'repf32':
        if (wt === 5) { out[name].push(f32(raw)); seen.add(name); }
        else if (wt === 1) { out[name].push(f64(raw)); seen.add(name); }
        else if (wt === 2) { if (raw.length % 4 !== 0) throw new DecodeError('truncated packed fixed32'); for (let j = 0; j + 4 <= raw.length; j += 4) out[name].push(f32(raw.subarray(j, j + 4))); seen.add(name); }
        break;
    }
  }
  Object.defineProperty(out, WIRE_FIELDS, { value: seen, enumerable: false, configurable: false });
  return out;
}

const GAUGE = { 1: ['current', 'f32'], 2: ['max', 'f32'] };
const AVAIL = { 1: ['enabled', 'bool'], 2: ['active', 'bool'] };
const ACTOR_VITALS = { 1: ['health', 'msg', GAUGE], 2: ['oxygen', 'msg', GAUGE], 3: ['hunger', 'msg', GAUGE], 4: ['thirst', 'msg', GAUGE], 5: ['bodyTemperature', 'msg', GAUGE], 7: ['heartRate', 'optf32'], 8: ['gravity', 'f32'], 9: ['pressure', 'f32'], 10: ['intoxicationLevel', 'opti32'] };
const ACTOR_STATE = { 1: ['locomotion', 'enum', LOCOMOTION], 2: ['crewRole', 'enum', CREW_ROLE], 3: ['seatName', 'string'], 4: ['uecBalance', 'int64'], 5: ['operatorMode', 'enum', OPERATOR_MODE] };
const ACTOR_ENV = { 1: ['externalTemperature', 'f32'], 2: ['ambientRadiationRate', 'f32'], 3: ['breathableAtmosphere', 'bool'] };
const ACTOR_FRAME = { 1: ['vitals', 'msg', ACTOR_VITALS], 2: ['state', 'msg', ACTOR_STATE], 3: ['environment', 'msg', ACTOR_ENV] };
const DOORS = { 1: ['openState', 'enum', { 1: 'OPENED', 2: 'CLOSED' }], 2: ['lockState', 'enum', { 1: 'UNLOCKED', 2: 'LOCKED' }] };
const ANNUNCIATORS = { 1: ['pwr', 'enum', ANNUNCIATOR], 2: ['wpn', 'enum', ANNUNCIATOR], 3: ['thr', 'enum', ANNUNCIATOR], 4: ['shld', 'enum', ANNUNCIATOR], 5: ['cool', 'enum', ANNUNCIATOR], 6: ['qdrv', 'enum', ANNUNCIATOR], 7: ['radr', 'enum', ANNUNCIATOR], 8: ['prox', 'enum', ANNUNCIATOR], 9: ['hit', 'enum', ANNUNCIATOR], 10: ['misl', 'enum', ANNUNCIATOR] };
const FLIGHT_STATE = { 1: ['isLanded', 'bool'], 2: ['gear', 'enum', DEPLOYMENT], 3: ['vtol', 'enum', DEPLOYMENT], 4: ['transformation', 'enum', DEPLOYMENT] };
const BOOST = { 1: ['engaged', 'bool'], 2: ['output', 'f32'], 3: ['reserves', 'f32'], 4: ['critical', 'bool'] };
const INSTRUMENTS = { 1: ['speed', 'f32'], 2: ['hydrogenFuel', 'f32'], 3: ['quantumFuel', 'optf32'], 4: ['gMeter', 'msg', GAUGE], 5: ['boost', 'msg', BOOST], 6: ['altitude', 'optf32'], 7: ['radarAltitude', 'f32'], 8: ['verticalSpeed', 'f32'], 9: ['atmosphericDensity', 'f32'], 10: ['heading', 'f32'] };
const FLIGHT_SETTINGS = {
  1: ['ifcsCoupled', 'msg', AVAIL], 2: ['ifcsEsp', 'msg', AVAIL], 3: ['ifcsGravityCompensation', 'msg', AVAIL], 4: ['ifcsGSafe', 'msg', AVAIL], 5: ['ifcsCruiseMode', 'msg', AVAIL],
  6: ['ifcsSpacebreakEnablesBoost', 'bool'], 7: ['ifcsSpeedLimiter', 'msg', AVAIL], 8: ['ifcsProximityAssist', 'msg', AVAIL], 9: ['ifcsProximityAssistLanding', 'msg', AVAIL],
  10: ['ifcsStability', 'msg', AVAIL], 11: ['ifcsCore', 'msg', AVAIL], 12: ['advancedHudEnabledScm', 'bool'], 13: ['advancedHudEnabledNav', 'bool'],
  14: ['advancedHudLabels', 'bool'], 15: ['coursePrediction', 'bool'], 16: ['ifcsWindCompensation', 'msg', AVAIL], 17: ['ifcsGSafeDisabledByBoost', 'bool'],
  18: ['ifcsCommandBehaviour', 'msg', AVAIL], 19: ['flightLightAmplification', 'bool'],
};
const FLIGHT = { 1: ['state', 'msg', FLIGHT_STATE], 2: ['settings', 'msg', FLIGHT_SETTINGS], 3: ['instruments', 'msg', INSTRUMENTS] };
const POWER = { 1: ['powerplants', 'bool'], 2: ['engines', 'bool'], 3: ['weapons', 'bool'], 4: ['coolers', 'bool'], 5: ['lifeSupport', 'bool'], 6: ['gravityGenerators', 'bool'], 7: ['sensors', 'bool'], 8: ['shieldGenerators', 'bool'], 9: ['shieldEmitters', 'bool'] };
const SHIELDS = { 1: ['level', 'f32'], 2: ['faces', 'repf32'] };
const MASTER_MODE_STATE = { 1: ['mode', 'enum', MASTER_MODE], 2: ['spooled', 'bool'] };
const LOCATION_NAME = { 1: ['id', 'string'], 2: ['displayName', 'string'] };
const QUANTUM_TRAVEL = { 1: ['state', 'enum', QT_STATE], 2: ['spoolRatio', 'f32'], 3: ['calibrationRatio', 'f32'], 4: ['destination', 'msg', LOCATION_NAME], 5: ['etaSeconds', 'optf32'], 6: ['remainingDistanceM', 'optf64'] };
const VEHICLE_STATE = { 1: ['name', 'string'], 2: ['className', 'string'], 3: ['manufacturer', 'string'], 4: ['type', 'enum', VEHICLE_TYPE], 5: ['lightsEnabled', 'bool'], 6: ['doors', 'msg', DOORS], 7: ['annunciators', 'msg', ANNUNCIATORS], 8: ['flight', 'msg', FLIGHT], 9: ['power', 'msg', POWER], 10: ['shields', 'msg', SHIELDS], 11: ['health', 'optf32'], 12: ['masterMode', 'msg', MASTER_MODE_STATE], 13: ['quantumTravel', 'msg', QUANTUM_TRAVEL] };
const VEHICLE_FRAME = { 2: ['state', 'msg', VEHICLE_STATE] };
const WEAPON_SETTINGS = { 1: ['fallbackConvergenceDistance', 'bool'], 2: ['magnifiedUi', 'bool'], 3: ['precisionLines', 'bool'], 4: ['staggeredFire', 'bool'], 5: ['useLagPips', 'bool'], 6: ['useSinglePips', 'bool'], 7: ['useFadingPips', 'bool'], 8: ['gimbalsLocked', 'bool'] };
const WEAPON_STATE = { 1: ['name', 'string'], 2: ['isPowered', 'bool'], 3: ['readyToFire', 'bool'], 4: ['containedInPreset', 'bool'] };
const COUNTERMEASURE = { 1: ['type', 'enum', CM_TYPE], 2: ['amount', 'uint32'] };
const WEAPONS_FRAME = { 1: ['settings', 'msg', WEAPON_SETTINGS], 2: ['presetIndex', 'optu32'], 3: ['presetName', 'string'], 4: ['weapons', 'repmsg', WEAPON_STATE], 5: ['countermeasures', 'repmsg', COUNTERMEASURE] };
const GAME_EVENT_MSG = { 1: ['type', 'enum', { 1: 'ACTOR_SPAWN', 2: 'ACTOR_DEAD', 3: 'ACTOR_ENTER_SEAT', 4: 'ACTOR_LEAVE_SEAT', 5: 'ACTOR_RESPAWN', 6: 'ACTOR_DOWNED' }] };
const EVENTS_FRAME = { 1: ['events', 'repmsg', GAME_EVENT_MSG] };
const VIDEO_MEMORY = { 1: ['usedMb', 'uint32'], 2: ['budgetMb', 'uint32'] };
const NETWORK_STATS = { 1: ['pingMs', 'f32'], 2: ['packetLossPercent', 'f32'], 3: ['bitsPerSecondIn', 'uint32'], 4: ['bitsPerSecondOut', 'uint32'] };
const SERVER_PERF = { 1: ['fps', 'f32'], 2: ['minFrameTimeMs', 'f32'], 3: ['maxFrameTimeMs', 'f32'], 4: ['hitchCount', 'uint32'] };
const GAME_DEBUG_INFO = { 1: ['fps', 'f32'], 2: ['frameTimeMs', 'f32'], 3: ['mainThreadMs', 'f32'], 4: ['renderThreadMs', 'f32'], 5: ['gpuMs', 'optf32'], 6: ['vram', 'msg', VIDEO_MEMORY], 7: ['network', 'msg', NETWORK_STATS], 8: ['server', 'msg', SERVER_PERF], 9: ['universeTimeUnixMs', 'int64'], 10: ['shardId', 'optstr'], 11: ['shardName', 'optstr'] };
const GAME_FRAME = { 1: ['state', 'enum', GAME_STATE], 2: ['menuOpen', 'bool'], 3: ['gameMode', 'string'], 5: ['debug', 'msg', GAME_DEBUG_INFO] };

const STREAM_RESPONSE = { 3: ['vehicle', 'msg', VEHICLE_FRAME], 4: ['weapons', 'msg', WEAPONS_FRAME], 5: ['events', 'msg', EVENTS_FRAME], 6: ['actor', 'msg', ACTOR_FRAME], 9: ['game', 'msg', GAME_FRAME] };

/**
 * Decode one TelemetryStreamResponse into a plain JSON-safe frame.
 * Only fields listed in STREAM_RESPONSE survive; top-level fields 1, 2, 7, 8
 * and any nested unmapped fields are ignored.
 */
export function decodeStreamResponse(buf) {
  if (!(buf instanceof Uint8Array)) throw new DecodeError('expected bytes');
  return decodeMessage(buf, STREAM_RESPONSE);
}

/** Human-readable enum text (prefix removed). */
export function enumLabel(v) {
  if (!v) return null;
  return String(v).replace(/_/g, ' ');
}

