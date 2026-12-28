# NOTICE / 第三方来源

## dsh-sc-telemetry

MIT License. Copyright (c) 2026 dsh-sc-telemetry contributors.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Field map provenance

`src/codec.js` encodes protobuf field numbers, wire types, enum names and the `TelemetryStream`/`GameTelemetryService` method name aligned with the official **Star Citizen 5.0 Telemetry SDK schema** (https://developers.robertsspaceindustries.com/, read-only subset). No CIG `.proto` file or generated stub is included. Earlier prototypes referenced the community project **Wild-Knight-Squadron/sc-telemetry** (`src/sc_telemetry/wire.py`, MIT licensed; https://github.com/Wild-Knight-Squadron/sc-telemetry).

Since Star Citizen 5.0, CIG has officially published a Telemetry API/SDK (https://developers.robertsspaceindustries.com/) and the StarDeck plugin; the official announcement (https://robertsspaceindustries.com/en/comm-link/transmission/21500-Introducing-Telemetry-StarDeck) describes both live-state reading and player-triggered in-game actions (combat actions excluded). This plugin intentionally implements only the read side and calls neither `TriggerGameAction` nor `ListTriggerableActions`. Location and contract fields exist in the official API but are not yet read by this plugin. Actor events are decoded for their type only and used to clear seat and ship state on leave-seat or death; they are not shown, recorded or counted. `GameDebugInfo` is collapsed and off by default in the panel and stripped from recordings.

Behavior and field-confidence notes also reference the public documentation of `ms-spown/sc-copilot-mcp` (https://github.com/ms-spown/sc-copilot-mcp) and `NoNaNelson/StarCitizenTelemetryServerExample`. No code from those repositories is included. `pinadesignjp/sc-telemetry` (GPL-3.0-or-later) was only read for capability research; none of its code, assets, sounds or data are included.

## Runtime dependency

None (zero third-party runtime dependencies). The loopback-only read-only gRPC client (`src/grpc-client.js`) uses Node.js built-in modules (`node:http2`, `node:events`, `node:zlib`).

## Trademarks

Star Citizen is a trademark of Cloud Imperium Rights LLC. DeepSeek Harness is a product of DeepSeek. This is an unofficial fan plugin, not affiliated with or endorsed by either company.

