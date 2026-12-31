# dsh-sc-telemetry

[English](README.md) | **简体中文**

在 **DeepSeek Harness（DSH）** 中查看 Star Citizen 的实时舰况、角色状态和告警，也可以在本机录制飞行，结束后生成复盘。插件只读取游戏遥测，不发送游戏输入，不提供宏或自动操作。

本项目为非官方插件，与 Cloud Imperium Games、Roberts Space Industries 无关联。使用前请阅读[风险提示](docs/DISCLAIMER.md)和[数据与隐私说明](docs/COMPLIANCE.md)。

## 快速开始

支持 DSH 0.3.x（从 `0.3.0-rc.4` 起）和 0.4.x（从 `0.4.0-rc.1` 起），需要 Node.js 20 或更高版本。无需运行 `npm install`。

1. 下载并解压[最新 Release](https://github.com/Kleon-KL/dsh-sc-telemetry/releases/latest) 中的 `.tgz` 附件，或克隆本仓库。在 DSH 的 **Plugins → Add plugin** 中选择含 `package.json` 的目录，按提示重载。
2. 在游戏的 **Options → Comms, FOIP, VR & Head Tracking** 中，将 **Local Services Access** 保持为 **Local Only**，开启 **Game Telemetry**。无需开启 **Game Telemetry Actions**。
3. 打开 DSH 侧边栏的 **SC 遥测 → 设置 / 调试**，粘贴游戏中的 **Game Telemetry Passphrase** 并保存。**不要把口令发到聊天里。**
4. 面板显示「实时」或 `sc_status` 返回 `live`，即表示正在接收遥测。主菜单或加载时也可能是 `live`；进入驾驶座后再查看舰况。

[详细安装、口令配置与卸载](docs/INSTALL.md) · [字段说明与常见问题](docs/LIMITATIONS.md)

## 面板与工具

中英文面板提供飞行、系统、武备、角色、趋势和设置 / 调试六页。角色页波形根据游戏角色心率绘制，并非真实心电数据。以下工具用中文返回结果。

| 工具 | 用途 |
|---|---|
| `sc_status` | 检查连接、遥测帧率、口令配置和录制状态。 |
| `sc_live` | 默认返回舰况摘要。查看余额或调试信息时，需在 `sections` 中指定 `account` 或 `debug`。 |
| `sc_alerts` | 查看燃料、护盾、受击、过载及低空下降且起落架未放下等告警。 |
| `sc_record` | 用 `start` 开始本地录制，`stop` 停止，`list` 查看录制 ID。 |
| `sc_recap` | 复盘已停止的录制：峰值与平均速度、G 值和高度范围、氢燃料累计消耗、警告灯异常采样数及最近 8 条告警变化。 |

## 数据与实测

游戏连接仅限本机（默认 `127.0.0.1:2942`）。插件不主动上传、同步或转发遥测数据。录制需手动开启，文件默认保存在 `<DSH_HOME>/sc-telemetry/recordings/`。通过助手调用工具时，结果会进入当前 DSH 会话，由 DSH 按其配置处理。

已完成 Star Citizen 实机游戏测试，测试期间插件工作正常，未发现影响插件正常使用的问题。游戏客户端自身仍可能存在异常，实际遥测数据的可用性和准确性受游戏版本及运行状态影响。

[更新日志](docs/CHANGELOG.md) · [官方 Telemetry API](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/) · [MIT 许可](LICENSE) · [第三方来源](NOTICE.md)
