# 能力边界、字段可信度与已知限制

## 接口

- 服务：`sc.game.telemetry.v1.GameTelemetryService/TelemetryStream`（本机 gRPC，明文回环，只读服务器流）。认证元数据：`authorization: Bearer <口令>`。
- 字段号、类型、枚举名来自社区还原（`Wild-Knight-Squadron/sc-telemetry` 的 `src/sc_telemetry/wire.py`，MIT）。项目不携带 CIG 的 `.proto` 或描述符，也不从可执行文件提取。
- 文档化字段之外的内容（未识别的顶层字段与嵌套字段）在 `src/codec.js` 中**直接丢弃**，不进入任何快照、面板、录制或工具输出。

## 能拿到什么

- 角色：生命、氧气、饥饿、口渴、体温、心率、重力、气压、醉酒度；移动状态、船员角色、座位名（去掉末尾实体编号）；舱外温度、辐射率、大气可呼吸。
- 舰船：名称/类名/制造商/类型；着陆、起落架/VTOL/变形阶段；主模式与蓄力；灯光、舱门；9 项供电开关；护盾等级与各面；船体；10 个警告灯；IFCS 设置（耦合、ESP、重力补偿、G-safe、巡航、限速、近距与落地辅助、稳定、核心、风补偿、指令响应）；飞行仪表（速度、氢/量子燃料、G 当前与峰值、加力、高度、雷达高度、垂直速度、大气密度、航向）。
- 武备只读：当前预设名/编号、武器条目（名字、通电、可发射标志）、诱饵/噪声数量。
- 账户：aUEC 余额只出现在显式 `sc_live(sections=["account"])` 的返回里；默认快照、HTTP、面板、趋势、录制均不含（`publicSnapshot` 不包含 `account`）。

## 拿不到或不承诺

- **没有**：玩家坐标/朝向、雷达与扫描目标、NPC 位置、货舱清单、弹药数量、命中/击杀/死亡事件、队伍或服务器整体状态。
- 地面载具通常没有舰船帧；在菜单/加载页无帧；刚坐下后舰船数据可能延迟数秒（首帧设置可能来自旧船），插件在换座/换船时清空活动告警（解除事件写入录制）并重新计去抖，同时清空面板趋势历史；断流后回到同一座位不清空。
- 断流/切场景：3 秒（默认）无新帧即标记 `stale`，面板置灰，`snapshot()` 返回空、告警清空；恢复后重新获取。

## 「未验证」是什么意思

这些字段随帧到达并能解码，但其标度/语义尚未在多种场景下确认。归一化后的快照把这些名字放进 `unverified[]`；面板对其中一部分带「未验证」标记，默认告警规则**不使用**这些字段（只用氢燃料、护盾、受击灯、G 值、起落架/着陆、雷达高度、垂直速度）。

名单以 `src/normalize.js` 实际写入 `unverified[]` 的为准：`oxygen`、`bodyTemperature`、`intoxication`、`radiation`、`quantumFuel`、`atmosphericDensity`、`lights`、`pwrLight`、`coolLight`、`mislLight`。

面板上的「未验证」徽标加在：量子燃料、加力余量、氧气、体温，以及带 `*` 的 PWR/COOL/MISL 警告灯的卡片/标签上；它不是 `unverified[]` 的完整镜像（例如 `atmosphericDensity`、`intoxication`、`radiation`、`lights` 在文本工具里标注，面板上没有单独徽标；气压显示「原始标度」副标题）。如果要在健康告警里使用任何未验证字段，应先补齐场景验证。

## 单位与数值清洗

线值在归一化快照中保留原单位（m/s、m、g、比例 0–1）；显示时 m/s → km/h（×3.6），0–1 比例 → %（×100），氢/量子燃料 ×100，G 无单位，高度 m（面板在 ≥1000 m 时以 km 显示，保留有效位）。`FLT_MAX`（约 3.4e38）、绝对值 ≥1e30 的高度、NaN/Infinity、负燃料、超 100% 比例、不合理的心率/速度等归一为 `null` 并显示「—」。

`verticalSpeedMps` 只取 `instruments.verticalSpeed`（字段 8），没有其他回退字段。

## 失败模式

| 状态 | 含义 | 插件行为 |
|---|---|---|
| `idle` | 尚未启动 / 刚加载 | 首次调用工具或面板请求 `/snapshot` 才连接（构造时不连接） |
| `connecting` / `waiting` | 端口未开、游戏在菜单、尚在加载、端口暂时拒绝连接 | 退避重连（0.5 s 起，上限 10 s）；面板提示等待 |
| `live` | 有新鲜帧 | 显示数据与告警 |
| `stale` | >3 秒无帧 | 清空快照与告警，不显示旧值当实时 |
| `unauthorized` | 口令被拒（UNAUTHENTICATED / PERMISSION_DENIED） | 不自动重试；提示到游戏设置里复制当前口令；在面板保存新口令（或 DSH 凭据引用更新）后 `setPassphrase` 自动重新连接，重置计数，不需要重启；重新保存同一口令也会重试一次。仅靠刷新/轮询不会重试 |
| `incompatible` | UNIMPLEMENTED 或连续 20 帧解码失败 | 取消流并停止重试，提示可能游戏已更新 |
| 插件接口不可达 | DSH Host 未加载新代码、插件被停用、或路由未注册 | 面板显示「无法连接插件接口」（只表示没拿到 `{ok:true,…}` 的 JSON，与口令是否被拒无关）；数据仍由 Host 工具/服务读取，不影响游戏 |
| 口令尚未配置 | 环境变量和 DSH 凭据中都没有 `SC_TELEMETRY_PASSPHRASE` | 仍会打开流，游戏返回 UNAUTHENTICATED → `unauthorized`；面板口令表单显示「未配置」，保存后立即生效。口令在无口令连接尚未返回时到达也会替换该连接 |
| 口令已清除 | 用户在面板点「清除已存口令」 | 取消当前带旧 `authorization` 的流并回到 `idle`；快照/告警清空；环境变量有值时回退到它，否则等待用户重新保存 |

## 已知取舍与限制

- 单条 gRPC 流由插件实例共享，工具与面板不各自开流。
- 面板每 0.5 秒轮询本机接口 `/api/sc-telemetry/snapshot`（返回 `{ok,snapshot,status,alerts,passphrase}`，`passphrase` 只含 `configured/source/stored/canSave/canClear` 这些布尔与标签，不含值）；每 8 次成功轮询请求一次 `/history`；页面隐藏（`visibilitychange`）时暂停，可见后恢复。面板顶部的口令表单始终渲染：密码框（`type=password`，不回显）、「保存到 DSH 凭据」勾选、保存/清除按钮；保存和清除各发一次同源 `POST /api/sc-telemetry/credential`（JSON `{action:'save',passphrase,remember}` / `{action:'clear'}`）。客户端不把口令放进 URL、localStorage/sessionStorage、cookie 或 console，保存成功后清空输入框。
- 口令来源与可用能力：Host 用两个独立的 `ctx.inject`（`['webServer']`、`['credentials']`）在服务激活时接线。`credentials` 的 `resolve/describe` 给出是否已配置、来源和是否来自存储文件；保存只走 `credentials.set('SC_TELEMETRY_PASSPHRASE', 值)`，清除只走 `credentials.unset(...)`，插件不直接写凭据文件。没有可写凭据服务时 `/snapshot` 的 `passphrase.canSave=false`，表单禁用保存并提示改用环境变量。
- 仅内存保存（不勾选保存到 DSH 凭据）的工程取舍：`memory` 口令在 DSH 凭据服务刷新时不会被环境变量覆盖，直到用户再次保存/清除或插件重载；这是为了让「仅本次运行」成为明确的临时覆盖。
- `src/server.js` 同时兼容 `webServer.register({kind:'prefix'})` 传入完整 `/api/sc-telemetry/...` 前缀与去掉前缀两种 `req.url` 形态。
- 趋势与告警只在内存；重启 DSH 后重新开始。录制是唯一的持久化形式，且只在显式 `sc_record start` 后产生。
- 插件不主动发消息、不发系统通知、不做语音；没有系统托盘、没有新的网络监听。
- `sc_record label` 只保留安全字符并截断 32 字符，文件固定在录制目录内；路径穿越式 id 被 `resolveId` 拒绝。
- 录制吞吐是 1 次/秒。`sc_recap` 读整份 gzip 文件（上限 256 MB），超过则返回明确错误；损坏或被截断的 gzip 会尝试部分解压，跳过的行在复盘里标注。没有文件轮转、删除或导出工具。
- 告警只在 `sc_alerts` 被调用或面板显示时看到；不是推送。阈值来自配置，`normalizeThresholds` 只接受有限且 ≥0 的数。
- DSH 凭据里如果只有环境回退（`source` 为 `env`/`project-env`/`user-env`），面板把来源归为「环境变量」；只有非环境层（如 `file`）才显示「DSH 凭据」。环境变量在进程启动后再修改不会被看到。
