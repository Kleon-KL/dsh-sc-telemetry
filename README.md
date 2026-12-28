# dsh-sc-telemetry

**English** | [简体中文](README.zh-CN.md)

A **read-only DeepSeek Harness (DSH) plugin** for Star Citizen's local telemetry: live lookup tools, a read-only sidebar panel, alerts, and optional local recording with flight recaps. **It connects only to `127.0.0.1:2942` and keeps all data on this machine. It provides no game input, macros or automation, and no upload, squad or org telemetry aggregation or relay.**

Unofficial project, not affiliated with or endorsed by Cloud Imperium Games or Roberts Space Industries. Since Star Citizen 5.0, CIG has officially released the Telemetry API, SDK and the StarDeck plugin; see the [official announcement](https://robertsspaceindustries.com/en/comm-link/transmission/21500-Introducing-Telemetry-StarDeck) and [developers.robertsspaceindustries.com](https://developers.robertsspaceindustries.com/). This plugin implements a read-only subset aligned with the official Star Citizen 5.0 Telemetry SDK schema (no `.proto` or generated stubs shipped); game updates may still change schemas or break fields.

> **Read before use:** see the [disclaimer, risks and responsibilities](docs/DISCLAIMER.md). It does not replace your own review of the current Terms of Service, Rules of Conduct, your organization's policies and applicable law.

> **Language note:** the sidebar panel is available in English and Chinese. Text returned by the tools (`sc_status`, `sc_live`, `sc_alerts`, `sc_recap`) is currently Chinese only. The documents in `docs/` are written in Chinese; [docs/COMPLIANCE.md](docs/COMPLIANCE.md) ends with an English summary.

## Features

| Capability | Entry point |
|---|---|
| Connection diagnostics | Tool `sc_status`: connection state and reason (a missing passphrase is reported separately from a rejected one), frame rate, whether a passphrase is configured (value never shown), whether recording is on or has failed, number of active alerts |
| Passphrase setup | Form on the panel's "Config / Debug" MFD page (quick-jump button on the unauthorized banner): paste the current passphrase, then save it to DSH credentials (default) or keep it in memory for this run only (still works when no writable credential store is available). Printable ASCII with inner spaces is accepted, matching the game's rule. Saving a changed passphrase immediately reconnects even when already `live`. You can also clear a saved passphrase. The value is never displayed or logged |
| Live readouts | Tool `sc_live`: summary by default; optional `sections`: `pilot` / `ship` / `systems` / `weapons` / `account` / `debug`; `ship` includes NAV-only quantum travel; `pilot` includes seat `operator_mode`; includes data age and stale markers |
| Alerts | Tool `sc_alerts` plus the panel alert bar: hydrogen fuel, shields, hit warning light, G-load, low-altitude descent with landing gear up. 0.5 s debounce, hysteresis on clear, reset on stream loss, stale ship data or seat/ship change (distinguishing same-model ship swaps) |
| Local recording (opt-in) | Tool `sc_record`: `start` / `stop` / `list` (labels accept safe ASCII and Chinese characters); writes gzip JSONL to `<DSH_HOME>/sc-telemetry/recordings/`, flushed every 5 s; write failures are reported |
| Flight recap | Tool `sc_recap`: duration, samples, speed/G/altitude ranges, minimum shield/hull/fuel, hydrogen fuel used, warning-light and alert timeline. Resolves Chinese labels, streams gzip in a single pass with accurate truncation reporting, and refuses recapping an actively recording file. No position, target or kill statistics |
| Live panel | DSH left sidebar "SC telemetry": MFD cockpit-style layout with 6 pages (`Flight` / `Systems` / `Weapons` / `Pilot` / `Trends` / `Config / Debug`) and bottom `< / >` navigation; the layout switches between a split dashboard, two columns and tiles based on panel width (`@container`). Includes a heading tape, altitude scale, 270° G-load arc with a mini trend line, hydrogen/quantum LED matrices, segmented shield/hull/boost LEDs, a 9-item power dot grid, 4 vitals rings, an illustrative pulse waveform paced by the real heart rate (labelled as not ECG data) and a 2×2 environment block. NAV-only quantum travel, weapons with DECOY/NOISE, manufacturer/transformation/doors, seat `operator_mode`, the passphrase form and the collapsed, off-by-default `GameFrame` / `GameDebugInfo` section (fetched with `?debug=1` only when manually enabled) are kept |

## What it does not do

- **No game control of any kind:** no combat or non-combat actions (it never calls `TriggerGameAction` / `ListTriggerableActions`), no keyboard or mouse simulation, no macros, no automated flight, aiming, firing, countermeasures or landing gear. It does not read game memory, inject code or bypass anti-cheat.
- **Zero upload:** no cloud sync, upload, relay, teammate/org telemetry aggregation or remote access. The only network peer is the loopback address `127.0.0.1`. The panel API runs on DSH's existing local web server: no new port, no CORS. The data endpoints (`/snapshot`, `/history`) are read-only GET/HEAD. The only write is the same-origin passphrase form (`POST /api/sc-telemetry/credential`), which stores the passphrase you enter in the DSH credential service or in process memory. It does not write to the game, start recording, or write the passphrase to plugin config, logs or responses.
- **No recording without consent:** `sc_record start` is called only when the user explicitly asks. Recordings contain no passphrase, wallet balance, `game.debug`/shard info, raw protobuf or unknown fields. Default `/snapshot` responses also omit `game.debug` and shard info unless `?debug=1` is requested when debug display is manually enabled in the panel.
- **Relationship to the official API:** the official Telemetry API has a read side (live game state) and a write side (`TriggerGameAction` — sends the same in-game actions a player triggers with a key; CIG says combat actions are excluded). StarDeck, made with Elgato and Corsair, uses that write side for player-initiated Stream Deck input. This plugin implements **only the read side** aligned with the official Star Citizen 5.0 Telemetry SDK schema (no `.proto` or generated stubs shipped), and never calls `TriggerGameAction`/`ListTriggerableActions`; the official write channel is not a licence for automation (the RSI Terms of Service prohibit auto/macro/cheat utilities). Location and contract fields exist in the official API but are not yet read by this plugin; actor events are decoded for their type only, to clear seat and ship state on leave-seat or death; free 3D coordinates, targets, and hit/kill statistics are not provided by the interface.

See [docs/COMPLIANCE.md](docs/COMPLIANCE.md) and [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for details.

## Installation and configuration

The plugin has **no third-party runtime dependencies**: its gRPC client is built on Node.js's built-in `node:http2` (`src/grpc-client.js`). Clone the repository (or download a Release `.tgz`) and add the folder to DSH; no `npm install` or build-script approval is needed.

Supported DSH versions: `0.3.0-rc.4` and later 0.3.x, and `0.4.0-rc.1` and later 0.4.x. Tested on the web client with a mock game; the DSH desktop window and a live game session have not been verified. v0.2.1 and earlier still depended on `@grpc/grpc-js`; for those versions use the prebuilt `.tgz` attached to their [GitHub Release](https://github.com/Kleon-KL/dsh-sc-telemetry/releases).

See [docs/INSTALL.md](docs/INSTALL.md): getting the plugin folder, adding the plugin to DSH, passphrase setup (panel form, DSH credentials or the `SC_TELEMETRY_PASSPHRASE` environment variable), config options, post-install checks and uninstalling.

Version history (in Chinese): [docs/CHANGELOG.md](docs/CHANGELOG.md).

## Build and layout

```powershell
cd <plugin directory>
node --check index.js; node --check client.js; node --check src/grpc-client.js
node scripts/build-client.mjs      # rebuild client.js after editing src/client-main.js / src/client-helpers.js / src/client.css / locale/*.json
```

- `index.js`: host entry. Registers 5 tools; registers the API routes `/api/sc-telemetry/snapshot`, `/history` and `POST /credential` via `ctx.inject(['webServer'])`; reads the passphrase and subscribes to credential updates via `ctx.inject(['credentials'])`
- `src/passphrase.js`: passphrase validation, environment-variable fallback, saving/clearing DSH credentials, value-free status
- `src/codec.js`: protobuf wire decoding aligned with the official Star Citizen 5.0 Telemetry SDK schema (read-only subset; no `.proto` or generated stubs shipped; unmapped fields are dropped)
- `src/normalize.js`: snapshot normalization, redacted `publicSnapshot` view (strips `account` and `game.debug`), and in-memory seat-instance identity for ship-swap detection
- `src/grpc-client.js`: minimal read-only gRPC server-stream client on Node's built-in `node:http2`, restricted to `127.0.0.1`
- `src/service.js`: sole owner of the gRPC stream, connection state machine, backoff reconnects and module wiring
- `src/alerts.js`: alert rules and state tracking; `src/sampler.js`: in-memory trend history; `src/recorder.js`: local recording and recap statistics
- `src/host.js` + `src/format.js`: DSH tool definitions and Chinese text rendering
- `src/server.js`: HTTP routes on DSH's local `webServer`
- `src/client-main.js`, `src/client-helpers.js`, `src/client.css`, `locale/*.json` → built into `client.js` by `scripts/build-client.mjs`

## License and provenance

MIT (see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md)). Field numbers, wire types and enum names in `src/codec.js` align with the official Star Citizen 5.0 Telemetry SDK schema (read-only subset; no CIG `.proto` or generated stubs shipped). Earlier prototypes referenced the MIT-licensed `wire.py` from `Wild-Knight-Squadron/sc-telemetry`; none of its runtime code was copied, and no GPL-licensed code is used. There are no third-party runtime dependencies.
