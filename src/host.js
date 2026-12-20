/** DSH Host tool definitions. Pure data + callbacks, independent of Cordis. */

import {
  formatStatus, formatLive, formatAlerts, formatRecap,
} from './format.js';

export const TOOL_NAMES = ['sc_status', 'sc_live', 'sc_alerts', 'sc_record', 'sc_recap'];
const LIVE_SECTIONS = ['summary', 'pilot', 'ship', 'systems', 'weapons', 'debug', 'account'];

const TEXT_OUTPUT = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] };
const text = (s) => ({ schema: { type: 'string' }, render: () => [{ type: 'text', text: String(s) }] });

const COMPLIANCE_NOTE = '只读的 Star Citizen 本机遥测（非官方插件；基于官方 5.0 Telemetry SDK schema 的只读实现）。仅连 127.0.0.1，数据不上传；不触发任何游戏动作，尚未读取位置/任务/事件（含角色死亡）等字段。数据可能过期，问舰况时以返回的帧时间与状态为准。';

/** @param {import('./service.js').TelemetryService} service
 *  @param {{ dataDir?: string }} extra */
export function createToolDefinitions(service, { dataDir = '' } = {}) {
  return [
    {
      name: 'sc_status',
      description: '查看 Star Citizen 本地遥测的连接是否正常：状态、原因、最后帧时间与帧率、口令是否已配置（不显示值）、是否在录制、活动告警数。' + COMPLIANCE_NOTE,
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: TEXT_OUTPUT,
      execute: async () => {
        service.ensureStarted();
        return formatStatus(service.status(), { dataDir }).join(String.fromCharCode(10));
      },
    },
    {
      name: 'sc_live',
      description: '读取 Star Citizen 当前这一帧的只读遥测快照并格式化为中文：舰船、驾驶/着陆状态、燃料、护盾、警告灯、IFCS、角色生命与心率等。只在游戏运行且角色已进入世界时才有数据；返回包含连接状态与数据年龄。sections 里传 account 才会返回余额。' + COMPLIANCE_NOTE,
      parameters: {
        type: 'object',
        properties: {
          sections: {
            type: 'array',
            items: { type: 'string', enum: LIVE_SECTIONS },
            description: '可选。要返回的栏目：summary（默认摘要）、pilot（角色与座位操作模式）、ship（舰船、飞行仪表与 NAV 模式量子航行）、systems（供电/护盾/警告灯/IFCS）、weapons（武备只读状态）、debug（游戏会话与调试信息，默认关）、account（aUEC 余额，仅显式要求时）。省略则返回 summary。',
          },
        },
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      execute: async (args) => {
        service.ensureStarted();
        const sections = Array.isArray(args?.sections) && args.sections.length ? args.sections : ['summary'];
        const status = service.status();
        const snapshot = service.snapshot({ includeAccount: sections.includes('account'), includeDebug: sections.includes('debug') });
        if (!snapshot) {
          return [formatLive(null, status, sections), '提示：当前没有可用的实时快照；以上是连接状态。若提示口令被拒，请让用户在游戏设置里复制当前遥测口令并更新，不要猜测口令。'].join(String.fromCharCode(10));
        }
        return formatLive(snapshot, status, sections);
      },
    },
    {
      name: 'sc_alerts',
      description: '列出 Star Citizen 遥测的当前活动告警（氢燃料偏低、护盾偏低、受击灯、G 值偏高、低空下降且起落架未收起）和最近解除的告警。阈值由插件配置；不主动推送消息。' + COMPLIANCE_NOTE,
      parameters: {
        type: 'object',
        properties: {
          includeRecent: { type: 'boolean', description: '是否包含最近解除的告警，默认 true。' },
        },
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      execute: async (args) => {
        service.ensureStarted();
        const a = service.alerts();
        const lines = formatAlerts(a);
        if (args?.includeRecent === false) lines.splice(1 + a.active.length);
        const st = service.status();
        if (st.state === 'unauthorized' || st.state === 'incompatible' || st.state === 'stale' || st.state === 'waiting' || st.state === 'connecting') {
          lines.push('注意：遥测当前状态为 ' + st.state + '，以上告警可能不完整。');
        }
        return lines.join(String.fromCharCode(10));
      },
    },
    {
      name: 'sc_record',
      description: '管理 Star Citizen 遥测的本地录制（只写本机 gzip JSONL 文件，不含口令、余额或原始数据包）。action=start 开始录制；stop 结束并保存；list 列出本地录制文件。重要：只有用户明确要求录制或停止时才调用 start/stop，不要自行开始录制。' + COMPLIANCE_NOTE,
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start', 'stop', 'list'], description: 'start 开始录制；stop 停止并保存；list 查看已有录制。' },
          label: { type: 'string', description: '可选，开始录制时写入文件名的简短标签（字母、数字、连字符、下划线或中文，最多 32 字）。' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      execute: async (args) => {
        const action = args?.action;
        const NL = String.fromCharCode(10);
        if (action === 'start') {
          const r = await service.startRecording({ label: args?.label ?? '' });
          if (!r.ok) return '无法开始录制：' + r.message + (r.file ? NL + '当前正在录制：' + r.file : '');
          return '已开始本地录制。' + NL + '文件：' + r.file + NL + '开始时间：' + r.startedAt + NL + '只记录脱敏后的归一化快照（1 次/秒），不含口令、余额或原始数据包。之后用 sc_record action=stop 结束，再用 sc_recap 复盘。';
        }
        if (action === 'stop') {
          const r = await service.stopRecording();
          if (!r.ok) return '当前没有正在进行的录制。';
          return '已停止录制并保存：' + NL + '文件：' + r.file + NL + '采样条数：' + r.samples + NL + '可用 sc_recap 查看复盘。';
        }
        const rows = await service.listRecordings();
        if (!rows.length) return '还没有本地录制。用 sc_record action=start 开始一份（需用户明确要求）。';
        return ['本地录制（' + dataDir + '）：', ...rows.slice(0, 30).map((r) => '- ' + r.id + '  ' + r.bytes + ' 字节  ' + r.modifiedAt + (r.active ? '  [录制中]' : ''))].join(NL);
      },
    },
    {
      name: 'sc_recap',
      description: '读取一份本地录制并给出飞行复盘统计（时长、采样、速度/G/高度范围、最低护盾与燃料、警告灯与告警时间线）。只读本地文件，不上传。不提供击杀或死亡统计。' + COMPLIANCE_NOTE,
      parameters: {
        type: 'object',
        properties: {
          recording: { type: 'string', description: '可选，sc_record action=list 返回的录制 id；省略则取最新一份。' },
        },
        additionalProperties: false,
      },
      output: TEXT_OUTPUT,
      execute: async (args) => {
        const r = await service.recap(args?.recording);
        if (!r?.ok) return '无法生成复盘：' + (r?.message ?? 'unknown error');
        return formatRecap(r.recap);
      },
    },
  ];
}
