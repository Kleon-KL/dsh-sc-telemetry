# 安装、配置与卸载

安装前请先阅读 [COMPLIANCE.md](COMPLIANCE.md)。

## 1. 前置条件

- Star Citizen（支持并已开启 Game Telemetry 的版本），已运行并进入游戏世界（非菜单界面）。
- 游戏设置里开启 Game Telemetry，并取得当前口令。菜单路径：Options → Comms, FOIP, VR & Head Tracking → Game Telemetry。**不要把口令写进插件配置、仓库文件或日志。**
- 本机 2942 端口由 `StarCitizen.exe` 监听在回环地址（只读排查：`Get-NetTCPConnection -LocalPort 2942 -State Listen`）。**不要设置 `GRPC_CLIENT_SERVER_EXTERNAL`**（它会把遥测暴露到局域网且没有口令保护）。
- DSH `0.3.0-rc.4` 及以后的 0.3.x，或 `0.4.0-rc.1` 及以后的 0.4.x（`package.json` 的 `engines.dsh` 为 `^0.3.0-rc.4 || ^0.4.0-rc.1`）。在 DSH 0.4.x 上需要插件 v0.4.0 或更新版本。
- Node.js >= 20。

## 2. 获取插件

插件**没有第三方运行时依赖**（`package.json` 的 `dependencies` 为 `{}`），只使用 Node.js 内置模块；gRPC 客户端基于 `node:http2` 实现（`src/grpc-client.js`），只连接 `127.0.0.1`。所以不需要运行 `npm install`，安装时也不会触发任何构建脚本。以下任选一种方式得到**插件目录**：

### 方式 A：从源码

克隆仓库，或在 GitHub 页面下载源码 zip 并解压。仓库根目录（含 `package.json` 的那一层）就是插件目录：

```powershell
git clone https://github.com/Kleon-KL/dsh-sc-telemetry.git $HOME\dsh-plugins\dsh-sc-telemetry
```

### 方式 B：GitHub Release 附件

每个 [Release](https://github.com/Kleon-KL/dsh-sc-telemetry/releases) 附有 `dsh-sc-telemetry-<版本>.tgz`，并在说明里写了它的 SHA-256。把下面第一行的版本号改成你要装的版本：

```powershell
$v = '<版本号>'
mkdir $HOME\dsh-plugins\dsh-sc-telemetry-$v
cd $HOME\dsh-plugins\dsh-sc-telemetry-$v
Invoke-WebRequest https://github.com/Kleon-KL/dsh-sc-telemetry/releases/download/v$v/dsh-sc-telemetry-$v.tgz -OutFile dsh-sc-telemetry-$v.tgz
Get-FileHash dsh-sc-telemetry-$v.tgz -Algorithm SHA256
tar -xzf dsh-sc-telemetry-$v.tgz
```

- `Get-FileHash` 输出的值应与该 Release 说明里的 SHA-256 一致（PowerShell 显示为大写，比对时不区分大小写）；不一致就不要安装。
- 解压后得到的 `package` 文件夹就是插件目录（例如 `$HOME\dsh-plugins\dsh-sc-telemetry-<版本号>\package`）。

不管用哪种方式，插件目录可以放在任何位置，但安装后不要删除或移动它。

> **v0.2.1 及更早的版本**仍依赖 `@grpc/grpc-js`。这些版本从源码安装后需要在插件目录运行 `npm install --omit=dev --ignore-scripts`，否则启动时会报 `ERR_MODULE_NOT_FOUND`；用 pnpm 11 安装依赖还会因 `protobufjs` 的 `postinstall` 脚本报 `ERR_PNPM_IGNORED_BUILDS`。这些版本建议改用方式 B，它们的 Release 附件已带好依赖。

## 3. 安装

以下二选一（`<插件绝对路径>` 是第 2 步得到的插件目录）：

- 在 DSH 会话里调用 `plugin_manager`：`action: install_bundle`，`target: <插件绝对路径>`。
- 或在 DSH 界面 **Plugins → Add plugin** 选择本地插件目录 `<插件绝对路径>`。

插件的 `cordis.patch.yml` 会插入 `dsh-sc-telemetry` 行并设置端口、历史窗口和告警阈值；其中**没有口令字段**。安装完成后按 DSH 提示重载或重启。

## 4. 口令配置

口令来源按以下优先级生效：

1. **面板里保存的口令**（推荐）：打开左侧边栏「SC 遥测」→ 底部箭头切到 **设置 / 调试** 页（`unauthorized` 横幅也提供一键跳转按钮）→ **游戏遥测口令** → 粘贴从游戏里复制来的当前口令 → 点「保存口令」。
   - 默认勾选「保存到 DSH 凭据」：面板向同源的 `POST /api/sc-telemetry/credential` 发送 `{ action: 'save', passphrase, remember: true }`，Host 校验后调用 **DSH 自己的** `ctx.credentials.set('SC_TELEMETRY_PASSPHRASE', 口令)`。口令由 DSH 存进它管理的凭据文件（`<DSH_HOME>/.credentials.yaml` 的 `refs:`），**插件不直接写该文件**，也不把口令写进 `cordis.patch.yml`、日志、录制或 HTTP 响应。保存新口令后即使当前处于 `live` 状态也会立即取消旧流并用新口令重连，**不需要重启 DSH**。
   - 不勾选「保存到 DSH 凭据」：口令只留在进程内存，来源显示 `memory`，重启 DSH 后需要重新填写。
   - 「清除已存口令」：调用 `ctx.credentials.unset('SC_TELEMETRY_PASSPHRASE')` 并停止使用已存口令；若还配置了环境变量，会回退到环境变量。面板只显示来源（`DSH 凭据` / `环境变量` / `仅本次运行` / `未配置`），不回显口令值。
2. **DSH 凭据引用** `SC_TELEMETRY_PASSPHRASE`：也可以用 DSH 凭据界面/API 手动写入。插件通过 `ctx.inject(['credentials'])` 拿到凭据服务后调用 `resolve` 读取，并订阅 `credentials/reference-updated`：之后在 DSH 里修改或删除该引用（或凭据文件被 DSH 重载）会自动重新解析并生效，无需重启。
3. **进程环境变量** `SC_TELEMETRY_PASSPHRASE`：作为没有 DSH 存储值时的后备。必须在启动 DSH 的进程环境里设置；DSH 启动之后才导出的变量不会被看到。没有可写的 DSH 凭据服务时，面板会取消勾选并禁用「保存到 DSH 凭据」复选框，但仍保留「保存口令」按钮可用——提交后仅将口令保存在本次运行的进程内存中（`remember: false`）；如需重启后保留，请改用环境变量。

补充：
- Host 会 `trim()` 口令，只接受可打印 ASCII（中间可以有空格，与游戏规则一致；不接受中文、换行和制表符）、长度 1–1024（游戏自己的上限是 128）；校验不通过时候选值不会出现在响应或日志里。口令只作为 gRPC 的 `authorization: Bearer …` 元数据发送给 `127.0.0.1:<port>`。
- 若仍显示 `unauthorized`：确认使用的是游戏里**当前**口令（重新生成会立即作废旧口令），在面板重新保存即可，无需重启。
- `sc_status` 只显示是否已配置和来源（`env` / `memory` / `credentials:file` 等），不显示值。

## 5. 启用后检查

1. DSH 插件列表出现中文标题「星际公民遥测」及说明与图标。
2. DSH 左侧边栏出现「SC 遥测」入口；点击后在主区域打开 6 页 MFD 风格只读面板（底部 `< / >` 箭头切换：`飞行` / `系统` / `武备` / `角色` / `趋势` / `设置 / 调试`）。游戏在菜单或未运行时，面板仍会加载出页头与底栏，状态显示「等待游戏」或「未配置口令」。
3. 切到 **设置 / 调试** 页（或点 `unauthorized` 横幅上的跳转按钮）→ **游戏遥测口令**：粘贴当前口令 → 保存口令。若可用 DSH 凭据服务，期望提示「已保存到 DSH 凭据，插件已立即重新连接」，来源显示「DSH 凭据」（否则仅内存保存并提示重启后需重填）。若游戏正在运行且口令正确，几秒内状态变为「实时」并显示数据。
4. 在会话里调用 `sc_status`：游戏运行时应为 `live`；游戏在菜单时应为 `connecting`/`waiting`。
5. 调用 `sc_live`：返回中文舰况摘要；可选 `sections` 为 `pilot` / `ship` / `systems` / `weapons` / `account` / `debug`。如需查看游戏会话与调试信息，在 **设置 / 调试** 页手动展开并开启调试显示（同时需在游戏内开启 “Game Telemetry Debug Info”，默认折叠且关闭）。
6. 如需录制，让助手调用 `sc_record`（`action=start`，可带安全 ASCII 或中文标签）开始本地录制，数秒后 `action=stop`；`action=list` 取 id，再 `sc_recap` 生成复盘。
7. 在游戏里切换座位或舰船：活动告警与趋势清空；退出游戏：面板切到等待/过期。

## 6. 停用与卸载

- 停用：DSH 插件列表关闭「星际公民遥测」；或在 DSH 会话用 `plugin_manager` 的 `set_plugin`（`enabled: false`）。
- 卸载：插件列表移除该 bundle，或 `plugin_manager` 的 `remove_bundle`（目标 `@local/dsh-sc-telemetry`）。
- 卸载后插件不再连接，定时器与 gRPC 流随 context 释放；已写入的录制文件仍在 `<DSH_HOME>/sc-telemetry/recordings/`，需要时手动删除。
- 口令：在面板点「清除已存口令」（等价于 `ctx.credentials.unset('SC_TELEMETRY_PASSPHRASE')`，并清除仅本次运行的内存口令）；也可以在 DSH 凭据界面移除该引用。若设置了环境变量，停用插件后从环境移除。

## 7. 配置项（位于 `cordis.patch.yml` 的 `config`）

| 键 | 默认 | 说明 |
|---|---|---|
| `port` | `2942` | 本机 SC 遥测端口；只接受 1–65535 的整数；主机地址固定 `127.0.0.1`，不可配 |
| `historyMinutes` | `15` | 内存趋势窗口（1–60 分钟，取整与夹取） |
| `alerts.fuelLowPct` | `15` | 氢燃料告警阈值（%） |
| `alerts.shieldLowPct` | `25` | 护盾告警阈值（%） |
| `alerts.highG` | `8` | G 值告警阈值 |
| `alerts.altitudeLowM` | `300` | 低空下降且起落架未收起时的雷达高度阈值（m） |
| `dataDir` | 省略 | 录制根目录；省略时为 `<DSH_HOME>/sc-telemetry`（`DSH_HOME` 未设时 `~/.dsh/sc-telemetry`） |

插件不提供 host、URL、上传地址、代理、动作开关、自动录制或云端同步选项。

## 8. 重建客户端包

`client.js` 是生成产物，不要手改。如修改了 `src/client-main.js`、`src/client-helpers.js`、`src/client.css` 或 `locale/*.json`，请在插件目录运行：

```powershell
node scripts/build-client.mjs
```
