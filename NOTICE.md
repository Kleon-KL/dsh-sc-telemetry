# NOTICE / 第三方来源

## dsh-sc-telemetry

MIT License. Copyright (c) 2026 dsh-sc-telemetry contributors.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Field map provenance

`src/codec.js` encodes protobuf field numbers, wire types, enum names and the `TelemetryStream`/`GameTelemetryService` method name as reconstructed and published by the community project **Wild-Knight-Squadron/sc-telemetry** (`src/sc_telemetry/wire.py`, MIT licensed; https://github.com/Wild-Knight-Squadron/sc-telemetry). Only declarative schema facts were adapted; no runtime code was copied and no CIG `.proto` or descriptor is included. Field names and units are provisional; see https://pypi.org/project/sc-telemetry/.

Behavior and field-confidence notes also reference the public documentation of `ms-spown/sc-copilot-mcp` (https://github.com/ms-spown/sc-copilot-mcp) and `NoNaNelson/StarCitizenTelemetryServerExample`. No code from those repositories is included. `pinadesignjp/sc-telemetry` (GPL-3.0-or-later) was only read for capability research; none of its code, assets, sounds or data are included.

## Runtime dependency

- `@grpc/grpc-js` (Apache-2.0) — pure JavaScript gRPC client. See its package LICENSE when installed in `node_modules`.

## Trademarks

Star Citizen is a trademark of Cloud Imperium Rights LLC. DeepSeek Harness is a product of DeepSeek. This is an unofficial fan plugin, not affiliated with or endorsed by either company.

