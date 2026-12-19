# 合规与本地数据承诺

本文件是插件行为边界的一部分。代码按这些边界实现；如果你的使用场景与这些边界冲突，请停用插件。

更完整的使用前风险提示、免责声明、账号与隐私风险，请先阅读 [DISCLAIMER.md](DISCLAIMER.md)。本文件不替代该免责声明，也不构成法律意见。

## 1. 允许的能力（只读遥测）

- 通过 Star Citizen **游戏自带的本地遥测服务**（`127.0.0.1:2942`，本机 gRPC）读取**当前玩家自己的**角色与舰船状态。
- 在 DSH 中把读数整理成文字；在 DSH 侧边栏显示只读面板；可选地把归一化快照录到本机并用它生成复盘统计。
- 所有输出都来自公开社区还原的字段（`Wild-Knight-Squadron/sc-telemetry` 的 `src/sc_telemetry/wire.py`，MIT；见 [../NOTICE.md](../NOTICE.md)），未知字段在解码时丢弃。

## 2. 明确不做（与代码一一对应）

| 禁止项 | 本插件的做法 |
|---|---|
| 战斗相关动作：瞄准、开火、发射导弹/鱼雷、诱饵、噪声、自动规避、自动部署设备 | **不实现任何游戏输入**。既不调用 `TriggerGameAction`，也不调用 `ListTriggerableActions`；代码里没有键盘、鼠标、手柄模拟。工具返回的武备只读状态没有动作入口。 |
| 自动软件、宏软件、作弊工具 | 插件只读遥测并做展示与本地统计；不循环发送输入，不挂接/注入游戏进程，不读内存，不绕过反作弊。 |
| 汇总、转播或共享**队友或军团成员**的遥测 | 只读本机回环端口上当前会话的数据。没有账号系统、队友列表、军团接口、共享或转发功能。 |
| 未明确要求时的上传、遥测回传、云端同步 | 没有任何上传或云端接口。唯一的网络对端是写死的 `127.0.0.1:<遥测端口>`；没有可配的远端地址。面板接口只由 DSH 本机页面访问，不监听新端口、不加 CORS 头。面板的数据接口只读（GET/HEAD）；唯一的写入是用户从面板提交的「保存口令」，经 DSH 凭据服务落到 DSH 管理的本机凭据文件，或只留在进程内存。 |

界面、工具描述和 README 均声明了这些限制，以便后续维护保持边界一致。

## 3. 用户需知的边界

- **非官方**：与 Cloud Imperium Games、Roberts Space Industries 无关联；未获其背书。
- **未公开接口**：游戏遥测接口不是公开文档化的 API；游戏更新可能改变字段或直接失效。失效时表现为等待、`incompatible` 或字段变空，不会编造数据。
- **遵守条款**：使用本插件即表示你自行确认使用方式符合 RSI/CIG 当时有效的服务条款。请查阅 [RSI Terms of Service](https://robertsspaceindustries.com/en/tos) 中 Rules of Conduct 关于 “auto”/“macro”/cheat utility、未授权修改、利用未记录特性/漏洞等行为的限制。本插件只做只读展示与本地统计，不提供法律结论，也不保证任何账号安全结果；是否使用由你自行判断，不确定就先停用。
- **关于 DSH 模型**：插件本身零上传。但助手调用 `sc_live` 等工具时，工具结果会进入当前 DSH 会话，由 DSH 按其自身配置处理——这是 DSH 的正常会话机制，不是本插件发起的网络请求。是否允许或接受取决于你对 DSH 的使用设置。
- **非医疗/竞技工具**：心率、G 值等只是游戏读数，不构成建议；告警有去抖并可漏报，不能替代游戏内 HUD。
- **口令保密**：不要把 Game Telemetry 口令写进代码、插件配置、录制文件或提交到仓库；如口令曾暴露，请在游戏设置中立即重新生成。

## 4. 本地数据清单

| 数据 | 位置 / 生命周期 | 内容 |
|---|---|---|
| 口令（`SC_TELEMETRY_PASSPHRASE`） | DSH 插件进程内存；可选存入 **DSH 自己的** 凭据（`<DSH_HOME>/.credentials.yaml` 的 `refs:`，由 DSH 管理、权限归用户），来源还可为进程环境变量。用户在面板点「保存口令」时，插件调用 DSH 的 `ctx.credentials.set()` 由 DSH 写盘，不直接写该文件；**插件不写进自己的配置、录制、日志或任何 HTTP 响应，面板不回显值** | 只用于 gRPC `authorization: Bearer` 元数据 |
| 实时快照 | 内存，最新一帧；断流 3 秒后丢弃 | 归一化舰船/角色字段；余额只在显式 `sc_live(sections=["account"])` 调用时返回 |
| 趋势历史 | 内存，`historyMinutes`（默认 15 分钟）窗口，最多 1 次/秒；插件卸载即清空 | 无余额、无坐标、无原始包 |
| 录制（仅显式开启） | `<DSH_HOME>/sc-telemetry/recordings/sc-*.jsonl.gz`；用户 `stop` 结束；卸载时自动补写结束记录并保留文件 | gzip 的 JSONL：头记录（格式版本）、脱敏样本（1 次/秒）、断流间隙、告警状态变化、结束记录；**不含口令、余额、原始 protobuf 或未知字段** |
| 访问日志 | 插件不写访问日志；`ctx.logger.warn` 只给错误类别/脱敏信息，输出前会去掉口令字符串 | — |

默认位置：Windows 下 `C:\Users\<用户>\.dsh\sc-telemetry\`（或 `DSH_HOME`），可在插件配置 `dataDir` 修改。插件不写入游戏目录。

如果用户选择把口令存进 **DSH 自己的** 凭据文件（`<DSH_HOME>/.credentials.yaml` 的 `refs:`），该文件由 DSH 管理、权限归用户。插件在面板保存时只调用 DSH 凭据服务（`ctx.credentials.set/unset`），由 DSH 决定如何写盘；插件自己从不直接读写该文件。不勾「保存到 DSH 凭据」时口令只在进程内存，重启即失效。是否长期保存完全由用户决定。

## 5. 如何停用与清理

- 立即停止读取：在 DSH 插件列表停用「星际公民遥测」，或关闭游戏的 Game Telemetry。面板会显示等待/过期状态。
- 停止录制：让助手调用 `sc_record`，`action=stop`。
- 删除历史：在文件管理器中删除上述 `recordings` 目录中的文件；插件没有删除工具。卸载插件不会删除这些本地文件。
- 重置口令：Star Citizen → Options → Comms, FOIP, VR & Head Tracking → Game Telemetry，重新生成。若曾存进 DSH 凭据，在面板点「清除已存口令」或在 DSH 凭据设置中清除，然后在面板填入新口令。
- 安装与卸载步骤见 [INSTALL.md](INSTALL.md)。

## 6. English Summary

Read-only local telemetry for the current player only. No game input, no actions RPCs, no macros/automation, no memory reading, no cheat bypass, no squad/fleet aggregation or relay, no upload or cloud sync. The only network peer is loopback `127.0.0.1`. The panel's data endpoints are read-only GET/HEAD; the sole write is the user-submitted passphrase form, which asks DSH's own credential service to store the passphrase locally (or keeps it in process memory for this run) and never returns or logs it. Recordings are opt-in, gzip JSONL with normalized snapshots only (no passphrase, wallet balance, raw frames or unknown fields). Unofficial, not affiliated with CIG/RSI; the interface is undocumented and may change. Tool results enter the DSH conversation through DSH's own configuration; the plugin performs no upload. The Chinese sections above are the authoritative statement.
