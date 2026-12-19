# dsh-sc-telemetry

**English** | [简体中文](README.zh-CN.md)

A **read-only DeepSeek Harness (DSH) plugin** for Star Citizen's local telemetry: live lookup tools, a read-only sidebar panel, alerts, and optional local recording with flight recaps. **It connects only to `127.0.0.1:2942` and keeps all data on this machine. It provides no game input, macros or automation, and no upload, squad or org telemetry aggregation or relay.**

Unofficial project, not affiliated with Cloud Imperium Games or Roberts Space Industries. The game's telemetry interface is undocumented and may change or break after game updates.

> **Read before use:** see the [disclaimer, risks and responsibilities](docs/DISCLAIMER.md). It does not replace your own review of the current Terms of Service, Rules of Conduct, your organization's policies and applicable law.

> **Language note:** the sidebar panel is available in English and Chinese. Text returned by the tools (`sc_status`, `sc_live`, `sc_alerts`, `sc_recap`) is currently Chinese only. The documents in `docs/` are written in Chinese; [docs/COMPLIANCE.md](docs/COMPLIANCE.md) ends with an English summary.

## Features

| Capability | Entry point |
|---|---|
| Connection diagnostics | Tool `sc_status`: connection state and reason, frame rate, whether a passphrase is configured (value never shown), whether recording is on, number of active alerts |
| Passphrase setup | Panel "game telemetry passphrase" form: paste the current passphrase, then save it to DSH credentials (default, takes effect immediately) or keep it in memory for this run only. You can also clear a saved passphrase. The value is never displayed or logged |
| Live readouts | Tool `sc_live`: summary by default; optional `sections`: `pilot` / `ship` / `systems` / `weapons` / `account`; includes data age and stale markers |
| Alerts | Tool `sc_alerts` plus the panel alert bar: hydrogen fuel, shields, hit warning light, G-load, low-altitude descent with landing gear up. 0.5 s debounce, hysteresis on clear, reset on stream loss or seat change |
| Local recording (opt-in) | Tool `sc_record`: `start` / `stop` / `list`; writes gzip JSONL to `<DSH_HOME>/sc-telemetry/recordings/` |
| Flight recap | Tool `sc_recap`: duration, samples, speed/G/altitude ranges, minimum shield/hull/fuel, warning-light and alert timeline. No position, target or kill statistics |
| Live panel | DSH left sidebar "SC telemetry": ship name and master mode, speed/altitude/radar altitude/vertical speed/G, hydrogen and quantum fuel, shields per face, hull, power, IFCS, warning lights, character status, 15-minute trends |

## What it does not do

- **No game control of any kind:** no combat or non-combat actions (it never calls `TriggerGameAction` / `ListTriggerableActions`), no keyboard or mouse simulation, no macros, no automated flight, aiming, firing, countermeasures or landing gear. It does not read game memory, inject code or bypass anti-cheat.
- **Zero upload:** no cloud sync, upload, relay, teammate/org telemetry aggregation or remote access. The only network peer is the loopback address `127.0.0.1`. The panel API runs on DSH's existing local web server: no new port, no CORS. The data endpoints (`/snapshot`, `/history`) are read-only GET/HEAD. The only write is the same-origin passphrase form (`POST /api/sc-telemetry/credential`), which stores the passphrase you enter in the DSH credential service or in process memory. It does not write to the game, start recording, or write the passphrase to plugin config, logs or responses.
- **No recording without consent:** `sc_record start` is called only when the user explicitly asks. Recordings contain no passphrase, wallet balance, raw protobuf or unknown fields.
- **Undocumented interface risk:** field definitions come from community reverse engineering and may break after game updates. Position, orientation, targets and kills/deaths are outside the data this plugin uses.

See [docs/COMPLIANCE.md](docs/COMPLIANCE.md) and [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for details.

## Installation and configuration

See [docs/INSTALL.md](docs/INSTALL.md): installing dependencies, adding the plugin to DSH, passphrase setup (panel form, DSH credentials or the `SC_TELEMETRY_PASSPHRASE` environment variable), config options, post-install checks and uninstalling.

## Build and layout

```powershell
cd <plugin directory>
npm install --omit=dev --ignore-scripts
node --check index.js; node --check client.js
node scripts/build-client.mjs      # rebuild client.js after editing src/client-main.js / src/client-helpers.js / src/client.css / locale/*.json
```

- `index.js`: host entry. Registers 5 tools; registers the API routes `/api/sc-telemetry/snapshot`, `/history` and `POST /credential` via `ctx.inject(['webServer'])`; reads the passphrase and subscribes to credential updates via `ctx.inject(['credentials'])`
- `src/passphrase.js`: passphrase validation, environment-variable fallback, saving/clearing DSH credentials, value-free status
- `src/codec.js`: protobuf wire decoding based on the community field map (unknown fields are dropped)
- `src/normalize.js`: snapshot normalization and the redacted `publicSnapshot` view
- `src/service.js`: sole owner of the gRPC stream, connection state machine, backoff reconnects and module wiring
- `src/alerts.js`: alert rules and state tracking; `src/sampler.js`: in-memory trend history; `src/recorder.js`: local recording and recap statistics
- `src/host.js` + `src/format.js`: DSH tool definitions and Chinese text rendering
- `src/server.js`: HTTP routes on DSH's local `webServer`
- `src/client-main.js`, `src/client-helpers.js`, `src/client.css`, `locale/*.json` → built into `client.js` by `scripts/build-client.mjs`

## License and provenance

MIT (see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md)). Field numbers and wire format follow the MIT-licensed `wire.py` from `Wild-Knight-Squadron/sc-telemetry`; none of its runtime code was copied, and no GPL-licensed code is used. The only runtime dependency is `@grpc/grpc-js` (Apache-2.0).
