/** Text rendering for the Host tools. UI text uses the same facts; units are converted for readability only. */

const DASH = '—';
const n = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 10 ** d) / 10 ** d) : DASH);
const pct = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? n(v, d) + '%' : DASH);
const msTokmh = (v) => (typeof v === 'number' && Number.isFinite(v) ? n(v * 3.6, 1) + ' km/h' : DASH);
const mps = (v) => (typeof v === 'number' && Number.isFinite(v) ? n(v, 1) + ' m/s' : DASH);
const UN = '（未验证）';
const unverifiedMark = (snapshot, key) => (Array.isArray(snapshot?.unverified) && snapshot.unverified.includes(key) ? UN : '');
const ENUM_ZH = {
  NAVIGATION: 'NAV', SCM: 'SCM', STEALTH: '隐身', RETRACTED: '收起', DEPLOYING: '展开中', DEPLOYED: '已展开', RETRACTING: '收起中',
  ON_FOOT: '步行', EVA: 'EVA', SEATED: '就座', PILOT: '驾驶员', GUNNER: '炮手', CREW: '船员', SPACESHIP: '飞船', GROUND: '地面载具',
  GRAVLEV: '悬浮载具', BOAT: '船只', NOMINAL: '正常', OFF: '关闭', MINOR_FLASHING: '轻闪', MINOR_ON: '轻亮', MAJOR_FLASHING: '重闪', MAJOR_ON: '重亮',
  OPENED: '开', CLOSED: '关', UNLOCKED: '未锁', LOCKED: '锁', DECOY: '诱饵', NOISE: '噪声',
  INACTIVE: '未激活', FLIGHT: '飞行', COMBAT: '战斗', TURRET: '炮塔', MISSILE: '导弹', SCANNING: '扫描', MINING: '采矿', QUANTUM_NAVIGATION: '量子导航', REFUEL: '加油', SALVAGE: '打捞',
  IDLE: '待机', ALIGNING: '充能校准中', TRAVELING: '量子航行中', COOLDOWN: '冷却中',
  FRONT_END: '主菜单', LOADING: '加载中', IN_GAME: '游戏中',
};
export const label = (v) => (v == null || v === 'UNSPECIFIED' ? DASH : (ENUM_ZH[v] ?? String(v).replace(/^UNKNOWN_/, '未知 ')));
const onOff = (b) => (b === true ? '开' : b === false ? '关' : DASH);
const avail = (a) => (a ? (a.active ? '启用中' : a.enabled ? '已启用但未生效' : '关闭') : DASH);

const STATE_ZH = { live: '实时', connecting: '连接中', idle: '尚未开始', waiting: '等待游戏', stale: '数据已过期', unauthorized: '口令被拒', incompatible: '接口不兼容' };
const REASON_ZH = {
  missing: () => '还没有配置遥测口令，游戏要求口令才能读取遥测。请在 Star Citizen 里打开 Options → Comms, FOIP, VR & Head Tracking → Game Telemetry，复制口令，在 SC 遥测面板里保存。',
  rejected: () => '游戏拒绝了遥测口令。请在 Star Citizen 里打开 Options → Comms, FOIP, VR & Head Tracking → Game Telemetry，复制当前口令（可能已重新生成），在 SC 遥测面板里重新保存。',
  unimplemented: () => '当前游戏版本没有在本机回环地址提供遥测流（UNIMPLEMENTED），插件已停止尝试。',
  'decode-failed': () => '游戏发来的帧无法按已知字段表解码（游戏可能已更新），已停止读取；此前显示的数据不再更新。',
  unavailable: () => '还没有收到遥测数据。请确认游戏正在运行、已开启 Game Telemetry 并已生成口令。遥测服务也可能仍在启动。',
  'stream-ended': () => '遥测流已结束，正在重试。',
  'open-failed': () => '无法打开本地遥测流，正在重试。',
  'no-frames': (st) => '超过 ' + (Number.isFinite(st?.staleAfterMs) ? Math.round(st.staleAfterMs / 1000) : 3) + ' 秒没有收到遥测帧，数据已过期。',
};

/** Chinese explanation for status.reasonCode plus the scrubbed technical detail; falls back to the English reason. */
export function reasonText(status) {
  const make = REASON_ZH[status?.reasonCode];
  if (!make) return status?.reason ?? '';
  return make(status) + (status.reasonDetail ? '（技术细节：' + status.reasonDetail + '）' : '');
}
export const stateLabel = (state) => STATE_ZH[state] ?? String(state ?? DASH);
/** Like stateLabel, but an `unauthorized` state caused by no passphrase at all reads 未配置口令. */
export const statusLabel = (status) => (status?.state === 'unauthorized' && status?.reasonCode === 'missing' ? '未配置口令' : stateLabel(status?.state));

export function headerLines(status, now = Date.now()) {
  const lines = [];
  if (status.state === 'live' && !status.stale) {
    const age = status.lastFrameAgeMs == null ? 0 : Math.round(status.lastFrameAgeMs);
    lines.push('遥测：实时（最后帧 ' + age + ' ms 前，约 ' + status.fps + ' 帧/秒）');
  } else if (status.state === 'waiting' || status.state === 'connecting' || status.state === 'idle') {
    lines.push('遥测：' + (status.state === 'connecting' ? '连接中' : '等待游戏遥测') + '。' + (reasonText(status) || '请确认游戏正在运行并已开启 Game Telemetry，无需先进入游戏世界。'));
  } else if (status.state === 'unauthorized') {
    lines.push('遥测：' + statusLabel(status) + '。' + reasonText(status));
  } else if (status.state === 'incompatible') {
    lines.push('遥测：接口不兼容。' + reasonText(status));
  } else {
    lines.push('遥测：数据已过期。' + reasonText(status));
  }
  return lines;
}

export function formatPilot(snapshot) {
  const p = snapshot?.pilot; if (!p) return ['角色：当前没有角色数据（可能不在游戏里或已断开）。'];
  const out = ['角色：'];
  const h = p.health;
  if (h) out.push('- 生命 ' + n(h.current) + '/' + n(h.max) + (h.max ? '（' + pct((h.current / h.max) * 100) + '）' : ''));
  if (p.oxygen) out.push('- 氧气 ' + pct(p.oxygen.current * 100) + UN);
  if (p.hunger) out.push('- 饥饿 ' + pct(p.hunger.current) + '（越高越饱）');
  if (p.thirst) out.push('- 口渴 ' + pct(p.thirst.current) + '（越高越不渴）');
  if (p.heartRateBpm != null) out.push('- 心率 ' + n(p.heartRateBpm, 0) + ' bpm');
  if (p.gravityG != null) out.push('- 重力 ' + n(p.gravityG, 2) + ' g');
  if (p.pressureAtm != null) out.push('- 气压 ' + n(p.pressureAtm, 2) + ' atm');
  if (p.bodyTemperatureC != null) out.push('- 体温 ' + n(p.bodyTemperatureC, 1) + ' °C' + UN);
  if (p.locomotion || p.crewRole || p.operatorMode || p.seatName) {
    const parts = [];
    if (p.locomotion) parts.push(label(p.locomotion));
    if (p.crewRole && p.crewRole !== 'UNSPECIFIED') parts.push(label(p.crewRole));
    if (p.operatorMode && p.operatorMode !== 'UNSPECIFIED') parts.push('操作模式 ' + label(p.operatorMode));
    if (p.seatName) parts.push('座位 ' + p.seatName);
    out.push('- 状态 ' + parts.join(' / '));
  }
  const e = p.environment;
  if (e && (e.externalTemperatureC != null || e.breathableAtmosphere != null || e.ambientRadiationRate != null)) {
    if (e.externalTemperatureC != null || e.breathableAtmosphere != null) {
      out.push('- 舱外温度 ' + n(e.externalTemperatureC, 1) + ' °C，大气可呼吸 ' + (e.breathableAtmosphere === true ? '是' : e.breathableAtmosphere === false ? '否' : DASH) + (e.ambientRadiationRate != null ? '，辐射 ' + n(e.ambientRadiationRate, 2) + UN : ''));
    } else {
      out.push('- 辐射 ' + n(e.ambientRadiationRate, 2) + UN);
    }
  }
  return out;
}

export function formatShip(snapshot) {
  const s = snapshot?.ship;
  if (!s && ['FRONT_END', 'LOADING'].includes(snapshot?.game?.state)) {
    return ['游戏状态：' + label(snapshot.game.state) + '。已收到会话帧，当前没有舰船数据。'];
  }
  if (!s) return ['舰船：当前没有舰船数据（可能不在座位、在地面载具里，或数据尚在加载）。'];
  const out = [];
  out.push('舰船：' + (s.name ? s.name.replace(/\n/g, ' / ') : DASH) + '（' + [s.manufacturer, s.className ?? DASH].filter(Boolean).join(' · ') + '）');
  const fl = s.flight;
  if (s.masterMode) out.push('- 主模式 ' + label(s.masterMode.mode) + (s.masterMode.spooled ? '（已蓄力）' : ''));
  if (s.masterMode?.mode === 'NAVIGATION' && s.quantumTravel) {
    const qt = s.quantumTravel;
    const parts = ['量子航行 ' + label(qt.state)];
    if (qt.spoolRatio != null) parts.push('充能 ' + pct(qt.spoolRatio * 100));
    if (qt.calibrationRatio != null) parts.push('校准 ' + pct(qt.calibrationRatio * 100));
    if (qt.destination && (qt.state === 'ALIGNING' || qt.state === 'TRAVELING')) {
      parts.push('目标 ' + (qt.destination.displayName || qt.destination.id) + (qt.destination.id && qt.destination.displayName ? '（' + qt.destination.id + '）' : ''));
    }
    if (qt.state === 'TRAVELING') {
      if (qt.etaSeconds != null) parts.push('预计到达 ' + n(qt.etaSeconds, 1) + ' s');
      if (qt.remainingDistanceM != null) parts.push('剩余距离 ' + n(qt.remainingDistanceM / 1000, 1) + ' km');
    }
    out.push('- ' + parts.join('；'));
  }
  if (s.landed != null || s.gear != null || s.vtol != null || s.transformation) out.push('- 已着陆 ' + (s.landed ? '是' : s.landed === false ? '否' : DASH) + '；起落架 ' + label(s.gear) + '；VTOL ' + label(s.vtol) + (s.transformation ? '；变形 ' + label(s.transformation) : ''));
  if (fl) {
    out.push('- 速度 ' + msTokmh(fl.speedMps) + (fl.speedMps != null ? '（' + n(fl.speedMps, 2) + ' m/s）' : '') + '；垂直速度 ' + mps(fl.verticalSpeedMps));
    out.push('- 高度 ' + (fl.altitudeM == null ? DASH : n(fl.altitudeM) + ' m') + '；雷达高度 ' + (fl.radarAltitudeM == null ? DASH : n(fl.radarAltitudeM) + ' m') + '；航向 ' + (fl.headingDeg == null ? DASH : n(fl.headingDeg) + '°') + '；大气密度 ' + (fl.atmosphericDensity == null ? DASH : n(fl.atmosphericDensity, 5) + UN));
    out.push('- 氢燃料 ' + pct(fl.hydrogenPct) + '；量子燃料 ' + pct(fl.quantumPct) + UN);
    out.push('- G 当期 ' + n(fl.gCurrent, 2) + ' / 峰值 ' + n(fl.gMax, 2) + (fl.boost ? '；加力 ' + (fl.boost.engaged ? '启用中' : '未启用') + '，余量 ' + pct(fl.boost.reserves != null ? fl.boost.reserves * 100 : null) + '，输出 ' + pct(fl.boost.output != null ? fl.boost.output * 100 : null) + (fl.boost.critical ? '，余量告急' : '') : ''));
  }
  return out;
}

const POWER_ZH = { powerplants: '发电', engines: '引擎', weapons: '武器', coolers: '冷却', lifeSupport: '维生', gravityGenerators: '重力', sensors: '传感器', shieldGenerators: '护盾发生器', shieldEmitters: '护盾发射器' };
const IFCS_ZH = { coupled: '耦合', esp: 'ESP', gravityCompensation: '重力补偿', gSafe: 'G-safe', cruiseMode: '巡航', speedLimiter: '限速', proximityAssist: '近距辅助', proximityAssistLanding: '落地近距辅助', stability: '稳定', core: '核心', windCompensation: '风补偿', commandBehaviour: '指令响应' };
const ANN_ZH = { pwr: 'PWR', wpn: 'WPN', thr: 'THR', shld: 'SHLD', cool: 'COOL', qdrv: 'QDRV', radr: 'RADR', prox: 'PROX', hit: 'HIT', misl: 'MISL' };

export function formatSystems(snapshot) {
  const s = snapshot?.ship; if (!s) return ['系统：当前没有舰船数据。'];
  const out = ['系统与状态：'];
  if (s.shields || s.hull != null) out.push('- 护盾 ' + pct(s.shields?.level != null ? s.shields.level * 100 : null) + (s.shields?.faces?.length ? '；各面 ' + s.shields.faces.map((x) => pct(x != null ? x * 100 : null)).join(' / ') : '') + '；船体 ' + pct(s.hull != null ? s.hull * 100 : null));
  if (s.power) out.push('- 供电：' + Object.entries(POWER_ZH).map(([k, v]) => v + ' ' + onOff(s.power[k])).join('，'));
  if (s.annunciators) {
    const lit = Object.entries(s.annunciators).filter(([, v]) => typeof v === 'string' && !['NOMINAL', 'OFF', 'UNSPECIFIED'].includes(v));
    out.push('- 警告灯：' + (lit.length ? lit.map(([k, v]) => ANN_ZH[k] + '=' + label(v) + (['pwr', 'cool', 'misl'].includes(k) ? UN : '')).join('，') : '没有非正常/告警状态'));
  }
  if (s.ifcs) out.push('- IFCS：' + Object.entries(IFCS_ZH).map(([k, v]) => v + ' ' + avail(s.ifcs[k])).join('，'));
  if (s.lightsEnabled != null || s.doors) out.push('- 灯光 ' + onOff(s.lightsEnabled) + UN + '；舱门 ' + (s.doors ? label(s.doors.openState) + '/' + label(s.doors.lockState) : DASH));
  return out;
}

export function formatWeapons(snapshot) {
  const w = snapshot?.weapons; if (!w) return ['武备（只读）：当前没有武器数据。'];
  const out = ['武备（只读，仅显示状态）：'];
  out.push('- 当前预设 ' + (w.presetName || (w.presetIndex != null ? '#' + w.presetIndex : DASH)));
  if (w.weapons?.length) for (const x of w.weapons) out.push('  · ' + (x.name ?? '未命名') + '：' + (x.isPowered ? '通电' : '未通电') + '，' + (x.readyToFire ? '可发射' : '不可发射'));
  else out.push('- 游戏当前未上报各武器条目。');
  out.push('- 干扰弹：诱饵 ' + (w.countermeasures?.decoy ?? DASH) + '，噪声 ' + (w.countermeasures?.noise ?? DASH) + '（只读计数）');
  return out;
}

export function formatAccount(snapshot) {
  const a = snapshot?.account?.auec;
  return ['账户（按需查询）：aUEC 余额 ' + (Number.isFinite(a) ? a.toLocaleString('en-US') : '本次帧中没有余额数据') + '。余额不会出现在默认摘要、面板或录制中。'];
}

export function formatGameDebug(snapshot) {
  const g = snapshot?.game;
  if (!g) return ['会话与调试：当前没有会话数据。'];
  const out = ['会话与调试（按需查询）：'];
  out.push('- 状态 ' + label(g.state) + '；暂停菜单 ' + (g.menuOpen === true ? '打开' : g.menuOpen === false ? '关闭' : DASH) + '；模式 ' + (g.gameMode ?? DASH));
  const d = g.debug;
  if (!d) {
    out.push('- 调试信息：未开启或游戏未上报（需在游戏内打开 “Game Telemetry Debug Info”，默认关闭）。');
    return out;
  }
  out.push('- 客户端：' + n(d.fps, 1) + ' fps，帧时间 ' + n(d.frameTimeMs, 2) + ' ms，主线程 ' + n(d.mainThreadMs, 2) + ' ms，渲染线程 ' + n(d.renderThreadMs, 2) + ' ms' + (d.gpuMs != null ? '，GPU ' + n(d.gpuMs, 2) + ' ms' : ''));
  if (d.vram) out.push('- 显存：' + n(d.vram.usedMb, 0) + ' / ' + n(d.vram.budgetMb, 0) + ' MiB');
  if (d.server) out.push('- 服务器：' + n(d.server.fps, 1) + ' fps，最短/最长帧 ' + n(d.server.minFrameTimeMs, 1) + '/' + n(d.server.maxFrameTimeMs, 1) + ' ms，卡顿 ' + n(d.server.hitchCount, 0));
  if (d.network) out.push('- 网络：ping ' + n(d.network.pingMs, 1) + ' ms，丢包 ' + pct(d.network.packetLossPercent, 2) + '，下行/上行 ' + (d.network.bitsPerSecondIn != null ? n(d.network.bitsPerSecondIn / 1000, 1) : DASH) + '/' + (d.network.bitsPerSecondOut != null ? n(d.network.bitsPerSecondOut / 1000, 1) : DASH) + ' kbps');
  if (d.universeTimeIso) out.push('- 宇宙时间：' + d.universeTimeIso);
  if (d.shardName || d.shardId) out.push('- 分片：' + (d.shardName || DASH) + (d.shardId ? '（' + d.shardId + '）' : ''));
  return out;
}

export function formatAlerts(alerts) {
  const out = [];
  const active = alerts?.active ?? [];
  if (!active.length) out.push('当前没有活动告警。');
  else {
    out.push('活动告警：');
    for (const a of active) out.push('- [' + (a.severity === 'crit' ? '严重' : '提醒') + '] ' + alertText(a));
  }
  const recent = alerts?.recent ?? [];
  if (recent.length) {
    out.push('最近已解除（最多列 10 条）：');
    for (const a of recent.slice(0, 10)) out.push('- ' + new Date(a.until).toISOString() + ' ' + alertText(a));
  }
  return out;
}

const ALERT_ZH = { fuelLow: '氢燃料偏低', shieldLow: '护盾偏低', highG: 'G 值偏高', shieldHit: '受击警告灯非正常状态', lowAltitudeNoGear: '低空下降且起落架未放下' };
export function alertText(a) {
  const v = a.value;
  const base = ALERT_ZH[a.id] ?? a.id;
  if (a.id === 'fuelLow') return base + '（' + pct(v) + '）';
  if (a.id === 'shieldLow') return base + '（' + pct(v) + '）';
  if (a.id === 'highG') return base + '（' + n(v, 2) + ' g）';
  if (a.id === 'shieldHit') return base + '（' + label(v) + '）';
  if (a.id === 'lowAltitudeNoGear') return base + '（雷达高度 ' + (v?.radarAltitudeM ?? DASH) + ' m，垂直速度 ' + (v?.verticalSpeedMps ?? DASH) + ' m/s）';
  return base;
}

export function formatRecap(rec) {
  const r = rec?.recap ?? rec;
  if (!r) return '无法生成复盘。';
  const out = [];
  out.push('飞行复盘（本地录制，' + (r.id ?? '最近一份') + '）：');
  out.push('- 时间：' + (r.start ?? DASH) + ' → ' + (r.end ?? DASH) + '；时长 ' + (r.durationS == null ? DASH : r.durationS + ' 秒') + '；采样 ' + r.samples + ' 条；断流间隙 ' + r.gaps + ' 次');
  if (r.ships?.length) out.push('- 舰船：' + r.ships.join('、'));
  if (r.speedMps) out.push('- 速度：峰值 ' + msTokmh(r.speedMps.max) + '，平均 ' + msTokmh(r.avgSpeedMps));
  if (r.gCurrent) out.push('- G 值：当期范围 ' + n(r.gCurrent.min, 2) + '–' + n(r.gCurrent.max, 2) + ' g；游戏自报峰值上限 ' + (r.gMaxReported ? n(r.gMaxReported.max, 2) : DASH) + ' g');
  if (r.altitudeM) out.push('- 高度范围：' + n(r.altitudeM.min) + '–' + n(r.altitudeM.max) + ' m');
  if (r.minShieldPct != null) out.push('- 最低护盾 ' + pct(r.minShieldPct) + '；最低船体 ' + (r.minHullPct == null ? DASH : pct(r.minHullPct)));
  if (r.hydrogenPct) out.push('- 氢燃料范围 ' + pct(r.hydrogenPct.min) + '–' + pct(r.hydrogenPct.max) + (r.usedHydrogenPp == null ? '' : '；期间累计消耗约 ' + n(r.usedHydrogenPp, 1) + ' 个百分点'));
  if (r.quantumPct) out.push('- 量子燃料范围（未验证字段）' + pct(r.quantumPct.min) + '–' + pct(r.quantumPct.max));
  const w = Object.entries(r.warningSampleCounts ?? {});
  if (w.length) out.push('- 出现过的非正常警告灯（按采样数）' + w.map(([k, v]) => ANN_ZH[k] + '×' + v).join('，'));
  if (r.pilot?.heartRateBpm) out.push('- 心率范围 ' + n(r.pilot.heartRateBpm.min, 0) + '–' + n(r.pilot.heartRateBpm.max, 0) + ' bpm' + (r.pilot.healthMin != null ? '；最低生命 ' + n(r.pilot.healthMin) : ''));
  if (r.alerts?.length) {
    const recent = r.alerts.slice(-8);
    const limit = recent.length < r.alerts.length ? '（仅列最近 ' + recent.length + ' 条）' : '';
    out.push('- 告警记录 ' + r.alerts.length + ' 条' + limit + '：' + recent.map((a) => (a.kind === 'cleared' ? '解除 ' : '触发 ') + (ALERT_ZH[a.id] ?? a.id)).join('；'));
  }
  if (r.skippedLines > 0) out.push('- 注意：录制文件不完整，跳过了 ' + r.skippedLines + ' 行无法解析的内容。');
  else if (r.truncated) out.push('- 注意：录制文件不完整（数据流被截断或达到读取上限）。');
  out.push('- 不统计位置、目标、击杀、死亡或命中：本插件不读取位置；角色事件只用于清除座位与舰船状态，不记录。');
  return out.join('\n');
}

/** Chinese name of a passphrase source id (same grouping as the panel's passphraseSourceKey). */
export function sourceLabel(src) {
  const s = String(src ?? 'none');
  if (s === 'env' || s === 'credentials:env' || s === 'credentials:project-env' || s === 'credentials:user-env') return '环境变量';
  if (s === 'memory') return '仅本次运行（内存）';
  if (s === 'credentials' || s.startsWith('credentials:')) return 'DSH 凭据';
  return '未配置';
}

/** Lines for a recording that ended early on a write or compression error (sc_record stop). */
export function recordingFailedText(f) {
  return [
    '录制已因' + (f?.stage === 'compression' ? '压缩' : '写入') + '失败提前结束' + (f?.errorCode ? '（' + f.errorCode + '）' : '') + '，没有正常保存。',
    '文件：' + (f?.file ?? DASH),
    '失败前已采样 ' + (Number.isFinite(f?.samples) ? f.samples : 0) + ' 条，文件可能不完整或为空。请检查磁盘空间和录制目录的写入权限。',
  ];
}

export function formatStatus(st, extra = {}) {
  const out = [];
  out.push('Star Citizen 本地遥测状态（只读，' + st.target + '）：');
  const why = reasonText(st);
  out.push('- 连接状态：' + statusLabel(st) + '（' + st.state + '）' + (why ? ' — ' + why : ''));
  out.push('- 最近帧：' + (st.lastFrameAt ? st.lastFrameAt + '（' + st.lastFrameAgeMs + ' ms 前）' : '尚未收到') + '；累计 ' + st.frames + ' 帧，约 ' + st.fps + ' 帧/秒；解码错误 ' + st.decodeErrors);
  out.push('- 口令：' + (st.hasPassphrase ? '已配置（来源：' + sourceLabel(st.passphraseSource) + '（' + st.passphraseSource + '）；不在输出中显示）' :'未配置。可在侧边栏 SC 遥测面板中填写并保存到 DSH 凭据（立即生效），或设置环境变量 SC_TELEMETRY_PASSPHRASE 后重启 DSH'));
  const failed = st.recording?.failed;
  out.push('- 录制：' + (st.recording?.active
    ? '进行中，已写 ' + st.recording.samples + ' 条采样'
    : failed
      ? '上一次录制因' + (failed.stage === 'compression' ? '压缩' : '写入') + '失败提前结束' + (failed.errorCode ? '（' + failed.errorCode + '）' : '') + '，文件可能不完整：' + failed.file
      : '未开启（只有显式调用 sc_record start 才会写本地文件）'));
  out.push('- 活动告警：' + st.activeAlerts + ' 条');
  out.push('- 写入目录：' + (extra.dataDir ?? '（不可用）'));
  return out;
}

export function formatLive(snapshot, status, sections, now = Date.now()) {
  const lines = headerLines(status, now);
  if (!snapshot) { lines.push('当前没有可用的实时快照。'); return lines.join('\n'); }
  lines.push('数据时间：' + snapshot.asOf + (snapshot.stale ? '（已过期）' : ''));
  const secs = sections && sections.length ? sections : ['summary'];
  for (const sec of secs) {
    if (sec === 'pilot') lines.push(...formatPilot(snapshot));
    else if (sec === 'ship') lines.push(...formatShip(snapshot));
    else if (sec === 'systems') lines.push(...formatSystems(snapshot));
    else if (sec === 'weapons') lines.push(...formatWeapons(snapshot));
    else if (sec === 'account') lines.push(...formatAccount(snapshot));
    else if (sec === 'debug') lines.push(...formatGameDebug(snapshot));
    else if (sec === 'summary') {
      lines.push(...formatShip(snapshot));
      const h = snapshot.pilot?.health;
      if (h) lines.push('- 角色生命 ' + n(h.current) + '/' + n(h.max));
      const st = snapshot.ship;
      if (st && (st.shields || st.hull != null || st.flight?.hydrogenPct != null || st.landed === true)) lines.push('- 护盾 ' + pct(st.shields?.level != null ? st.shields.level * 100 : null) + '；船体 ' + pct(st.hull != null ? st.hull * 100 : null) + '；氢燃料 ' + pct(st.flight?.hydrogenPct) + (st.landed === true ? '；着陆中' : ''));
      const lit = st?.annunciators ? Object.entries(st.annunciators).filter(([, v]) => typeof v === 'string' && !['NOMINAL', 'OFF', 'UNSPECIFIED'].includes(v)) : [];
      if (st?.annunciators) lines.push('- 非正常警告灯：' + (lit.length ? lit.map(([k, v]) => ANN_ZH[k] + '=' + label(v)).join('，') : '无'));
      lines.push('（需要更多字段可用 sections：pilot / ship / systems / weapons / debug / account）');
    }
  }
  return lines.join('\n');
}
