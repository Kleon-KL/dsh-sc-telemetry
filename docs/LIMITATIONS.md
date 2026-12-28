# 能力边界、字段可信度与已知限制

## 接口

- 服务：`sc.game.telemetry.v1.GameTelemetryService/TelemetryStream`（本机 gRPC，明文回环，只读服务器流）。认证元数据：`authorization: Bearer <口令>`。
- 字段号、线类型、枚举名对齐 **Star Citizen 5.0 官方 Telemetry SDK schema**（`developers.robertsspaceindustries.com`，只读子集）。项目不携带 CIG 的 `.proto` 或生成桩，也不从可执行文件提取。早期原型曾参考 `Wild-Knight-Squadron/sc-telemetry` 的 MIT 字段表（`src/sc_telemetry/wire.py`）。
- **官方接口事实（2026-12-20 更新）**：Star Citizen 5.0 起 CIG 已正式发布 Telemetry API/SDK 与官方 StarDeck，开发者入口 <https://developers.robertsspaceindustries.com/>；官方公告 <https://robertsspaceindustries.com/en/comm-link/transmission/21500-Introducing-Telemetry-StarDeck> 描述了读取（实时游戏状态）与写入（`TriggerGameAction`：发出与玩家按键等价的游戏内动作，战斗动作被排除）两部分，并推出 Elgato/Corsair 合作的 Stream Deck 插件 StarDeck。本插件只实现读取子集，未接入官方动作写接口；若未来游戏版本调整 schema，仍存在字段漂移风险。
- 本插件未启用的官方字段（如 `FrameHeader`、`ForceFeedbackFrame`、`TurretFrame`、`ActorLocation`、`ActorContract`、`player_name`、`crime_stat` 以及 `EventsFrame` 详细消费）在 `src/codec.js` / `src/normalize.js` 中**不读取或直接丢弃**，不进入任何快照、面板、录制或工具输出。

## 能拿到什么

- 角色：生命、氧气、饥饿、口渴、体温、心率、重力、气压、醉酒度；移动状态、船员角色、**座位操作模式（`operator_mode`：飞行/战斗/炮塔/导弹/扫描/采矿/量子导航/加油/打捞等）**、座位名（去掉末尾实体编号）；舱外温度、辐射率、大气可呼吸。
- 舰船：名称/类名/制造商/类型；着陆、起落架/VTOL/变形阶段；主模式与蓄力；**量子航行状态（仅 NAV 模式展示：状态/充能/校准/目标名与 id/ETA/剩余距离）**；灯光、舱门（开/锁）；9 项供电开关；护盾等级与各面；船体；10 个警告灯；IFCS 设置（耦合、ESP、重力补偿、G-safe、巡航、限速、近距与落地辅助、稳定、核心、风补偿、指令响应）；飞行仪表（速度、氢/量子燃料、G 当前与峰值、加力、高度、雷达高度、垂直速度、大气密度、航向）。
- 武备只读：当前预设名/编号、武器条目（名字、通电、可发射标志、是否在当前预设内）、诱饵/噪声数量。面板提供独立「武备」MFD 页面。
- 游戏会话与调试（`GameFrame` / `GameDebugInfo`）：会话状态（主菜单/加载中/游戏中）、暂停菜单开关、游戏模式；调试信息需游戏内开启 “Game Telemetry Debug Info”（默认关），并在面板「设置 / 调试」页手动展开并开启显示（此时才以 `?debug=1` 拉取），或在工具中显式传 `sections:["debug"]`。`publicSnapshot()` 剥离 `game.debug`（录制与默认 `sc_live` / `/snapshot` 均不含分片及调试信息）。
- 账户：aUEC 余额只出现在显式 `sc_live(sections=["account"])` 的返回里；默认快照、HTTP、面板、趋势、录制均不含（`publicSnapshot` 不包含 `account`）。

## 拿不到或不承诺

- **官方接口有，但本插件尚未读取**：星图位置层级 / 管辖权 / 停火区（`ActorLocation`）、追踪任务（`ActorContract`）、犯罪等级、玩家 handle、力反馈（`ForceFeedbackFrame`）、炮塔夜视（`TurretFrame`）。
- **角色离散事件**（出生/死亡/倒地/重生/上下座 `EventsFrame`）：只解码事件类型，仅用于在离座或死亡时清除座位与舰船状态；不显示、不记录、不统计。
- **单面护盾 >100% / 各面实际点数（上游遥测限制，暂时无法实现）**：官方 `VehicleShields` 只有 `level` 与 `faces` 两个 0–1 clamped 的相对比例，没有未截断的各面当前值或最大值，因此无法还原游戏护盾 MFD 上的点数读数。
- **官方接口不提供**：自由三维精确坐标、雷达与扫描目标、NPC / 其他玩家位置、货舱清单、弹药数量、命中/击杀统计。
- 子帧按域合并：单条 `GameFrame`、`ActorFrame`、`VehicleFrame` 或 `WeaponsFrame` 到达时只更新对应域，不会抹空其他域数据或误清告警；在切回菜单/加载、离开座位或角色死亡时显式清理旧舰船与武器数据。
- 地面载具通常没有舰船帧；在菜单/加载页无帧；刚坐下后舰船数据可能延迟数秒（首帧设置可能来自旧船），插件在换座/换船（含同型号换船，基于不序列化、不入录制/UI 的内存座位实例 ID 识别）时清空活动告警（解除事件写入录制）并重新计去抖，同时清空面板趋势历史；断流后回到同一座位不清空。
- 断流/切场景：3 秒（默认）无新帧即标记 `stale`，面板置灰，`snapshot()` 返回空、告警清空；恢复后重新获取。舰船、武器、角色、游戏状态四类数据还各自按同样的 3 秒过期：某一类停止到达时只丢弃这一类，连接仍显示 `live`。

## 「未验证」是什么意思

这些字段随帧到达并能解码，但其标度/语义尚未在多种场景下确认。归一化后的快照把这些名字放进 `unverified[]`；面板对其中一部分带「未验证」标记，默认告警规则**不使用**这些字段（只用氢燃料、护盾、受击灯、G 值、起落架/着陆、雷达高度、垂直速度）。

名单以 `src/normalize.js` 实际写入 `unverified[]` 的为准：`oxygen`、`bodyTemperature`、`intoxication`（仅 `intoxicationLevel > 0` 时写入；清醒 `0` 不标记）、`radiation`、`quantumFuel`、`atmosphericDensity`、`lights`、`pwrLight`、`coolLight`、`mislLight`。

面板上的「未验证」徽标加在：大气密度、量子燃料、加力余量、氧气、体温，以及带 `*` 的 PWR/COOL/MISL 警告灯的卡片/标签上；它不是 `unverified[]` 的完整镜像（例如 `intoxication`、`radiation`、`lights` 在文本工具里标注，面板上没有单独徽标；角色页为气压显示「原始标度」副标题，为饱食/水分显示方向提示）。如果要在健康告警里使用任何未验证字段，应先补齐场景验证。

## 单位与数值清洗

线值在归一化快照中保留原单位（m/s、m、g、比例 0–1）；显示时 m/s → km/h（×3.6），0–1 比例 → %（×100），氢/量子燃料 ×100，G 无单位，高度 m（MFD 主高度标尺以 m 显示原始高度，雷达高度 ≥1000 m 时转为 km 并保留有效位）。`FLT_MAX`（约 3.4e38）、绝对值 ≥1e30 的高度、NaN/Infinity、负燃料、超 100% 比例、不合理的心率/速度以及未上报的可选标量字段均归一为 `null` 并显示「—」，不在格式化阶段回退为假 `0`。

`verticalSpeedMps` 只取 `instruments.verticalSpeed`（字段 8，官方 schema 里叫 `vertical_speed_indicator`），没有其他回退字段。

与官方 schema 的有意偏差：`ActorVitals.heart_rate`、`ActorVitals.intoxication_level`、`WeaponsFrame.preset_index` 在官方 proto 里是隐式存在字段，值为 0 时游戏不发送；插件按可选字段解码，所以 0 会显示为「—」，以免把“没收到”当成 0。

## 失败模式

| 状态 | 含义 | 插件行为 |
|---|---|---|
| `idle` | 尚未启动 / 刚加载 | 首次调用工具或面板请求 `/snapshot` 才连接（构造时不连接） |
| `connecting` / `waiting` | 端口未开、游戏在菜单、尚在加载、端口暂时拒绝连接 | 退避重连（0.5 s 起，上限 10 s）；面板提示等待 |
| `live` | 有新鲜帧 | 显示数据与告警 |
| `stale` | >3 秒无帧 | 清空快照与告警，不显示旧值当实时 |
| `unauthorized` | 口令被拒（UNAUTHENTICATED / PERMISSION_DENIED） | 不自动重试；提示到游戏设置里复制当前口令；在面板保存新口令（或 DSH 凭据引用更新）后 `setPassphrase` 自动取消旧流并重新连接（即使原状态为 `live` 更换口令也会立即重连，且报错日志会同时脱敏新旧口令），重置计数，不需要重启；重新保存同一口令也会重试一次。仅靠刷新/轮询不会重试 |
| `incompatible` | UNIMPLEMENTED 或连续 20 帧解码失败 | 取消流并停止重试，提示可能游戏已更新 |
| 插件接口不可达 | DSH Host 未加载新代码、插件被停用、或路由未注册 | 面板显示「无法连接插件接口」（只表示没拿到 `{ok:true,…}` 的 JSON，与口令是否被拒无关）；数据仍由 Host 工具/服务读取，不影响游戏 |
| 口令尚未配置 | 环境变量和 DSH 凭据中都没有 `SC_TELEMETRY_PASSPHRASE` | 仍会打开流，游戏返回 UNAUTHENTICATED → `unauthorized`；面板与工具显示「未配置口令」（`reasonCode: missing`，与「口令被拒」区分）；保存后立即生效。口令在无口令连接尚未返回时到达也会替换该连接 |
| 口令已清除 | 用户在面板点「清除已存口令」 | 取消当前带旧 `authorization` 的流并回到 `idle`；快照/告警清空；环境变量有值时回退到它，否则等待用户重新保存 |

## 已知取舍与限制

- 单条 gRPC 流由插件实例共享，工具与面板不各自开流。gRPC 客户端是基于 Node 内置 `node:http2` 的零依赖只读实现（`src/grpc-client.js`，只连 `127.0.0.1`；v0.2.1 之后的版本用它替代了 `@grpc/grpc-js`）；已与真实 `@grpc/grpc-js` 服务端和纯 `node:http2` 模拟服务端做过协议互通测试，但**尚未**对运行中的真实游戏（2942 端口）做端到端验证。
- 面板采用 6 页 MFD 风格布局（`飞行` / `系统` / `武备` / `角色` / `趋势` / `设置 / 调试`），主内容区固定高度内部纵向滚动，底部 `< / >` 箭头切页。每 0.5 秒轮询本机接口 `/api/sc-telemetry/snapshot`（仅在手动开启调试显示时携带 `?debug=1`，否则响应不含 `game.debug` 与分片信息；返回 `{ok,snapshot,status,alerts,passphrase}`，`passphrase` 只含 `configured/source/stored/canSave/canClear` 这些布尔与标签，不含值）；每次开始轮询（挂载、切回可见、刷新、保存或清除口令、开关调试显示）和接口出错后的第一次成功轮询、以及此后每 8 次成功轮询请求一次 `/history`（非 2xx 错误会展示历史加载错误提示）；接口不可达时清空旧告警并显示连接错误占位；页面隐藏（`visibilitychange`）时暂停，可见后恢复。每个轮询请求 4 秒超时，超时按接口错误处理并在下一次轮询重试；保存/清除口令请求 10 秒超时。HTTP 层只接受回环 `Host`（`localhost` / `127.0.0.1` / `[::1]`）；带 `Origin` 的请求还必须与 `Host` 同源且同为回环地址，否则返回 `403`，用来防御 DNS 重绑定与跨站请求。这些路由同时继承 DSH 自身 webServer 的鉴权。口令表单位于 **设置 / 调试** 页：密码框（`type=password`，不回显）、「保存到 DSH 凭据」勾选、保存/清除按钮；保存和清除各发一次同源 `POST /api/sc-telemetry/credential`（JSON `{action:'save',passphrase,remember}` / `{action:'clear'}`，超过 8192 字节返回 `413 too-large`，多余内容读完丢弃）。客户端不把口令放进 URL、localStorage/sessionStorage、cookie 或 console，保存成功后清空输入框。
- 口令来源与可用能力：Host 用两个独立的 `ctx.inject`（`['webServer']`、`['credentials']`）在服务激活时接线。`credentials` 的 `resolve/describe` 给出是否已配置、来源和是否来自存储文件；保存只走 `credentials.set('SC_TELEMETRY_PASSPHRASE', 值)`，清除只走 `credentials.unset(...)`，插件不直接写凭据文件。没有可写凭据服务时 `/snapshot` 的 `passphrase.canSave=false`，表单取消勾选并禁用持久化复选框，但仍允许提交仅本次运行内存的口令（`remember: false`）。
- 仅内存保存（不勾选保存到 DSH 凭据）的工程取舍：`memory` 口令在 DSH 凭据服务刷新时不会被环境变量覆盖，直到用户再次保存/清除或插件重载；这是为了让「仅本次运行」成为明确的临时覆盖。
- `src/server.js` 同时兼容 `webServer.register({kind:'prefix'})` 传入完整 `/api/sc-telemetry/...` 前缀与去掉前缀两种 `req.url` 形态。
- 趋势与告警只在内存；重启 DSH 后重新开始。录制是唯一的持久化形式，且只在显式 `sc_record start` 后产生。
- 插件不主动发消息、不发系统通知、不做语音；没有系统托盘、没有新的网络监听。
- 录制进行中每 5 秒落盘一次，DSH 崩溃或被强制结束时最多丢最后约 5 秒；写入或压缩出错会结束录制，并由 `sc_record stop` / `sc_status` 报告失败。
- `sc_record label` 保留安全 ASCII 与中文字符并截断 32 字符，文件固定在录制目录内；`resolveId` 只接受小写 `sc-` 前缀的录制 id（允许中文），拒绝其他形式及路径穿越式 id。
- 录制吞吐是 1 次/秒，并通过启动锁避免并发 `start` 竞态。`sc_recap` 使用单趟流式解压与 O(1) 内存累加器（压缩文件上限 256 MB，解压上限 512 MB），超过上限或遇到损坏/截断 gzip 时准确标记 `truncated: true`；录制进行中调用 `sc_recap` 返回 `recording-active` 提示先停止；`usedHydrogenPp` 仅累加同船正向燃油下降，避免重生或加油出现负消耗。没有文件轮转、删除或导出工具。
- 告警只在 `sc_alerts` 被调用或面板显示时看到；不是推送。阈值来自配置，`normalizeThresholds` 只接受有限且 ≥0 的数。
- DSH 凭据里如果只有环境回退（`source` 为 `env`/`project-env`/`user-env`），面板把来源归为「环境变量」；只有非环境层（如 `file`）才显示「DSH 凭据」。环境变量在进程启动后再修改不会被看到。
- **DSH 版本支持**：`engines.dsh` 为 `^0.3.0-rc.4 || ^0.4.0-rc.1`，不含 alpha。`0.3.0-rc.5` 与 `0.4.0-rc.1` 网页端配合模拟游戏做过端到端验证。新的 0.x 次版本需实测后再放宽声明。
- **面板验证范围**：新版 MFD 面板在本地预览环境（无头浏览器加载未修改的 `client.js`，数据全部为合成场景）里检查过 1200 / 640 / 360 宽度、明暗主题与中英文。心率波形是固定形状的示意节律，只由 `pilot.heartRateBpm` 决定节奏，不是心电数据。
- **尚未验证**：DSH 桌面版（Electron）窗口里的渲染与点击；连接运行中真实游戏的完整链路（填口令 → 实时面板 → 录制 → 复盘）。
