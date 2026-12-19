# dsh-sc-telemetry

[English](README.md) | **简体中文**

Star Citizen 本机遥测的 **DeepSeek Harness (DSH) 只读插件**：中文实时查询工具、只读侧边栏面板、告警、可选的本地录制与飞行复盘。**只连接 `127.0.0.1:2942`，数据全部留在本机，不提供任何游戏输入、宏或自动操作，也不提供上传、组队或军团遥测汇总与转播。**

非官方项目，与 Cloud Imperium Games、Roberts Space Industries 无关联。游戏遥测接口未公开，可能随游戏更新变化或失效。

> **使用前必读：** 请先阅读 [免责声明、风险提示与责任边界](docs/DISCLAIMER.md)。它不替代你对当前服务条款、Rules of Conduct、组织政策和适用法律的审查。

## 能做什么

| 能力 | 入口 |
|---|---|
| 连接诊断 | 工具 `sc_status`：连接状态与原因、帧率、口令是否配置（不显示值）、是否录制、活动告警数 |
| 口令配置 | 面板「游戏遥测口令」表单：粘贴当前口令 → 保存到 DSH 凭据（默认，立即生效）或仅本次运行内存；也可清除已存口令。不显示、不记录口令值 |
| 实时读数 | 工具 `sc_live`：默认中文摘要；可选 `sections`：`pilot` / `ship` / `systems` / `weapons` / `account`；带数据年龄与过期标记 |
| 告警 | 工具 `sc_alerts` + 面板告警条：氢燃料、护盾、受击灯、G 值、低空下降未放起落架；0.5 秒去抖、解除带回差、断流/换座重置 |
| 本地录制（显式开启） | 工具 `sc_record`：`start` / `stop` / `list`，写 gzip JSONL 到 `<DSH_HOME>/sc-telemetry/recordings/` |
| 飞行复盘 | 工具 `sc_recap`：时长、采样、速度/G/高度范围、最低护盾/船体/燃料、警告灯与告警时间线；不统计位置、目标或击杀 |
| 实时面板 | DSH 左侧边栏「SC 遥测」：船名与主模式、速度/高度/雷达高度/垂直速度/G、氢/量子燃料、护盾与各面、船体、供电、IFCS、警告灯、角色状态、最近 15 分钟趋势 |

## 明确不做

- **不做任何游戏控制**：没有任何战斗或非战斗动作（不调用 `TriggerGameAction` / `ListTriggerableActions`，无键鼠模拟、无宏、无自动飞行/瞄准/开火/诱饵/起落架控制），不读游戏内存、不注入、不绕过反作弊。
- **零上传**：没有云端同步、上传、转播、队友/军团遥测汇总或远程访问；唯一网络对端是回环地址 `127.0.0.1`。面板接口挂在 DSH 既有本机 Web 服务上，不开新端口、不加 CORS；数据接口（`/snapshot`、`/history`）只读 GET/HEAD，唯一写入是同源面板提交的口令表单（`POST /api/sc-telemetry/credential`），只把用户输入的口令存入 DSH 凭据服务或进程内存，不写游戏、不开始录制、不写插件配置/日志/响应。
- **不擅自录制**：只有用户明确要求后才调用 `sc_record start`。录制不含口令、余额、原始 protobuf 或未知字段。
- **未公开接口风险**：接口字段来自社区还原；游戏更新后可能失效。位置、朝向、目标、击杀/死亡不在采用的数据范围内。

详见 [docs/COMPLIANCE.md](docs/COMPLIANCE.md) 与 [docs/LIMITATIONS.md](docs/LIMITATIONS.md)。

## 安装与配置

详见 [docs/INSTALL.md](docs/INSTALL.md)：依赖安装、添加到 DSH、口令配置（面板表单、DSH 凭据或环境变量 `SC_TELEMETRY_PASSPHRASE`）、配置项、启用后检查与卸载。

## 构建与目录结构

```powershell
cd <插件目录>
npm install --omit=dev --ignore-scripts
node --check index.js; node --check client.js
node scripts/build-client.mjs      # 修改 src/client-main.js / src/client-helpers.js / src/client.css / locale/*.json 后重建 client.js
```

- `index.js`：Host 入口（注册 5 个工具；通过 `ctx.inject(['webServer'])` 注册 API `/api/sc-telemetry/snapshot`、`/history` 与 `POST /credential`；通过 `ctx.inject(['credentials'])` 接入口令并订阅凭据更新）
- `src/passphrase.js`：口令校验、环境变量后备、DSH 凭据保存/清除与无值状态
- `src/codec.js`：基于社区公开字段表的 protobuf wire 解码（丢弃未知字段）
- `src/normalize.js`：归一化快照与脱敏视图 `publicSnapshot`
- `src/service.js`：唯一 gRPC 流持有者、连接状态机、退避重连与模块编排
- `src/alerts.js`：告警规则与状态追踪；`src/sampler.js`：内存趋势历史；`src/recorder.js`：本地录制与复盘统计
- `src/host.js` + `src/format.js`：DSH 工具定义与中文文本渲染
- `src/server.js`：挂在 DSH 本机 `webServer` 上的 HTTP 路由
- `src/client-main.js`、`src/client-helpers.js`、`src/client.css`、`locale/*.json` → 由 `scripts/build-client.mjs` 生成 `client.js`

## 许可与来源

MIT（见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)）。字段号与线格式参照 `Wild-Knight-Squadron/sc-telemetry` 的 MIT 许可 `wire.py`，未复制其业务代码；未使用 GPL 许可代码。运行时依赖仅 `@grpc/grpc-js`（Apache-2.0）。
