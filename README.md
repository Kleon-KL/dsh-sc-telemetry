# dsh-sc-telemetry

**English** | [简体中文](README.zh-CN.md)

Monitor your Star Citizen ship, character and alerts in **DeepSeek Harness (DSH)**. Record flights locally and review them afterwards. The plugin reads game telemetry only. It sends no game input and provides no macros or automation.

This is an unofficial plugin, not affiliated with Cloud Imperium Games or Roberts Space Industries. Before use, read the [disclaimer](docs/DISCLAIMER.md) and [data and privacy notes](docs/COMPLIANCE.md#6-english-summary).

## Quick start

Requires Node.js 20 or later and DSH 0.3.x (from `0.3.0-rc.4`) or 0.4.x (from `0.4.0-rc.1`). No `npm install` is needed.

1. Extract the `.tgz` asset from the [latest release](https://github.com/Kleon-KL/dsh-sc-telemetry/releases/latest) or clone this repository. In DSH, choose **Plugins → Add plugin**, select the folder containing `package.json` and reload if prompted.
2. In Star Citizen, open **Options → Comms, FOIP, VR & Head Tracking**. Keep **Local Services Access** set to **Local Only** and enable **Game Telemetry**. Leave **Game Telemetry Actions** off.
3. In the DSH sidebar, open **SC telemetry → CONFIG / DBG**. Paste and save the game's **Game Telemetry Passphrase**. **Do not paste it into chat.**
4. **Live** in the panel or `live` in `sc_status` means telemetry is arriving. This can happen in menus or while loading. Take the pilot seat to see ship readings.

[Installation and configuration](docs/INSTALL.md) · [Fields and troubleshooting](docs/LIMITATIONS.md) (both in Chinese)

## Panel and tools

The panel is available in English and Chinese, with six pages: Flight, Systems, Weapons, Pilot, Trends and Config / Debug. The pulse waveform illustrates your character’s heart rate. It is not an ECG. Tool responses are in Chinese.

| Tool | Purpose |
|---|---|
| `sc_status` | Check the connection, telemetry frame rate, passphrase configuration and recording status. |
| `sc_live` | Get a ship summary. Include `account` or `debug` in `sections` for the balance or diagnostics. |
| `sc_alerts` | Check fuel, shields, hits, G-load and low-altitude descent with landing gear up. |
| `sc_record` | Use `start` and `stop` to record locally, or `list` to find recording IDs. |
| `sc_recap` | Review a finished recording: peak and average speed, G-load and altitude ranges, cumulative hydrogen use, warning-light sample counts and the last eight alert changes. |

## Data and testing

The game connection is restricted to loopback (default `127.0.0.1:2942`). The plugin does not upload, sync or relay telemetry. Recordings are opt-in and saved locally under `<DSH_HOME>/sc-telemetry/recordings/` by default. When the assistant calls a tool, its output enters the current DSH conversation and is handled according to your DSH settings.

Tested with a live Star Citizen game session. The plugin functioned normally during testing, with no issues observed that affected its operation. Telemetry availability and accuracy may still be affected by game-side issues or future updates.

[Changelog (Chinese)](docs/CHANGELOG.md) · [Official Telemetry API](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/) · [MIT license](LICENSE) · [Credits](NOTICE.md)
