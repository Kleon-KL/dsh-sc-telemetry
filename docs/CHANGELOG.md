# 更新日志（CHANGELOG）

记录 `dsh-sc-telemetry` 的功能、修复与文档变更。条目中提到的 `test/` 与 `scripts/audit-boundaries.mjs` 只在开发环境中使用，不随本仓库发布。

- **v0.2.0**：包含下方「文档事实更新」与第四、五、六轮的全部改动。
- **v0.1.0**：包含第三轮及更早的改动。

## 2026-12-20（第六轮：全面审查后的 10 项 Bug 修复与 5 项测试/审计加固）

### Bug 修复
- **【P0】修复系统页白屏崩溃**（`src/client-helpers.js`、`src/client-main.js`）：`lightsOf()` 补齐 `label: k.toUpperCase()`，且 `SystemsPage` 改为 `String(l.label || l.key || '').toUpperCase()`。
- **【P1】子帧按域合并与武器帧守卫**（`src/service.js`）：守卫补上 `!decoded.weapons`；`_onFrame` 改为按 `actor` / `vehicle` / `weapons` / `game` / `events` 合并到 `this._merged`，并在 `FRONT_END`/`LOADING`、非就座步行、`ACTOR_LEAVE_SEAT`/`ACTOR_DEAD` 时显式清理旧舰船/武器数据，防止心跳帧抹空舰况或误清告警。
- **【P1】中文录制标签无法复盘**（`src/recorder.js`）：`resolveId()` 正则放行 `\u4e00-\u9fff`，与 `safeLabel()` 和工具文档一致。
- **【P1】`live` 状态换口令不重连且旧口令脱敏失效**（`src/service.js`）：`setPassphrase()` 在任何非空值变更时（包括 `live`）取消旧流并用新口令重连；`scrub()` 支持多口令参数，`_start()` 捕获 `callSecret` 确保旧流报错同时脱敏新旧口令。
- **【P1】无 `credentials` 服务时锁死内存口令表单**（`src/client-main.js`、`locale/*.json`）：当 `canSave === false` 时取消勾选并禁用持久化复选框，但保留保存按钮可提交（`remember: false` 仅内存保存），并同步更新说明文案。
- **【隐私边界】`/snapshot` 按需返回 `game.debug`**（`src/server.js`、`src/client-main.js`）：默认 `GET /api/sc-telemetry/snapshot` 不再返回 `game.debug` / `shardId` / `shardName`；仅在面板开启调试显示时请求 `?debug=1`（开启即刻刷新）。
- **【录制与复盘】流式解压、准确截断检测与并发防护**（`src/recorder.js`）：
  - `streamRecordLines()` 单趟流式 `createReadStream().pipe(createGunzip())` + 512MB 解压上限 + `createRecapAccumulator()` O(1) 内存聚合，避免同步 `gunzipSync` 撑爆主线程。
  - 精确记录 `gunzipError || limitExceeded || skippedLines > 0` 为 `truncated`，修复换行边界截断误报 `truncated: false`。
  - 录制进行中调用 `sc_recap` 返回 `{ ok: false, code: 'recording-active' }`（不再静默输出 0 采样）。
  - 增加 `_starting` 锁消除 `start()` 并发竞态（TOCTOU）。
  - `usedHydrogenPp` 改为累加同船正向燃油下降，修复重生/加油后出现负消耗的问题。
- **【换船识别】保留原始实体 ID 计算 `ownerKey`**（`src/normalize.js`、`src/alerts.js`）：`pilot` 上挂载不可枚举符号 `SEAT_RAW` 保留完整 `seatName` 实例 ID（不进入 JSON/UI/录制），`alerts.js` 复用 `normalize.ownerKey`，区分同型号换船。
- **【数值清洗与默认值】**（`src/codec.js`、`src/normalize.js`、`src/format.js`）：新增 `opti32`/`optu32`，将 `heartRate`/`intoxicationLevel`/`quantumFuel`/`altitude`/`health`/`presetIndex` 设为可选避免省略字段变假 0；`intoxicationLevel === 0`（清醒）不再污染 `unverified[]`；`format.js` 移除 `(x ?? 0)` 二次伪造 0 的回退。
- **【HTTP 与 UI 细节】**（`src/server.js`、`src/client-main.js`）：超 8192 字节请求体立即 `req.destroy()` 并返回 `413 too-large`；`PilotPage` 补传副标题（气压「原始标度」、饱食/水分提示）；修复调试区暂停菜单标签误写；趋势页首次轮询即拉取 `/history` 并处理非 2xx 错误；接口不可达时显示错误占位并清空过期告警；`FlightPage`/`SystemsPage` 改为按需调用纯函数，不再白跑 `buildShipView()`。

### 测试与审计加固
- 新增纯 JS 虚拟树渲染夹具 `test/helpers/render-client.js`（零外部依赖），`test/client-bundle.test.mjs` 实测渲染全部 6 个 MFD 页 + 2 个系统子标签 + NAV/SCM + 内存口令表单 + API 错误态，并增加全量中英文词典对称校验和 `t('...')` 静态 key 校验。
- 修复 `test/recorder-client.test.mjs` 截断复盘伪通过断言，新增中文标签闭环、录制中复盘拒绝、并发 `start` 与 `usedHydrogenPp` 单测。
- `test/service-host.test.mjs` / `test/host-entry.test.mjs` / `test/codec-normalize.test.mjs` 新增子帧交错合并、同型号换船、`live` 换口令重连与双口令脱敏、默认 `/snapshot` 禁露分片 vs `?debug=1`、`413 too-large`、可选字段 `null` 与 `format` 不伪造 0 测试。
- 加固 `scripts/audit-boundaries.mjs`：单趟词法剥离 `/* */` 与 `//` 注释（保留字符串）、不依赖属性顺序全量校验 `h('input', ...)` 总数与类型、校验 `?debug=1` fetch 目标。

### 验证
- `node scripts/build-client.mjs` 重建 `client.js`（104,269 字符）
- `npm test`：6 个测试文件 **53 / 53** 全过
- `node scripts/audit-boundaries.mjs`：`AUDIT PASSED`

---

## 2026-12-20（第五轮：参照 Star Citizen 4.0 原版 MFD 布局重做面板）

### 界面与布局改进
- 参照用户提供的铁砧航天风格 MFD/HUD 实拍参考图重构**布局语言**（颜色仍沿用 DSH `--dsw-alias-*` 主题令牌以兼容明暗主题）：
  - **统一 MFD 屏框与底栏**：去除浮动圆角卡片感，改用 0–2px 锐利直角、细微扫描线质感与右侧竖向滚动条；底栏重做为贴边三段式 `[ < ] | 实心反色居中大标题 | [ > ]`（SVG 尖括号箭头 + 页码）。
  - **飞行页 HUD 集群**：左侧 `[ SCM/NAV ]` 主模式徽标 + 操作模式 + 武器竖条 pips；中间带刻度与实时指针的双翼 `VEL` 速度标尺 SVG；右侧大号 `M/S` 与 `G` 数值；下方紧跟 `HDG / ALT / R-ALT / V-SPD / ATMO` 紧凑数值条；燃料/加力区改用带刻度（低量程标红）的楔形渐变 SVG 仪表（`H2` / `QT` / `AFT`）；底部新增实心反色状态指示块（`LAND | GEAR | VTOL | XFORM | DOORS | LOCK | CPLD | GSAF | CRZ | SLIM`）。
  - **系统页顶部子标签**：新增 `[ 自检护盾 | 供电 / IFCS ]` 顶部分段标签页。
    - 「自检护盾」：左上角实心护盾 % / 描边船体 % 堆叠数字块，中间俯视飞船线框轮廓 + 四面/前后/全向护盾弧形 SVG 示意图，下方 10 格警告灯矩阵。
    - 「供电 / IFCS」：点线分隔列表，`▸` 三角前缀 + 右侧只读矩形滑块指示器（`<span>`，无 `<input>`）。
  - **武备页**：预设名与武器 pips 配右上堆叠 `DECOY / NOISE` 计数器，武器条目改用点线列表 + 实心状态块（`PWR` / `RDY`）。
  - **角色 / 趋势 / 设置页**：统一为 MFD 点线数据行、带水平参考网格线的趋势折线与直角屏框样式；`GameFrame` / `GameDebugInfo` 仍保持默认折叠且关闭。

### 验证
- `node scripts/build-client.mjs` 重建 `client.js`
- `npm test`：6 个测试文件 47 项全过（新增 `shieldSchematicOf`、`flightIndicatorsOf`、`rampFillWidth` 单测与新词条校验）
- `node scripts/audit-boundaries.mjs`：`AUDIT PASSED`

---

## 2026-12-20（第四轮：官方 SDK schema、MFD 改版与新增字段）

### 新增功能
- **量子航行状态（`VehicleState.quantum_travel`）**：
  - 解码与归一化 `state`（`OFF` / `IDLE` / `ALIGNING` / `TRAVELING` / `COOLDOWN`）、`spool_ratio`、`calibration_ratio`、`destination`（`display_name` + `id`）、可选 `eta_seconds`、`remaining_distance_m`。
  - **仅在 NAV（`NAVIGATION`）模式下显示**；SCM / STEALTH 或未知模式下不展示。
  - 工具 `sc_live(sections=['ship'])` 与面板「飞行」页同步支持。
- **游戏会话与调试信息（`GameFrame` / `GameDebugInfo`）**：
  - 解码与归一化 `state`（`FRONT_END` / `LOADING` / `IN_GAME`）、`menu_open`、`game_mode` 及可选 `debug`（客户端 FPS/帧时间/主线程/渲染线程/GPU/显存、服务器 FPS/最短最长帧/卡顿计数、网络 ping/丢包/上下行比特率、宇宙时间、`shard_id` / `shard_name`）。
  - **默认在面板中折叠且默认关闭**（需用户手动展开并点击「开启显示」，且游戏内也需开启 “Game Telemetry Debug Info”）。
  - `publicSnapshot()` 剥离 `game.debug`（录制与默认 `sc_live` 不含分片和调试信息）；工具端仅在 `sc_live(sections=['debug'])` 时返回。
- **角色座位操作模式（`ActorState.operator_mode`）**：
  - 解码与归一化 `INACTIVE` / `FLIGHT` / `COMBAT` / `TURRET` / `MISSILE` / `SCANNING` / `MINING` / `QUANTUM_NAVIGATION` / `REFUEL` / `SALVAGE`（字段 10 保留未用）。
  - 面板「角色」页与 `sc_live(sections=['pilot'])` 同步显示。

### 修复与改进
- **武备 MFD 页面**：面板新增独立「武备」页，展示预设名/编号、武器列表（通电 / 可发射 / 预设内）、诱饵（DECOY）与噪声（NOISE）只读计数。
- **补全舰船展示字段**：面板补充展示 `manufacturer`（制造商）、`transformation`（变形阶段）、`doors`（开/锁）、`heading`（航向与罗盘方位）、`atmosphericDensity`（大气密度）。
- **现代 MFD 风格与分页滚动修复**：
  - 面板改为参照 Star Citizen 3.24.2 / 4.0+ Building Blocks 风格的 MFD 布局（锐利几何边框、大写标签、等宽数值、NAV/SCM 状态徽标、矢量进度条）。
  - 新增 6 页切换（`飞行` / `系统` / `武备` / `角色` / `趋势` / `设置 / 调试`），底部固定 `◀` 左右箭头、当前页名、指示点与页码。
  - 修复面板无法滚动问题：主内容区 `.sct-mfdBody` 改为 `flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain`，顶栏与底栏固定不随内容滚出视口。
- **字段来源与表述更新**：
  - `src/codec.js` 标注并对齐 Star Citizen 5.0 官方 Telemetry SDK schema（仍不随包分发 `.proto` 或生成桩，仅实现只读子集，不调用动作写接口）。
  - 修正文档与工具文案中「没有死亡/击杀事件、没有位置」的旧表述，改为「官方接口提供部分位置、任务与角色事件（含角色死亡），只是本插件尚未读取」。
  - `scripts/audit-boundaries.mjs` 更新 `normalizer` 白名单校验，保留对 `mission` / `starmap` / `position` / `velocity` / `coordinates` 的检查。

### 验证
- `node scripts/build-client.mjs` 重建 `client.js`
- `npm test`：6 个测试文件 46 项全过（新增量子航行、操作模式、GameFrame/Debug、MFD 分页/武备/新字段测试）
- `node scripts/audit-boundaries.mjs`：`AUDIT PASSED`
- 仍未做：真实 DSH 浏览器渲染与点击验证、真实游戏端到端冒烟。

---

## 2026-12-20（文档事实更新）
- 更新 `README.md`、`docs/COMPLIANCE.md`、`docs/LIMITATIONS.md`、`locale/*.json`、`src/host.js`、`src/codec.js` 注释：标注 Star Citizen 5.0 起 CIG 已正式发布 Telemetry API/SDK 与官方 StarDeck（A+B 只读边界不变）。

## 2026-12-20（第三轮：代码审查后修复）
- `src/service.js`：`setPassphrase` 在非 `live` 状态下替换在途调用，并在 `unauthorized` / `incompatible` 时允许重新提交同一值重试一次。
- `src/client-main.js`：修复护盾各面 Meter React 元素被拼成字符串显示 `[object Object]` 的问题。
- `src/service.js` / `src/alerts.js`：换座/换船时把清掉的告警解除事件写入录制，并清空趋势历史（断流重连回同座保留历史）。
- 测试：`npm test` 6 个文件 42 项通过。

## 2026-12-19（第二轮：安装反馈修复）
- `index.js`：面板 API 改为 `ctx.inject(['webServer'])` 激活后注册；口令服务改为 `ctx.inject(['credentials'])` 并订阅 `credentials/reference-updated` 热更新。
- 新增 `src/passphrase.js`、`src/server.js` 的 `POST /api/sc-telemetry/credential` 同源写路由及面板口令表单（仅经 DSH 凭据服务持久化或留进程内存）。
- `src/service.js`：`setPassphrase('')` 取消旧授权流并清空快照/告警回到 `idle`。

## 2026-12-19（v0.1.0 初始版本）
- 完成只读本地遥测插件核心：`codec.js`、`normalize.js`、`service.js`、`alerts.js`、`sampler.js`、`recorder.js`、`format.js`、`host.js`、`server.js` 与侧边栏面板。
