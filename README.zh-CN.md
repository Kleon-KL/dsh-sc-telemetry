# dsh-sc-telemetry

[English](README.md) | **简体中文**

Star Citizen 本机遥测的 **DeepSeek Harness (DSH) 只读插件**：中文实时查询工具、只读侧边栏面板、告警、可选的本地录制与飞行复盘。**只连接 `127.0.0.1:2942`，数据全部留在本机，不提供任何游戏输入、宏或自动操作，也不提供上传、组队或军团遥测汇总与转播。**

非官方项目，与 Cloud Imperium Games、Roberts Space Industries 无关联。Star Citizen 5.0 起 CIG 已正式发布 Telemetry API、SDK 与官方 StarDeck，见[官方公告](https://robertsspaceindustries.com/en/comm-link/transmission/21500-Introducing-Telemetry-StarDeck)与 [developers.robertsspaceindustries.com](https://developers.robertsspaceindustries.com/)；本插件按 Star Citizen 5.0 官方 Telemetry SDK schema 实现只读子集（不分发 `.proto` 或生成桩），遇到版本变化仍可能失效。

> **使用前必读：** 请先阅读 [免责声明、风险提示与责任边界](docs/DISCLAIMER.md)。它不替代你对当前服务条款、Rules of Conduct、组织政策和适用法律的审查。

## 能做什么

| 能力 | 入口 |
|---|---|
| 连接诊断 | 工具 `sc_status`：连接状态与原因（区分「未配置口令」和「口令被拒」）、帧率、口令是否配置（不显示值）、是否录制或录制失败、活动告警数 |
| 口令配置 | 面板「设置 / 调试」页「游戏遥测口令」表单（`unauthorized` 横幅提供一键跳转）：粘贴当前口令 → 保存到 DSH 凭据（默认）或仅本次运行内存（无可用凭据服务时仍可提交内存口令）；口令接受中间带空格的可打印 ASCII（与游戏规则一致）。更换新口令即使在 `live` 状态下也会立即重连。也可清除已存口令。不显示、不记录口令值 |
| 实时读数 | 工具 `sc_live`：默认中文摘要；可选 `sections`：`pilot` / `ship` / `systems` / `weapons` / `account` / `debug`；`ship` 含仅 NAV 模式显示的量子航行状态，`pilot` 含座位操作模式 `operator_mode`；带数据年龄与过期标记 |
| 告警 | 工具 `sc_alerts` + 面板告警条：氢燃料、护盾、受击灯、G 值、低空下降未放起落架；0.5 秒去抖、解除带回差、断流/舰船数据过期/换座/同型号换船重置 |
| 本地录制（显式开启） | 工具 `sc_record`：`start` / `stop` / `list`（标签支持安全 ASCII 与中文字符），写 gzip JSONL 到 `<DSH_HOME>/sc-telemetry/recordings/`，每 5 秒落盘，写入失败会报告 |
| 飞行复盘 | 工具 `sc_recap`：时长、采样、速度/G/高度范围、最低护盾/船体/燃料、氢燃料消耗、警告灯与告警时间线；支持中文标签按 ID 复盘、单趟流式解压与准确截断提示，拒绝复盘正在录制中的文件；不统计位置、目标或击杀 |
| 实时面板 | DSH 左侧边栏「SC 遥测」：MFD 驾驶舱风格 6 页（`飞行` / `系统` / `武备` / `角色` / `趋势` / `设置 / 调试`），底部 `< / >` 箭头切页；按面板宽度（`@container`）在分栏看板 / 双列 / 磁贴之间切换。包含航向刻度带、高度标尺、270° 过载弧表与迷你曲线、氢/量子 LED 矩阵与分段条、护盾/船体/加力分段 LED、9 项供电圆点阵、4 个生命环、按真实心率节律绘制的示意波形（注明非心电数据）、环境 2×2；保留仅 NAV 模式显示的量子航行、武器与诱饵/噪声、制造商/变形/舱门、座位 `operator_mode`、口令表单，以及默认折叠且关闭的 `GameFrame` / `GameDebugInfo` 调试区（手动开启后才以 `?debug=1` 拉取） |

## 明确不做

- **不做任何游戏控制**：没有任何战斗或非战斗动作（不调用 `TriggerGameAction` / `ListTriggerableActions`，无键鼠模拟、无宏、无自动飞行/瞄准/开火/诱饵/起落架控制），不读游戏内存、不注入、不绕过反作弊。
- **零上传**：没有云端同步、上传、转播、队友/军团遥测汇总或远程访问；唯一网络对端是回环地址 `127.0.0.1`。面板接口挂在 DSH 既有本机 Web 服务上，不开新端口、不加 CORS；数据接口（`/snapshot`、`/history`）只读 GET/HEAD，唯一写入是同源面板提交的口令表单（`POST /api/sc-telemetry/credential`），只把用户输入的口令存入 DSH 凭据服务或进程内存，不写游戏、不开始录制、不写插件配置/日志/响应。
- **不擅自录制**：只有用户明确要求后才调用 `sc_record start`。录制不含口令、余额、`game.debug`/分片信息、原始 protobuf 或未知字段；默认 `/snapshot` 响应也不含 `game.debug` 与分片信息，仅在面板手动开启调试视图时按 `?debug=1` 请求。
- **与官方接口的关系**：官方 Telemetry API 有读取（实时游戏状态）与写（`TriggerGameAction`：发出与玩家按键等价的游戏内动作，官方称排除战斗动作）两部分；官方与 Elgato/Corsair 合作的 StarDeck 就是用写接口做玩家发起的 Stream Deck 输入。本插件**只实现读取的一半**，对齐 Star Citizen 5.0 官方 Telemetry SDK schema（不分发 `.proto` 或生成桩），不调用 `TriggerGameAction`/`ListTriggerableActions`；官方写通道不等于允许自动化（RSI Terms of Service 禁止 auto/macro/cheat utility）。位置与任务在官方接口中存在但本插件尚未读取；角色事件只解码事件类型，仅用于在离座/死亡时清除座位与舰船状态；自由三维坐标、目标与命中/击杀统计不在官方接口提供范围内。

详见 [docs/COMPLIANCE.md](docs/COMPLIANCE.md) 与 [docs/LIMITATIONS.md](docs/LIMITATIONS.md)。

## 安装与配置

插件**没有第三方运行时依赖**：gRPC 客户端基于 Node.js 内置的 `node:http2`（`src/grpc-client.js`）。克隆仓库（或下载 Release 附件 `.tgz`）后把目录添加到 DSH 即可，不需要 `npm install`，也不需要批准构建脚本。

支持的 DSH 版本：`0.3.0-rc.4` 起的 0.3.x 和 `0.4.0-rc.1` 起的 0.4.x。已在网页端配合模拟游戏测试；DSH 桌面版窗口和真实游戏尚未验证。v0.2.1 及更早版本仍依赖 `@grpc/grpc-js`，这些版本请用对应 [GitHub Release](https://github.com/Kleon-KL/dsh-sc-telemetry/releases) 附带的预构建 `.tgz`。

详见 [docs/INSTALL.md](docs/INSTALL.md)：获取插件目录、添加到 DSH、口令配置（面板表单、DSH 凭据或环境变量 `SC_TELEMETRY_PASSPHRASE`）、配置项、启用后检查与卸载。

版本更新记录见 [docs/CHANGELOG.md](docs/CHANGELOG.md)。

## 构建与目录结构

```powershell
cd <插件目录>
node --check index.js; node --check client.js; node --check src/grpc-client.js
node scripts/build-client.mjs      # 修改 src/client-main.js / src/client-helpers.js / src/client.css / locale/*.json 后重建 client.js
```

- `index.js`：Host 入口（注册 5 个工具；通过 `ctx.inject(['webServer'])` 注册 API `/api/sc-telemetry/snapshot`、`/history` 与 `POST /credential`；通过 `ctx.inject(['credentials'])` 接入口令并订阅凭据更新）
- `src/passphrase.js`：口令校验、环境变量后备、DSH 凭据保存/清除与无值状态
- `src/codec.js`：对齐 Star Citizen 5.0 官方 Telemetry SDK schema 的 protobuf wire 解码（只读子集，不分发 `.proto` 或生成桩，丢弃未映射字段）
- `src/normalize.js`：归一化快照、脱敏视图 `publicSnapshot`（剥离 `account` 与 `game.debug`）及用于换船检测的内存座位实例标识
- `src/grpc-client.js`：基于 Node 内置 `node:http2` 的最小只读 gRPC 服务器流客户端，只连 `127.0.0.1`
- `src/service.js`：唯一 gRPC 流持有者、连接状态机、退避重连与模块编排
- `src/alerts.js`：告警规则与状态追踪；`src/sampler.js`：内存趋势历史；`src/recorder.js`：本地录制与复盘统计
- `src/host.js` + `src/format.js`：DSH 工具定义与中文文本渲染
- `src/server.js`：挂在 DSH 本机 `webServer` 上的 HTTP 路由
- `src/client-main.js`、`src/client-helpers.js`、`src/client.css`、`locale/*.json` → 由 `scripts/build-client.mjs` 生成 `client.js`

## 许可与来源

MIT（见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)）。`src/codec.js` 字段号、线类型与枚举名对齐 Star Citizen 5.0 官方 Telemetry SDK schema（只读子集，不分发 CIG `.proto` 或生成桩）。早期原型曾参照 `Wild-Knight-Squadron/sc-telemetry` 的 MIT 许可 `wire.py`，未复制其业务代码；未使用 GPL 许可代码。没有第三方运行时依赖。
