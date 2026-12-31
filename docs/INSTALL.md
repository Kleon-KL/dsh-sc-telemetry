# 安装、配置与卸载

安装前请先阅读[风险提示](DISCLAIMER.md)和[数据与隐私说明](COMPLIANCE.md)。

## 1. 前置条件

- 在运行 DSH 的同一台电脑上安装支持 Game Telemetry 的 Star Citizen。安装插件不要求游戏正在运行，检查连接时启动游戏即可。
- DSH `0.3.0-rc.4` 及以后的 0.3.x，或 `0.4.0-rc.1` 及以后的 0.4.x（`package.json` 的 `engines.dsh` 为 `^0.3.0-rc.4 || ^0.4.0-rc.1`）。在 DSH 0.4.x 上需要插件 v0.4.0 或更新版本。
- Node.js >= 20。

打开游戏的 **Options → Comms, FOIP, VR & Head Tracking**，按下表设置：

| 游戏选项 | 建议设置 |
|---|---|
| Local Services Access | 保持 **Local Only**，只允许本机访问。 |
| Game Telemetry | 设为 **Yes**，开启遥测服务。 |
| Game Telemetry Actions | 保持关闭。插件只读取状态，不需要动作权限。 |
| Game Telemetry Debug Info | 可选。仅在需要游戏性能、网络或分片信息时开启。 |
| Game Telemetry Passphrase | 复制当前口令，在第 4 步粘贴到插件面板。不要发到聊天里或写入插件配置、仓库文件和日志。 |

遥测服务需要口令，但连接本身**不加密**。请勿将服务开放到局域网或公网。默认地址是 `127.0.0.1:2942`，可用 `Get-NetTCPConnection -LocalPort 2942 -State Listen` 检查监听情况。参见 [RSI 官方遥测设置与认证说明](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/#enable-the-service)。

## 2. 获取插件

插件**没有第三方运行时依赖**（`package.json` 的 `dependencies` 为 `{}`），只使用 Node.js 内置模块；gRPC 客户端基于 `node:http2` 实现（`src/grpc-client.js`），只连接 `127.0.0.1`。所以不需要运行 `npm install`，安装时也不会触发任何构建脚本。以下任选一种方式得到**插件目录**：

### 方式 A：从源码

克隆仓库，或在 GitHub 页面下载源码 zip 并解压。仓库根目录（含 `package.json` 的那一层）就是插件目录：

```powershell
git clone https://github.com/Kleon-KL/dsh-sc-telemetry.git $HOME\dsh-plugins\dsh-sc-telemetry
```

### 方式 B：GitHub Release 附件

从 [Release](https://github.com/Kleon-KL/dsh-sc-telemetry/releases) 下载 `dsh-sc-telemetry-<版本>.tgz`，按发布说明核对 SHA-256。以下以 v0.4.1 为例：

```powershell
$v = '0.4.1'
$dir = New-Item -ItemType Directory -Path "$HOME\dsh-plugins\dsh-sc-telemetry-$v" -ErrorAction Stop
$file = "dsh-sc-telemetry-$v.tgz"
$archive = Join-Path $dir.FullName $file
Invoke-WebRequest "https://github.com/Kleon-KL/dsh-sc-telemetry/releases/download/v$v/$file" -OutFile $archive -ErrorAction Stop
Get-FileHash -LiteralPath $archive -Algorithm SHA256
```

**确认校验值一致后**（不区分大小写），在同一 PowerShell 窗口运行以下命令。不一致请勿解压或安装。

```powershell
tar -xzf $archive -C $dir.FullName
```

解压后得到的 `package` 文件夹就是插件目录（例如 `$HOME\dsh-plugins\dsh-sc-telemetry-0.4.1\package`）。

不管用哪种方式，插件目录可以放在任何位置，但安装后不要删除或移动它。

> **v0.2.1 及更早的版本**仍依赖 `@grpc/grpc-js`。这些版本从源码安装后需要在插件目录运行 `npm install --omit=dev --ignore-scripts`，否则启动时会报 `ERR_MODULE_NOT_FOUND`；用 pnpm 11 安装依赖还会因 `protobufjs` 的 `postinstall` 脚本报 `ERR_PNPM_IGNORED_BUILDS`。这些版本建议改用方式 B，它们的 Release 附件已带好依赖。

## 3. 安装

以下二选一（`<插件绝对路径>` 是第 2 步得到的插件目录）：

- 在 DSH 会话里调用 `plugin_manager`：`action: install_bundle`，`target: <插件绝对路径>`。
- 或在 DSH 界面 **Plugins → Add plugin** 选择本地插件目录 `<插件绝对路径>`。

插件的 `cordis.patch.yml` 会插入 `dsh-sc-telemetry` 行并设置端口、历史窗口和告警阈值；其中**没有口令字段**。安装完成后按 DSH 提示重载或重启。

## 4. 口令配置

推荐直接在面板中设置。仅本次运行的内存口令优先于 DSH 凭据；没有可用凭据时，插件回退到进程环境变量。

1. **面板里保存的口令**（推荐）：打开左侧边栏「SC 遥测」→ 底部箭头切到 **设置 / 调试** 页（`unauthorized` 横幅也提供一键跳转按钮）→ **游戏遥测口令** → 粘贴从游戏里复制来的当前口令 → 点「保存口令」。
   - 默认勾选「保存到 DSH 凭据」：由 DSH 管理口令。插件不把它写进配置、日志、录制或 HTTP 响应。更换口令后，正在运行的连接会用新口令重新尝试，无需重启 DSH。**保存成功不代表游戏已接受口令。**
   - 不勾选「保存到 DSH 凭据」：本次输入只留在进程内存，面板显示「仅本次运行（内存）」。重载插件后，原有凭据或环境变量会重新生效；如果都没有，需要重新填写。
   - 「清除已存口令」：移除 DSH 中已存的口令和当前内存口令，不修改环境变量。若还配置了环境变量，插件会回退到它。面板只显示来源，不回显口令。
2. **DSH 凭据引用** `SC_TELEMETRY_PASSPHRASE`：也可通过 DSH 凭据界面或 API 手动设置。插件会订阅凭据更新；若正在使用仅本次运行的口令，则优先保留该临时值。
3. **进程环境变量** `SC_TELEMETRY_PASSPHRASE`：在启动 DSH 前设置；运行中修改环境变量需重启 DSH。若凭据服务不可写，面板会禁用持久化选项，但仍可提交仅本次运行的口令。

补充：
- Host 会 `trim()` 口令，只接受可打印 ASCII（中间可以有空格，与游戏规则一致；不接受中文、换行和制表符）、长度 1–1024（游戏自己的上限是 128）；校验不通过时候选值不会出现在响应或日志里。口令只作为 gRPC 的 `authorization: Bearer …` 元数据发送给 `127.0.0.1:<port>`。
- 若仍显示 `unauthorized`：确认使用的是游戏里**当前**口令（重新生成会立即作废旧口令），在面板重新保存即可，无需重启。
- `sc_status` 只显示是否已配置和来源（`env` / `memory` / `credentials:file` 等），不显示值。

## 5. 启用后检查

1. DSH 插件列表出现中文标题「星际公民遥测」及说明与图标。
2. 打开左侧边栏「SC 遥测」，用底部箭头切换六页面板。即使游戏未运行，也可以打开面板并设置口令。
3. 在 **设置 / 调试** 页核对口令来源。显示「未配置口令」或「口令被拒」时，按第 4 节重新设置游戏中的当前口令。
4. 调用 `sc_status`：`live` 表示插件正在持续接收游戏遥测数据，不代表角色已经进入游戏世界。主菜单和加载界面也可能显示为 `live`，此时角色、舰船及武备数据可能为空。若一直处于 `connecting` 或 `waiting`，检查游戏是否运行、遥测服务是否开启及端口是否正确。
5. 进入驾驶座后调用 `sc_live` 查看中文舰况摘要。可选 `sections` 包括 `summary`、`pilot`、`ship`、`systems`、`weapons`、`account` 和 `debug`。选择 `debug` 可查看会话状态，额外的性能和分片信息需要在游戏内开启 **Game Telemetry Debug Info**。工具结果会进入 DSH 会话；也可在面板「设置 / 调试」页单独开启调试显示。
6. 如需录制，让助手调用 `sc_record`（`action=start`，可带安全 ASCII 或中文标签）开始本地录制，数秒后 `action=stop`；`action=list` 取 id，再 `sc_recap` 生成复盘。
7. 在游戏里切换座位或舰船：活动告警与趋势清空；退出游戏：面板切到等待/过期。

## 6. 停用与卸载

- 停用：DSH 插件列表关闭「星际公民遥测」；或在 DSH 会话用 `plugin_manager` 的 `set_plugin`（`enabled: false`）。
- 卸载：插件列表移除该 bundle，或 `plugin_manager` 的 `remove_bundle`（目标 `@local/dsh-sc-telemetry`）。
- 卸载后插件不再连接；录制文件仍保留在 `<dataDir>/recordings/`（默认 `<DSH_HOME>/sc-telemetry/recordings/`），需要时手动删除。
- 如需清除口令，请在卸载前点面板上的「清除已存口令」，或在 DSH 凭据界面移除该引用。若设置过环境变量，还需单独移除。

## 7. 配置项（位于 `cordis.patch.yml` 的 `config`）

| 键 | 默认 | 说明 |
|---|---|---|
| `port` | `2942` | 本机 SC 遥测端口；只接受 1–65535 的整数；主机地址固定 `127.0.0.1`，不可配 |
| `historyMinutes` | `15` | 内存趋势窗口（1–60 分钟，取整与夹取） |
| `alerts.fuelLowPct` | `15` | 氢燃料告警阈值（%） |
| `alerts.shieldLowPct` | `25` | 护盾告警阈值（%） |
| `alerts.highG` | `8` | G 值告警阈值 |
| `alerts.altitudeLowM` | `300` | 低空下降且起落架未放下时的雷达高度阈值（m）。已放下或正在放下时不触发。 |
| `dataDir` | 省略 | 录制根目录；省略时为 `<DSH_HOME>/sc-telemetry`（`DSH_HOME` 未设时 `~/.dsh/sc-telemetry`） |

插件不提供 host、URL、上传地址、代理、动作开关、自动录制或云端同步选项。

## 8. 重建客户端包

`client.js` 是生成产物，不要手改。仅开发时需要重建，请使用源码仓库（Release 附件不含构建脚本）。修改 `src/client-main.js`、`src/client-helpers.js`、`src/client.css` 或 `locale/*.json` 后，在仓库根目录运行：

```powershell
node scripts/build-client.mjs
```
