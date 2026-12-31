# 合规与本地数据承诺

本文件是插件行为边界的一部分。代码按这些边界实现；如果你的使用场景与这些边界冲突，请停用插件。

更完整的使用前风险提示、免责声明、账号与隐私风险，请先阅读 [DISCLAIMER.md](DISCLAIMER.md)。本文件不替代该免责声明，也不构成法律意见。

## 1. 允许的能力（只读遥测）

- 通过游戏自带的本机 gRPC 服务读取当前玩家的角色与舰船状态。游戏连接固定为 `127.0.0.1`，默认端口是 `2942`，可通过 `port` 调整端口。
- 在 DSH 中把读数整理成文字；在 DSH 侧边栏显示只读面板；可选地把归一化快照录到本机并用它生成复盘统计。
- 字段映射对齐 **Star Citizen 5.0 官方 Telemetry SDK schema**（`developers.robertsspaceindustries.com`，仅实现只读子集，不分发官方 `.proto` 或生成桩），未映射/未启用字段在解码时丢弃。早期原型曾参考 `Wild-Knight-Squadron/sc-telemetry` 的 MIT 字段表（见 [../NOTICE.md](../NOTICE.md)）。
- [RSI 官方 Telemetry API](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/) 同时提供状态流和动作接口。本插件只读取状态流，不需要开启 **Game Telemetry Actions**。连接要求口令，但传输不加密，建议将 **Local Services Access** 保持为 **Local Only**。

## 2. 明确不做（与代码一一对应）

| 禁止项 | 本插件的做法 |
|---|---|
| 战斗相关动作：瞄准、开火、发射导弹/鱼雷、诱饵、噪声、自动规避、自动部署设备 | **不实现任何游戏输入**。既不调用 `TriggerGameAction`，也不调用 `ListTriggerableActions`；代码里没有键盘、鼠标、手柄模拟。工具返回的武备只读状态没有动作入口。 |
| 自动软件、宏软件、作弊工具 | 插件只读遥测并做展示与本地统计；不循环发送输入，不挂接/注入游戏进程，不读内存，不绕过反作弊。 |
| 汇总、转播或共享**队友或军团成员**的遥测 | 只读本机回环端口上当前会话的数据。没有账号系统、队友列表、军团接口、共享或转发功能。 |
| 上传、遥测回传、云端同步 | 插件没有上传或云端接口。面板使用 DSH 现有的本机 Web 服务，不另开端口，不添加 CORS 头。数据接口只读（GET/HEAD），只有口令表单可以提交保存或清除请求（POST）。 |

以上限制描述的是插件自身的行为，DSH 对工具结果的处理方式见下文。

## 3. 使用须知

- **非官方**：与 Cloud Imperium Games、Roberts Space Industries 无关联；未获其背书。
- **数据范围**：不读取角色位置或任务。角色事件只解码事件类型，用于在离座或死亡时清理座位与舰船状态，不显示、不记录、不统计。游戏更新可能导致连接或字段异常，详见[能力边界](LIMITATIONS.md)。
- **遵守条款**：[RSI 服务条款](https://robertsspaceindustries.com/en/tos) 禁止使用或传播自动化、宏及作弊工具。官方提供动作接口不代表允许自动操作游戏。请自行核对适用条款，插件不保证账号安全。
- **DSH 会话**：插件不主动上传、同步或转发遥测数据，录制文件默认保存在本机。助手调用 `sc_live` 等工具时，结果会进入当前会话，可能由你配置的模型服务处理或写入会话历史。请按自己的隐私要求检查 DSH 设置。
- **非医疗/竞技工具**：心率、G 值等只是游戏读数，不构成建议；告警有去抖并可漏报，不能替代游戏内 HUD。
- **口令保密**：不要把 Game Telemetry 口令写进代码、插件配置、录制文件或提交到仓库；如口令曾暴露，请在游戏设置中立即重新生成。

## 4. 本地数据清单

| 数据 | 位置 / 生命周期 | 内容 |
|---|---|---|
| 口令（`SC_TELEMETRY_PASSPHRASE`） | 可仅保留在进程内存、保存至 DSH 凭据，或从环境变量读取。插件不把口令写入自身配置、录制、日志或 HTTP 响应。 | 用于本机游戏遥测的 gRPC 认证；面板不回显已保存的口令 |
| 实时快照 | 内存，最新一帧（按子帧域合并）；断流或某一类数据停发 3 秒后丢弃 | 归一化舰船/角色/武备/会话字段；余额只在显式 `sc_live(sections=["account"])` 调用时返回；`game.debug`（含分片信息）只在显式 `sc_live(sections=["debug"])` 或用户在面板手动展开并开启调试视图（请求 `?debug=1`）时返回 |
| 趋势历史 | 内存，`historyMinutes`（默认 15 分钟）窗口，最多 1 次/秒；插件卸载即清空 | 无余额、无坐标、无调试/分片信息、无原始包 |
| 录制（仅显式开启） | 默认 `<DSH_HOME>/sc-telemetry/recordings/sc-*.jsonl.gz`。正常停止或卸载后保留文件。 | gzip JSONL：头记录、脱敏样本（最多每秒一次）、断流间隙、告警变化和结束记录；不含口令、余额、调试或分片信息、原始 protobuf 或未知字段 |
| 访问日志 | 插件不写访问日志；`ctx.logger.warn` 只给错误类别/脱敏信息，输出前会去掉口令字符串 | — |

录制根目录默认为 `<DSH_HOME>/sc-telemetry`；未设置 `DSH_HOME` 时为 `~/.dsh/sc-telemetry`。如设置了 `dataDir`，录制文件位于 `<dataDir>/recordings/`。

如果用户选择把口令存进 **DSH 自己的** 凭据文件（`<DSH_HOME>/.credentials.yaml` 的 `refs:`），该文件由 DSH 管理、权限归用户。插件在面板保存时只调用 DSH 凭据服务（`ctx.credentials.set/unset`），由 DSH 决定如何写盘；插件自己从不直接读写该文件。不勾「保存到 DSH 凭据」时口令只在进程内存，重启即失效。是否长期保存完全由用户决定。

## 5. 如何停用与清理

- 立即停止读取：在 DSH 插件列表停用「星际公民遥测」，或关闭游戏的 Game Telemetry。面板会显示等待/过期状态。
- 停止录制：让助手调用 `sc_record`，`action=stop`。
- 删除历史：在文件管理器中删除上述 `recordings` 目录中的文件；插件没有删除工具。卸载插件不会删除这些本地文件。
- 重置口令：Star Citizen → Options → Comms, FOIP, VR & Head Tracking → Game Telemetry，重新生成。若曾存进 DSH 凭据，在面板点「清除已存口令」或在 DSH 凭据设置中清除，然后在面板填入新口令。
- 安装与卸载步骤见 [INSTALL.md](INSTALL.md)。

## 6. English Summary

This unofficial plugin reads the current player’s telemetry from `127.0.0.1` (default port `2942`). It does not control the game, simulate input, access game memory, bypass anti-cheat or aggregate other players’ telemetry. Keep **Local Services Access** set to **Local Only**. The game requires a passphrase but does not encrypt the connection. **Game Telemetry Actions** is not required.

The plugin does not upload, sync or relay telemetry. When the assistant calls a tool, its output enters the current DSH conversation. DSH may send it to the configured model service or retain it in conversation history. Check your DSH settings before requesting account or debug data.

Recordings are opt-in and saved locally by default. They include normalized samples, gaps and alert changes, but no passphrase, wallet balance, debug or shard information, raw frames or unmapped fields. The panel’s only write endpoint saves or clears the passphrase through DSH credentials or process memory. The Chinese sections above are the authoritative statement.
