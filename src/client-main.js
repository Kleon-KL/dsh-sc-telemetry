// React factory body for the DSH Web Client plugin (bundled into client.js by scripts/build-client.mjs).
// Unit-testable helpers live in src/client-helpers.js; DSH module plumbing sits at the bottom.

export function createClient(React, DICT) {
  const h = (tag, props, ...children) => React.createElement(tag, props, ...children);
  const { useState, useEffect, useCallback, useRef } = React;

  function interpolate(text, vars) {
    let s = String(text ?? '');
    for (const [k, v] of Object.entries(vars ?? {})) s = s.split('{' + k + '}').join(String(v));
    return s;
  }
  function translator(props) {
    const dict = DICT.zh ?? {};
    return (key, vars) => {
     let s;
     try { s = typeof props?.t === 'function' ? props.t(key) : undefined; } catch { s = undefined; }
      // A valid translation can be identical to its key (English "unverified" / "on" / "off").
      // Only fall back when the host locale left the slot unresolved; props.t is authoritative otherwise.
      if (s == null) {
       const en = (typeof navigator !== 'undefined' && navigator.language && !String(navigator.language).toLowerCase().startsWith('zh')) ? DICT.en : null;
       s = (en && en[key] != null) ? en[key] : (dict[key] ?? key);
     }
      return interpolate(s, vars);
    };
  }
  const enumText = (v, t) => { if (!v || v === 'UNSPECIFIED') return DASH; const k = 'enum.' + v; const s = t(k); return s === k ? String(v) : DASH === s ? DASH : s; };

  // The panel re-renders on every 500 ms snapshot poll, but the history points only change when
  // /history is refetched (every 8th poll) and each fetch yields a new array. Cache the derived
  // sparkline geometry per points array so a 900-3600 point window is not rebuilt on every poll.
  const seriesCache = new WeakMap();
  function cachedSeries(points, key, build) {
    if (!points || typeof points !== 'object') return build();
    let entry = seriesCache.get(points);
    if (!entry) { entry = new Map(); seriesCache.set(points, entry); }
    if (!entry.has(key)) entry.set(key, build());
    return entry.get(key);
  }

  // Polling is single-flight, so one request the backend never answers (a stalled host, or a request
  // lost while DSH reloads) used to stop every later poll and leave the last frame on screen marked
  // as live. Every request now gets a deadline: an expired poll takes the normal error path and the
  // next tick retries; an expired save/clear re-enables the form.
  const POLL_TIMEOUT_MS = 4000;
  const CREDENTIAL_TIMEOUT_MS = 10000;
  function deadline(ms) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let id = ctl ? setTimeout(() => ctl.abort(), ms) : null;
    return {
      signal: ctl ? ctl.signal : undefined,
      abort() { if (ctl) ctl.abort(); },
      done() { if (id != null) { clearTimeout(id); id = null; } },
      get aborted() { return !!(ctl && ctl.signal.aborted); },
    };
  }

  // ---------------- Shared MFD vector primitives ----------------

  function ChevronSvg(props) {
    const d = props.dir === 'left' ? 'M14 5 L7 12 L14 19' : 'M10 5 L17 12 L10 19';
    return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'square', strokeLinejoin: 'miter', 'aria-hidden': true },
      h('path', { d }),
    );
  }

  const MFD_PANEL_TONES = { emerald: 'sct-panelEmerald', amber: 'sct-panelAmber', cyan: 'sct-panelCyan' };
  function MfdPanel(props) {
    const cls = 'sct-panel' + (props.tone && MFD_PANEL_TONES[props.tone] ? ' ' + MFD_PANEL_TONES[props.tone] : '') + (props.className ? ' ' + props.className : '');
    const head = (props.title || props.aside) ? h('div', { className: 'sct-panelHead' },
      props.title ? h('h2', { className: 'sct-panelTitle' }, props.title) : null,
      props.aside ? h('div', { className: 'sct-panelAside' }, props.aside) : null,
    ) : null;
    return h('div', { className: cls }, head, props.children);
  }

  function MfdLedSegments(props) {
    const count = isNum(props.count) ? Math.max(1, Math.min(128, Math.floor(props.count))) : 20;
    const cells = ledSegmentsOf(props.ratio, count);
    const n = Math.max(1, cells.length);
    return h('div', {
      className: 'sct-ledSegments' + (props.tone ? ' sct-tone-' + props.tone : '') + (props.skew ? ' sct-ledSegmentsBoost' : ''),
      style: { gridTemplateColumns: 'repeat(' + n + ', minmax(0, 1fr))' },
      'aria-hidden': true,
    }, cells.map((on, i) => h('span', { key: i, className: 'sct-ledSeg' + (on ? ' sct-ledSegOn' : '') })));
  }

  function MfdLedMatrix(props) {
    const rows = isNum(props.rows) ? props.rows : 4;
    const cols = isNum(props.cols) ? props.cols : 24;
    const matrix = ledMatrixOf(props.ratio, rows, cols);
    const cells = [];
    for (const row of matrix) for (const cell of row) cells.push(cell);
    const n = matrix[0] && matrix[0].length ? matrix[0].length : Math.max(1, Math.floor(cols));
    return h('div', {
      className: 'sct-ledMatrix' + (props.tone ? ' sct-tone-' + props.tone : ''),
      style: { gridTemplateColumns: 'repeat(' + n + ', minmax(0, 1fr))' },
      'aria-hidden': true,
    }, cells.map((on, i) => h('span', { key: i, className: 'sct-ledCell' + (on ? ' sct-ledOn' : '') })));
  }

  function MfdSubTabs(props) {
    return h('div', { className: 'sct-subTabs', role: 'tablist' },
      props.tabs.map((tab) =>
        h('button', {
          key: tab.key,
          type: 'button',
          role: 'tab',
          'aria-selected': props.active === tab.key,
          className: 'sct-subTab' + (props.active === tab.key ? ' sct-subTabActive' : ''),
          onClick: () => props.onSelect(tab.key),
        }, tab.label),
      ),
    );
  }

  // Read-only row with a dotted separator and a passive rectangular indicator (never an input).
  function MfdToggleRow(props) {
    return h('div', { className: 'sct-row' },
      h('div', { className: 'sct-rowLeft' },
        h('span', { className: 'sct-rowBullet', 'aria-hidden': true }, '▸'),
        h('span', { className: 'sct-rowLabel' }, props.label),
        props.badge ? h('span', { className: 'sct-tag' }, props.badge) : null,
      ),
      h('div', { className: 'sct-rowRight' },
        props.sub ? h('span', { className: 'sct-rowSub' }, props.sub) : null,
        h('span', { className: 'sct-sw' + (props.on ? ' sct-swOn' : '') + (props.standby ? ' sct-swStandby' : ''), 'aria-hidden': true },
          h('span', { className: 'sct-swThumb' }),
        ),
      ),
    );
  }

  function MfdDataRow(props) {
    return h('div', { className: 'sct-row' },
      h('div', { className: 'sct-rowLeft' },
        h('span', { className: 'sct-rowBullet', 'aria-hidden': true }, '▸'),
        h('span', { className: 'sct-rowLabel' }, props.label),
        props.unverified ? h('span', { className: 'sct-tag sct-tagUnv' }, props.unverified) : null,
        props.sub ? h('span', { className: 'sct-rowSub' }, props.sub) : null,
      ),
      h('div', { className: 'sct-rowRight' },
        props.ratio != null ? h('div', { style: { width: '76px', maxWidth: '22vw' } }, h(MfdLedSegments, { ratio: props.ratio, count: 10, tone: props.tone })) : null,
        h('span', { className: 'sct-rowVal' + (props.tone ? ' sct-val-' + props.tone : '') }, props.value),
      ),
    );
  }

  const ARC_GEOM = { cx: 100, cy: 100, r: 72, startDeg: 135, sweepDeg: 270 };
  function arcPoint(radius, deg) {
    const a = deg * Math.PI / 180;
    return [100 + radius * Math.cos(a), 100 + radius * Math.sin(a)];
  }

  // 270° circular instrument used for G load (wide) and speed (narrow tiles).
  function MfdArcGauge(props) {
    const ratio = clampRatio(props.ratio);
    const track = arcPathOf(1, ARC_GEOM);
    const progress = arcPathOf(ratio, ARC_GEOM);
    const ticks = [];
    for (let i = 0; i < 11; i++) {
      const angle = ARC_GEOM.startDeg + i * (ARC_GEOM.sweepDeg / 10);
      const a = arcPoint(ARC_GEOM.r + 9, angle);
      const b = arcPoint(ARC_GEOM.r + 14, angle);
      ticks.push(h('line', { key: 't' + i, x1: a[0].toFixed(2), y1: a[1].toFixed(2), x2: b[0].toFixed(2), y2: b[1].toFixed(2), className: 'sct-arcTick' }));
    }
    return h('div', { className: 'sct-arcGauge' },
      h('svg', { className: 'sct-arcSvg', viewBox: '0 0 200 174', role: 'img', 'aria-label': props.label + ' ' + props.valueText + (props.unit ? ' ' + props.unit : '') },
        h('path', { d: track, className: 'sct-arcTrack' }),
        progress ? h('path', { d: progress, className: 'sct-arcProgress' + (props.tone ? ' sct-tone-' + props.tone : '') }) : null,
        ticks,
      ),
      h('div', { className: 'sct-arcCenter', 'aria-hidden': true },
        h('span', { className: 'sct-arcValue' }, props.valueText),
        props.unit ? h('span', { className: 'sct-arcUnit' }, props.unit) : null,
      ),
    );
  }

  // Compact using data-driven reticle grid for passive shield faces.
  function ShieldBadgeSvg(props) {
    const toneClass = props.tone ? ' sct-tone-' + props.tone : '';
    return h('svg', { className: 'sct-shieldBadgeSvg', viewBox: '0 0 160 160', role: 'img', 'aria-label': props.label },
      h('path', { className: 'sct-shieldBadgePath' + toneClass, d: 'M80 10 L132 30 L128 88 C124 112 104 133 80 150 C56 133 36 112 32 88 L28 30 Z' }),
      h('path', { className: 'sct-shieldBadgeInner', d: 'M80 24 L119 39 L116 86 C112 104 98 119 80 133 C62 119 48 104 44 86 L41 39 Z' }),
    );
  }

  // Top-down ship silhouette with curved shield arcs (existing schematic retained).
  function ShieldSchematicSvg(props) {
    const { schematic, t } = props;
    const faceMap = {};
    for (const f of schematic.faces) faceMap[f.id] = f;
    const colorOf = (f) => (f?.tone === 'crit' ? 'var(--sct-crit)' : f?.tone === 'warn' ? 'var(--sct-warn)' : 'var(--sct-accent)');
    const opOf = (f) => (f && isNum(f.ratio) ? (0.14 + f.ratio * 0.78).toFixed(2) : '0.12');
    const arcLabel = (f, x, y, anchor) => f ? h('g', { key: 'lbl-' + f.id },
      h('text', { x, y, textAnchor: anchor || 'middle', className: 'sct-schText', fill: colorOf(f) }, f.text),
      h('text', { x, y: y + 10, textAnchor: anchor || 'middle', className: 'sct-schSub' }, t('mfd.shieldFace.' + f.id)),
    ) : null;

    return h('svg', { className: 'sct-schSvg', viewBox: '0 0 240 194', role: 'img', 'aria-label': t('mfd.sub.selfStatus') },
      h('line', { x1: 120, y1: 12, x2: 120, y2: 182, stroke: 'currentColor', strokeOpacity: 0.1, strokeDasharray: '2 4' }),
      h('line', { x1: 18, y1: 97, x2: 222, y2: 97, stroke: 'currentColor', strokeOpacity: 0.1, strokeDasharray: '2 4' }),
      schematic.layout === 'quad' ? h('g', null,
        h('path', { d: 'M68 42 Q120 14 172 42 L162 56 Q120 35 78 56 Z', fill: colorOf(faceMap.front), fillOpacity: opOf(faceMap.front), stroke: colorOf(faceMap.front), strokeWidth: 1.4 }),
        h('path', { d: 'M68 152 Q120 180 172 152 L162 138 Q120 159 78 138 Z', fill: colorOf(faceMap.back), fillOpacity: opOf(faceMap.back), stroke: colorOf(faceMap.back), strokeWidth: 1.4 }),
        h('path', { d: 'M56 54 Q30 97 56 140 L70 130 Q50 97 70 64 Z', fill: colorOf(faceMap.left), fillOpacity: opOf(faceMap.left), stroke: colorOf(faceMap.left), strokeWidth: 1.4 }),
        h('path', { d: 'M184 54 Q210 97 184 140 L170 130 Q190 97 170 64 Z', fill: colorOf(faceMap.right), fillOpacity: opOf(faceMap.right), stroke: colorOf(faceMap.right), strokeWidth: 1.4 }),
        arcLabel(faceMap.front, 120, 14),
        arcLabel(faceMap.back, 120, 178),
        arcLabel(faceMap.left, 20, 96, 'middle'),
        arcLabel(faceMap.right, 220, 96, 'middle'),
      ) : null,
      schematic.layout === 'dual' ? h('g', null,
        h('path', { d: 'M58 58 Q120 10 182 58 L168 72 Q120 32 72 72 Z', fill: colorOf(faceMap.front), fillOpacity: opOf(faceMap.front), stroke: colorOf(faceMap.front), strokeWidth: 1.4 }),
        h('path', { d: 'M58 136 Q120 184 182 136 L168 122 Q120 162 72 122 Z', fill: colorOf(faceMap.back), fillOpacity: opOf(faceMap.back), stroke: colorOf(faceMap.back), strokeWidth: 1.4 }),
        arcLabel(faceMap.front, 120, 16),
        arcLabel(faceMap.back, 120, 178),
      ) : null,
      schematic.layout === 'bubble' ? h('g', null,
        h('ellipse', { cx: 120, cy: 97, rx: 72, ry: 66, fill: colorOf(faceMap.bubble), fillOpacity: opOf(faceMap.bubble), stroke: colorOf(faceMap.bubble), strokeWidth: 1.6 }),
        arcLabel(faceMap.bubble, 120, 18),
      ) : null,
      h('g', { transform: 'translate(120, 97)', className: 'sct-shipSil' },
        h('path', {
          d: 'M0 -42 L9 -24 L13 -4 L38 24 L34 32 L14 20 L10 34 L4 34 L3 26 L-3 26 L-4 34 L-10 34 L-14 20 L-34 32 L-38 24 L-13 -4 L-9 -24 Z',
          fill: schematic.hullTone === 'crit' ? 'var(--sct-crit)' : schematic.hullTone === 'warn' ? 'var(--sct-warn)' : 'var(--sct-accent)',
          fillOpacity: 0.24,
          stroke: schematic.hullTone === 'crit' ? 'var(--sct-crit)' : schematic.hullTone === 'warn' ? 'var(--sct-warn)' : 'var(--sct-accent)',
          strokeWidth: 1.3,
        }),
        h('ellipse', { cx: 0, cy: -14, rx: 4, ry: 8, fill: 'currentColor', fillOpacity: 0.35 }),
        h('line', { x1: -10, y1: 6, x2: -10, y2: 24, stroke: 'currentColor', strokeOpacity: 0.5, strokeWidth: 1.5 }),
        h('line', { x1: 10, y1: 6, x2: 10, y2: 24, stroke: 'currentColor', strokeOpacity: 0.5, strokeWidth: 1.5 }),
      ),
    );
  }

  // Compact vertical weapon pips (passive read-only indicators).
  function WeaponPipsSvg(props) {
    const list = Array.isArray(props.weapons) ? props.weapons.slice(0, 6) : [];
    if (!list.length) return null;
    return h('div', { className: 'sct-wpnPips', 'aria-hidden': true },
      list.map((w, i) => {
        const cls = 'sct-wpnPip' + (w.readyToFire ? ' sct-wpnPipReady' : w.isPowered ? ' sct-wpnPipPwr' : '');
        return h('svg', { key: 'wp' + i, width: 7, height: 18, viewBox: '0 0 8 20', className: cls },
          h('path', { d: 'M4 1 L7 6 L7 19 L1 19 L1 6 Z', fill: 'currentColor' }),
        );
      }),
    );
  }

  // ---------------- Shared alerts & banners ----------------

  function AlertBanner(props) {
    const { t, alerts } = props;
    const active = alerts?.active ?? [];
    const recent = alerts?.recent ?? [];
    if (!active.length && !recent.length) {
      return h('div', { className: 'sct-alertBar sct-alertNone' }, h('strong', null, t('alerts.none')), h('span', null, t('alerts.thresholds')));
    }
    return h('div', { className: 'sct-alertBar' },
      active.length ? active.map((a) => h('div', { key: 'a-' + a.id, className: 'sct-alert sct-alert-' + a.severity, role: 'status' },
        h('strong', null, t('alerts.' + a.id, alertVars(a))), h('span', null, t('alerts.since', { time: new Date(a.since).toLocaleTimeString() })),
      )) : h('div', { className: 'sct-alertNoneInline' }, t('alerts.none')),
      recent.length ? h('div', { className: 'sct-alertRecent' }, t('alerts.recent', { count: recent.length }) + ' ' + recent.slice(0, 4).map((a) => t('alerts.' + a.id, alertVars(a))).join('；')) : null,
    );
  }

  // ---------------- Flight / Quantum instruments ----------------

  function HeadingTape(props) {
    const { t, headingDeg } = props;
    const tape = headingTapeOf(headingDeg, { spanDeg: 90, stepDeg: 5 });
    const gauge = props.headingGauge;
    const readout = gauge ? gauge.value + (gauge.sub ? ' · ' + gauge.sub : '') : headingText(headingDeg) + (isNum(headingDeg) ? ' · ' + compassDir(headingDeg) : '');
    return h('div', { className: 'sct-headingRow' },
      h('span', { className: 'sct-label' }, t('gauge.heading')),
      h('div', { className: 'sct-headingTape', role: 'img', 'aria-label': readout },
        tape.marks.map((m) => h('span', {
          key: m.key,
          className: 'sct-headingMark' + (m.major ? ' sct-headingMarkMajor' : ''),
          style: { left: m.x + '%' },
        },
          h('span', { className: 'sct-headingTick' }),
          m.major ? h('span', { className: 'sct-headingLabel' }, m.cardinal || String(Math.round(m.deg)).padStart(3, '0')) : null,
        )),
        h('span', { className: 'sct-headingPointer', 'aria-hidden': true }),
        h('div', { className: 'sct-headingReadout' }, readout),
      ),
    );
  }

  function AltitudeScale(props) {
    const scale = altitudeScaleOf(props.altitudeM, { spanM: 1000, stepM: 200 });
    const ok = isNum(props.altitudeM);
    return h('div', { className: 'sct-altScale', role: 'img', 'aria-label': (ok ? num(props.altitudeM, 0) : DASH) + ' m' },
      h('div', { className: 'sct-altTicks sct-altTicksLeft', 'aria-hidden': true },
        scale.marks.map((m) => h('span', { key: 'l' + m.key, className: 'sct-altTick', style: { top: m.y + '%' } },
          h('span', { className: 'sct-altTickLabel' }, num(m.m, 0)),
          h('span', { className: 'sct-altTickLine' }),
        )),
      ),
      h('div', { className: 'sct-altCenter' },
        h('span', { className: 'sct-altValue' }, ok ? num(props.altitudeM, 0) : DASH),
        h('span', { className: 'sct-altUnit' }, 'm'),
      ),
      h('div', { className: 'sct-altTicks sct-altTicksRight', 'aria-hidden': true },
        scale.marks.map((m) => h('span', { key: 'r' + m.key, className: 'sct-altTick', style: { top: m.y + '%' } },
          h('span', { className: 'sct-altTickLine' }),
        )),
      ),
    );
  }

  function FlightDeck(props) {
    const { t, flight, gauges } = props;
    const f = flight;
    const g = gauges || {};
    const spdG = g.speed || {};
    const raltG = g.radarAltitude || {};
    const vsG = g.verticalSpeed || {};
    const hdgG = g.heading || {};
    const spdKmh = isNum(f?.speedMps) ? num(f.speedMps * 3.6, 0) : DASH;
    const spdMps = spdG.sub != null ? spdG.sub : DASH;
    const spdRatio = spdG.ratio != null ? spdG.ratio : null;
    const atmo = isNum(f?.atmosphericDensity) ? num(f.atmosphericDensity, 4) : DASH;
    return h(MfdPanel, { title: t('mfd.flightDeck'), tone: 'amber', className: 'sct-flightDeck' },
      h(HeadingTape, { t, headingDeg: f?.headingDeg, headingGauge: hdgG }),
      h('div', { className: 'sct-flightGrid' },
        h('div', { className: 'sct-flightSpeed' },
          h('span', { className: 'sct-label' }, t('gauge.speed')),
          h('div', { className: 'sct-flightSpeedWide' },
            h('div', { className: 'sct-bigLine' }, h('span', { className: 'sct-bigValue' }, spdKmh), h('span', { className: 'sct-bigUnit' }, 'km/h')),
            h('span', { className: 'sct-flightSpeedSub' }, spdMps),
          ),
          h('div', { className: 'sct-speedArc' }, h(MfdArcGauge, {
            label: t('gauge.speed'), valueText: isNum(f?.speedMps) ? num(f.speedMps, 0) : DASH, unit: 'm/s', ratio: spdRatio,
          })),
        ),
        h('div', { className: 'sct-altitudeCell' },
          h('span', { className: 'sct-label' }, t('gauge.altitude')),
          h(AltitudeScale, { altitudeM: f?.altitudeM }),
        ),
        h('div', { className: 'sct-flightAtmo' },
          h('div', { className: 'sct-atmoMain' },
            h('div', { className: 'sct-fuelName' }, h('span', { className: 'sct-label' }, t('gauge.atmosphericDensity')), h('span', { className: 'sct-tag sct-tagUnv' }, t('unverified'))),
            h('div', { className: 'sct-bigLine' }, h('span', { className: 'sct-bigValue sct-bigValueSmall' }, atmo), h('span', { className: 'sct-bigUnit' }, 'kg/m³')),
          ),
          h('div', { className: 'sct-atmoMini' },
            h('div', { className: 'sct-miniCard' }, h('span', { className: 'sct-label' }, t('gauge.radarAltitude')), h('span', { className: 'sct-miniValue' }, raltG.value || DASH)),
            h('div', { className: 'sct-miniCard' }, h('span', { className: 'sct-label' }, t('gauge.verticalSpeed')), h('span', { className: 'sct-miniValue' }, vsG.value || DASH)),
          ),
        ),
      ),
    );
  }

  function GForcePanel(props) {
    const { t, gauges, points } = props;
    const gG = gauges?.g || {};
    const gNow = typeof gG.value === 'string' ? gG.value.replace(/ g$/, '') : DASH;
    const ratio = gG.ratio != null ? gG.ratio : null;
    const tone = gG.tone || '';
    const peak = gG.subKey ? t('gauge.' + gG.subKey, gG.subVars) : null;
    const spark = cachedSeries(points, 'gLoad', () => sparkSeries(points, 'gCurrent', 260, 44, 0));
    return h(MfdPanel, { title: t('mfd.gLoad'), tone: 'amber', className: 'sct-gPanel', aside: peak ? h('span', { className: 'sct-sub' }, peak) : null },
      h('div', { className: 'sct-gBody' },
        h(MfdArcGauge, { label: t('gauge.g'), valueText: gNow, unit: 'g', ratio, tone }),
        h('div', { className: 'sct-gSpark' },
          spark.samples >= 2 ? h('svg', { className: 'sct-sparkSvg', viewBox: '0 0 260 44', preserveAspectRatio: 'none', role: 'img', 'aria-label': t('mfd.gLoad') },
            h('line', { className: 'sct-sparkGrid', x1: 0, y1: 11, x2: 260, y2: 11, vectorEffect: 'non-scaling-stroke' }),
            h('line', { className: 'sct-sparkGrid', x1: 0, y1: 22, x2: 260, y2: 22, vectorEffect: 'non-scaling-stroke' }),
            h('line', { className: 'sct-sparkGrid', x1: 0, y1: 33, x2: 260, y2: 33, vectorEffect: 'non-scaling-stroke' }),
            h('polyline', { className: 'sct-sparkLine', points: spark.points, vectorEffect: 'non-scaling-stroke' }),
          ) : h('div', { className: 'sct-sparkEmpty' }, t('trend.needMore')),
        ),
      ),
    );
  }

  function FuelPanel(props) {
    const { t, gauges } = props;
    const g = gauges || {};
    const h2G = g.hydrogen || {};
    const qtG = g.quantum || {};
    const h2Ratio = h2G.ratio != null ? h2G.ratio : null;
    const qtRatio = qtG.ratio != null ? qtG.ratio : null;
    const h2Pct = h2Ratio == null ? null : h2Ratio * 100;
    const h2Tone = h2Pct != null && h2Pct < 5 ? 'crit' : (h2G.tone || '');
    const h2Text = h2Pct == null ? DASH : pct(h2Pct, 0);
    const qtText = qtRatio == null ? DASH : pct(qtRatio * 100, 0);
    return h(MfdPanel, { title: t('mfd.reserves'), tone: 'emerald', className: 'sct-fuelPanel' },
      h('div', { className: 'sct-fuelMatrices' },
        h('div', { className: 'sct-fuelCol' },
          h('div', { className: 'sct-fuelHead' },
            h('div', { className: 'sct-fuelName' }, h('span', { className: 'sct-label' }, t('gauge.hydrogen'))),
            h('span', { className: 'sct-fuelPct' + (h2Tone ? ' sct-tone-' + h2Tone : '') }, h2Text),
          ),
          h(MfdLedMatrix, { ratio: h2Ratio, rows: 4, cols: 24, tone: h2Tone }),
        ),
        h('div', { className: 'sct-fuelCol' },
          h('div', { className: 'sct-fuelHead' },
            h('div', { className: 'sct-fuelName' }, h('span', { className: 'sct-label' }, t('gauge.quantum')), h('span', { className: 'sct-tag sct-tagUnv' }, t('unverified'))),
            h('span', { className: 'sct-fuelPct' }, qtText),
          ),
          h(MfdLedMatrix, { ratio: qtRatio, rows: 4, cols: 24 }),
        ),
      ),
      h('div', { className: 'sct-fuelSegments' },
        h('div', { className: 'sct-fuelSegRow' },
          h('div', { className: 'sct-fuelSegLabel' }, h('span', { className: 'sct-label' }, t('gauge.hydrogen'))),
          h(MfdLedSegments, { ratio: h2Ratio, count: 12, tone: h2Tone }),
          h('span', { className: 'sct-fuelSegValue' + (h2Tone ? ' sct-tone-' + h2Tone : '') }, h2Text),
        ),
        h('div', { className: 'sct-fuelSegRow' },
          h('div', { className: 'sct-fuelSegLabel' }, h('span', { className: 'sct-label' }, t('gauge.quantum')), h('span', { className: 'sct-tag sct-tagUnv' }, t('unverified'))),
          h(MfdLedSegments, { ratio: qtRatio, count: 12 }),
          h('span', { className: 'sct-fuelSegValue' }, qtText),
        ),
      ),
    );
  }

  function BoostPanel(props) {
    const { t, gauges } = props;
    const boostG = gauges?.boost || null;
    const valueText = boostG ? boostG.value : DASH;
    const ratio = boostG ? boostG.ratio : null;
    const tone = boostG ? (boostG.tone || '') : '';
    const subText = boostG && boostG.subKey ? t('gauge.' + boostG.subKey) : DASH;
    return h(MfdPanel, { title: t('mfd.boostTitle'), tone: 'amber', className: 'sct-boostPanel' },
      h('div', { className: 'sct-boostBody' },
        h('div', { className: 'sct-boostHead' },
          h('div', { className: 'sct-fuelName' }, h('span', { className: 'sct-label' }, t('gauge.boost')), h('span', { className: 'sct-tag sct-tagUnv' }, t('unverified'))),
          h('span', { className: 'sct-boostValue' + (tone ? ' sct-tone-' + tone : '') }, valueText),
        ),
        h(MfdLedSegments, { ratio, count: 16, tone, skew: true }),
        h('div', { className: 'sct-boostMeta' },
          h('span', { className: 'sct-boostSub' }, subText),
        ),
      ),
    );
  }

  function ShieldSummaryCard(props) {
    const { t, ship } = props;
    if (!ship) return null;
    const sch = shieldSchematicOf(ship);
    const overall = sch.overallRatio == null ? DASH : sch.overallText + '%';
    const hull = sch.hullRatio == null ? DASH : sch.hullText + '%';
    return h(MfdPanel, { title: t('mfd.shieldShort'), tone: 'emerald', className: 'sct-shieldSummaryPanel' },
      h('div', { className: 'sct-shieldSummaryBody' },
        h('div', { className: 'sct-shieldBadge' },
          h(ShieldBadgeSvg, { tone: sch.overallTone, label: t('mfd.shieldShort') + ' ' + overall }),
          h('div', { className: 'sct-shieldBadgeCenter', 'aria-hidden': true },
            h('span', { className: 'sct-shieldBadgeValue' }, sch.overallText),
            sch.overallRatio == null ? null : h('span', { className: 'sct-shieldBadgeUnit' }, '%'),
          ),
        ),
        h('div', { className: 'sct-shieldSummaryMeta' },
          h('div', { className: 'sct-shieldSummaryRow' },
            h('div', { className: 'sct-fuelHead' },
              h('span', { className: 'sct-label' }, t('mfd.hullShort')),
              h('span', { className: 'sct-faceValue' + (sch.hullTone ? ' sct-tone-' + sch.hullTone : '') }, hull),
            ),
            h(MfdLedSegments, { ratio: sch.hullRatio, count: 12, tone: sch.hullTone }),
          ),
        ),
      ),
    );
  }

  function ShipNameplate(props) {
    const { t, snapshot } = props;
    const s = snapshot.ship;
    const titleInfo = shipTitle(s);
    const indicators = flightIndicatorsOf(s);
    const masterMode = s.masterMode?.mode ?? null;
    const spooled = s.masterMode?.spooled === true;
    const title = titleInfo.name ?? t('ship.unnamed');
    const meta = [titleInfo.manufacturer, titleInfo.className, enumText(s.type ?? null, t)].filter((x) => x && x !== DASH).join(' · ');
    const opMode = snapshot.pilot?.operatorMode && snapshot.pilot.operatorMode !== 'UNSPECIFIED' ? enumText(snapshot.pilot.operatorMode, t) : null;
    const modeClass = masterMode === 'NAVIGATION' ? 'sct-modeNav' : masterMode === 'SCM' ? 'sct-modeScm' : '';
    return h(MfdPanel, { title: t('mfd.shipInfo'), tone: 'cyan', className: 'sct-nameplate' },
      h('div', { className: 'sct-shipHead' },
        h('div', { className: 'sct-shipName' }, title),
        h('div', { className: 'sct-shipMeta' }, meta || DASH),
        h('div', { className: 'sct-modeRow' },
          h('span', { className: 'sct-modeBadge ' + modeClass }, enumText(masterMode, t) + (spooled ? '*' : '')),
          opMode ? h('span', { className: 'sct-modeSub' }, opMode) : null,
        ),
      ),
      indicators.length ? h('div', { className: 'sct-flightIndicators' },
        indicators.map((ind) => h('span', { key: ind.key, className: 'sct-flightIndicator' + (ind.on ? ' sct-flightIndicatorOn' : '') },
          h('span', { className: 'sct-indicatorDot', 'aria-hidden': true }),
          ind.label,
        )),
      ) : null,
    );
  }

  function QuantumModule(props) {
    const { t, qt } = props;
    if (!qt || !qt.visible) return null;
    const qtKey = qt.state ? 'qt.state.' + qt.state : null;
    const qtText = qtKey ? t(qtKey) : DASH;
    const stateLabel = qtKey ? (qtText === qtKey ? String(qt.state) : qtText) : DASH;
    const stateCls = qt.state === 'TRAVELING' ? ' sct-qtStateActive' : (qt.state === 'ALIGNING' || qt.state === 'COOLDOWN') ? ' sct-qtStateWarn' : '';
    return h(MfdPanel, {
      title: t('qt.title'), tone: 'emerald', className: 'sct-quantumPanel',
      aside: h('span', { className: 'sct-qtState' + stateCls }, stateLabel),
    },
      h('div', { className: 'sct-qtMeterGrid' },
        h('div', { className: 'sct-qtMeterCard' },
          h('div', { className: 'sct-qtMeterHead' }, h('span', { className: 'sct-label' }, t('qt.spool')), h('span', { className: 'sct-qtMeterValue' }, qt.spoolText)),
          h(MfdLedSegments, { ratio: qt.spoolRatio, count: 18 }),
        ),
        h('div', { className: 'sct-qtMeterCard' },
          h('div', { className: 'sct-qtMeterHead' }, h('span', { className: 'sct-label' }, t('qt.calibration')), h('span', { className: 'sct-qtMeterValue' }, qt.calibrationText)),
          h(MfdLedSegments, { ratio: qt.calibrationRatio, count: 18 }),
        ),
      ),
      (qt.showDestination && (qt.destinationName || qt.destinationId)) ? h('div', { className: 'sct-qtDest' },
        h('span', { className: 'sct-label' }, t('qt.destination')),
        h('strong', { className: 'sct-qtDestName' }, qt.destinationName || qt.destinationId),
        (qt.destinationId && qt.destinationName) ? h('span', { className: 'sct-qtDestId' }, t('qt.destinationId') + ': ' + qt.destinationId) : null,
      ) : null,
      qt.showTravelStats ? h('div', { className: 'sct-qtStats' },
        h('div', { className: 'sct-qtStat' }, h('span', { className: 'sct-label' }, t('qt.eta')), h('span', { className: 'sct-qtStatValue' }, qt.etaText)),
        h('div', { className: 'sct-qtStat' }, h('span', { className: 'sct-label' }, t('qt.distance')), h('span', { className: 'sct-qtStatValue' }, qt.distanceText)),
      ) : null,
    );
  }

  function FlightPage(props) {
    const { t, snapshot, points } = props;
    if (!snapshot?.ship) return h('div', { className: 'sct-empty' }, t('ship.noShip'));
    const s = snapshot.ship;
    const f = s.flight;
    const gauges = {};
    for (const gauge of gaugesOf(snapshot)) gauges[gauge.key] = gauge;
    const qt = quantumTravelOf(s);
    return h('div', { className: 'sct-flightBoard' + (qt.visible ? '' : ' sct-flightBoardNoQt') },
      h(ShipNameplate, { t, snapshot }),
      h(FlightDeck, { t, flight: f, gauges }),
      h(GForcePanel, { t, gauges, points }),
      h(FuelPanel, { t, gauges }),
      qt.visible ? h(QuantumModule, { t, qt }) : null,
      h(BoostPanel, { t, gauges }),
      h(ShieldSummaryCard, { t, ship: s }),
    );
  }

  // ---------------- Systems ----------------

  function SystemsPage(props) {
    const { t, snapshot, sysTab, onSysTab } = props;
    if (!snapshot?.ship) return h('div', { className: 'sct-empty' }, t('ship.noShip'));
    const s = snapshot.ship;
    const sch = shieldSchematicOf(s);
    const power = powerOf(s);
    const ifcs = ifcsOf(s);
    const lights = lightsOf(s);
    const doors = s.doors ?? null;
    const lightsOn = typeof s.lightsEnabled === 'boolean' ? s.lightsEnabled : null;
    const transformation = s.transformation ?? null;
    const doorsText = doors ? [enumText(doors.openState, t), enumText(doors.lockState, t)].join(' / ') : DASH;
    const extLightsText = lightsOn === true ? t('on') : lightsOn === false ? t('off') : DASH;
    const shieldText = sch.overallRatio == null ? DASH : sch.overallText + '%';
    const hullText = sch.hullRatio == null ? DASH : sch.hullText + '%';

    return h('div', { className: 'sct-stack' },
      h(MfdSubTabs, {
        active: sysTab,
        onSelect: onSysTab,
        tabs: [
          { key: 'self', label: t('mfd.sub.selfStatus') },
          { key: 'power', label: t('mfd.sub.powerIfcs') },
        ],
      }),
      sysTab === 'self' ? h('div', { className: 'sct-systemBoard' },
        h(MfdPanel, { title: t('mfd.sub.selfStatus'), tone: 'emerald', className: 'sct-shieldMain' },
          h('div', { className: 'sct-shieldTop' },
            h('div', { className: 'sct-shieldMetrics' },
              h('div', { className: 'sct-meterRow' },
                h('div', { className: 'sct-meterHead' },
                  h('span', { className: 'sct-label' }, t('mfd.shieldShort')),
                  h('span', { className: 'sct-meterValue' + (sch.overallTone ? ' sct-tone-' + sch.overallTone : '') }, shieldText),
                ),
                h(MfdLedSegments, { ratio: sch.overallRatio, count: 24, tone: sch.overallTone }),
              ),
              h('div', { className: 'sct-meterRow' },
                h('div', { className: 'sct-meterHead' },
                  h('span', { className: 'sct-label' }, t('mfd.hullShort')),
                  h('span', { className: 'sct-meterValue' + (sch.hullTone ? ' sct-tone-' + sch.hullTone : '') }, hullText),
                ),
                h(MfdLedSegments, { ratio: sch.hullRatio, count: 24, tone: sch.hullTone }),
              ),
              sch.faces.length ? h('div', { className: 'sct-faceGrid' },
                sch.faces.map((f) => h('div', { key: f.id, className: 'sct-faceCard' },
                  h('div', { className: 'sct-faceHead' },
                    h('span', { className: 'sct-label' }, t('mfd.shieldFace.' + f.id)),
                    h('span', { className: 'sct-faceValue' + (f.tone ? ' sct-tone-' + f.tone : '') }, f.ratio == null ? DASH : f.text),
                  ),
                  h(MfdLedSegments, { ratio: f.ratio, count: 12, tone: f.tone }),
                )),
              ) : h('div', { className: 'sct-muted' }, t('ship.noFaces')),
            ),
            h('div', { className: 'sct-schCanvas' }, h(ShieldSchematicSvg, { schematic: sch, t })),
          ),
        ),
        h(MfdPanel, { title: t('mfd.annunciators'), tone: 'amber', className: 'sct-annPanel' },
          h('div', { className: 'sct-indStrip' },
            h('span', { className: 'sct-ind' + (doors?.openState === 'OPENED' ? ' sct-indOn' : '') }, t('ship.doors') + ' ' + doorsText),
            h('span', { className: 'sct-ind' + (lightsOn === true ? ' sct-indOn' : '') }, t('ship.extLights') + ' ' + extLightsText),
            transformation ? h('span', { className: 'sct-ind' + ((transformation === 'DEPLOYED' || transformation === 'DEPLOYING') ? ' sct-indOn' : '') }, t('ship.transformation') + ' ' + enumText(transformation, t)) : null,
          ),
          lights.length ? h('div', { className: 'sct-annGrid' },
            lights.map((l) => {
              const major = String(l.state).startsWith('MAJOR');
              return h('div', { key: l.key, className: 'sct-annTile' + (l.on ? (major ? ' sct-annCrit' : ' sct-annOn') : '') },
                h('span', { className: 'sct-annKey' }, String(l.label || l.key || '').toUpperCase() + (l.unverified ? '*' : '')),
                h('span', { className: 'sct-annState' }, l.on ? enumText(l.state, t) : t('lights.ok')),
              );
            }),
          ) : h('div', { className: 'sct-muted' }, t('empty')),
          lights.length ? h('div', { className: 'sct-note' }, t('lights.note')) : null,
        ),
      ) : h('div', { className: 'sct-systemPower' },
        h(MfdPanel, { title: t('mfd.powerGroup'), tone: 'emerald', className: 'sct-powerPanel' },
          power.length ? h('div', { className: 'sct-powerMatrix', role: 'list' },
            power.map((p) => h('div', { key: p.key, role: 'listitem', className: 'sct-powerTile' + (p.on ? ' sct-powerTileOn' : '') },
              h('span', { className: 'sct-powerDot' + (p.on ? ' sct-powerDotOn' : ''), 'aria-hidden': true }),
              h('span', { className: 'sct-powerName' }, t('power.' + p.key)),
              h('span', { className: 'sct-powerState' }, p.on ? t('on') : t('off')),
            )),
          ) : h('div', { className: 'sct-muted' }, t('empty')),
        ),
        ifcs.length ? h(MfdPanel, { title: t('mfd.ifcsGroup'), tone: 'amber', className: 'sct-ifcsPanel' },
          h('div', { className: 'sct-ifcsList' },
            ifcs.map((i) => h(MfdToggleRow, {
              key: i.key, label: t('ifcs.' + i.key), on: i.active, standby: !i.active && i.enabled,
              sub: i.active ? t('ifcs.active') : i.enabled ? t('ifcs.standby') : t('off'),
            })),
          ),
        ) : null,
      ),
    );
  }

  // ---------------- Weapons ----------------

  function WeaponsPage(props) {
    const { t, snapshot } = props;
    const w = weaponsOf(snapshot);
    if (!w.present) return h('div', { className: 'sct-empty' }, t('weapons.noWeapons'));
    const presetText = w.presetName || (w.presetIndex != null ? '#' + w.presetIndex : DASH);
    return h('div', { className: 'sct-stack' },
      h(MfdPanel, { title: t('weapons.preset'), tone: 'amber', className: 'sct-wpnHero' },
        h('div', { className: 'sct-wpnHead' },
          h('div', { className: 'sct-wpnHeadLeft' },
            h('div', { className: 'sct-wpnPreset' }, presetText),
            h(WeaponPipsSvg, { weapons: w.weapons }),
          ),
          h('div', { className: 'sct-cmStack' },
            h('div', { className: 'sct-cmRow' }, h('span', { className: 'sct-cmLbl' }, t('weapons.decoy')), h('span', { className: 'sct-cmNum' }, w.decoy != null ? String(w.decoy) : DASH)),
            h('div', { className: 'sct-cmRow' }, h('span', { className: 'sct-cmLbl' }, t('weapons.noise')), h('span', { className: 'sct-cmNum' }, w.noise != null ? String(w.noise) : DASH)),
          ),
        ),
      ),
      h(MfdPanel, { title: t('weapons.title'), tone: 'emerald', className: 'sct-wpnPanel', aside: h('span', { className: 'sct-sub' }, t('weapons.readOnly')) },
        w.weapons.length ? w.weapons.map((item) =>
          h('div', { key: item.key, className: 'sct-row' },
            h('div', { className: 'sct-rowLeft' },
              h('span', { className: 'sct-rowBullet', 'aria-hidden': true }, '▸'),
              h('span', { className: 'sct-rowLabel sct-wpnName' }, item.name || DASH),
              item.containedInPreset ? h('span', { className: 'sct-tag sct-tagAccent' }, t('weapons.inPreset')) : null,
            ),
            h('div', { className: 'sct-wpnBadges' },
              h('span', { className: 'sct-ind' + (item.isPowered ? ' sct-indOn' : '') }, item.isPowered ? t('weapons.powered') : t('weapons.unpowered')),
              h('span', { className: 'sct-ind' + (item.readyToFire ? ' sct-indActive' : '') }, item.readyToFire ? t('weapons.ready') : t('weapons.notReady')),
            ),
          ),
        ) : h('div', { className: 'sct-muted' }, t('weapons.emptyList')),
      ),
    );
  }

  // ---------------- Pilot ----------------

  function VitalRing(props) {
    const r = clampRatio(props.ratio);
    if (r == null) return null;
    const radius = 42;
    const c = 2 * Math.PI * radius;
    return h('div', { className: 'sct-vital' },
      h('div', { className: 'sct-ringWrap' },
        h('svg', { className: 'sct-ringSvg', viewBox: '0 0 112 112', role: 'img', 'aria-label': props.label + ' ' + props.text },
          h('circle', { cx: 56, cy: 56, r: radius, className: 'sct-ringTrack' }),
          r > 0 ? h('circle', {
            cx: 56, cy: 56, r: radius,
            className: 'sct-ringFill' + (props.tone ? ' sct-tone-' + props.tone : ''),
            strokeDasharray: (r * c).toFixed(2) + ' ' + c.toFixed(2),
            transform: 'rotate(-90 56 56)',
          }) : null,
        ),
        h('div', { className: 'sct-ringCenter', 'aria-hidden': true }, h('span', { className: 'sct-ringValue' }, props.text)),
      ),
      h('div', { className: 'sct-ringLabel' }, props.label, props.unverified ? h('span', { className: 'sct-tag sct-tagUnv' }, props.unverified) : null),
      props.sub ? h('span', { className: 'sct-ringSub' }, props.sub) : null,
    );
  }

  function PilotPage(props) {
    const { t, snapshot, live } = props;
    const p = snapshot?.pilot;
    if (!p) return h('div', { className: 'sct-empty' }, t('pilot.noPilot'));
    const place = pilotPlaceOf(p);
    function cardValue(v, digits, unit) { return isNum(v) ? num(v, digits) + unit : DASH; }
    const vitals = [];
    if (p.health && isNum(p.health.current) && isNum(p.health.max) && p.health.max > 0) {
      const hpRatio = clampRatio(p.health.current / p.health.max);
      if (hpRatio != null) vitals.push({ key: 'health', ratio: hpRatio, text: pct(hpRatio * 100, 0), tone: hpRatio < 0.3 ? 'warn' : '' });
    }
    if (p.oxygen && isNum(p.oxygen.current)) vitals.push({ key: 'oxygen', ratio: p.oxygen.current, text: pct(p.oxygen.current * 100, 0), unverified: true });
    if (p.hunger && isNum(p.hunger.current)) vitals.push({ key: 'hunger', ratio: p.hunger.current / 100, text: pct(p.hunger.current, 0), sub: true });
    if (p.thirst && isNum(p.thirst.current)) vitals.push({ key: 'thirst', ratio: p.thirst.current / 100, text: pct(p.thirst.current, 0), sub: true });
    const pulse = pulseWaveOf(p.heartRateBpm, 600, 64);
    const bpmText = pulse.valid ? num(p.heartRateBpm, 0) + ' BPM' : DASH;
    const env = [
      { key: 'gravity', label: t('pilot.gravity'), value: cardValue(p.gravityG, 2, ' g') },
      { key: 'pressure', label: t('pilot.pressure'), value: cardValue(p.pressureAtm, 2, ''), sub: t('pilot.pressureNote') },
      { key: 'externalTemperature', label: t('pilot.externalTemperature'), value: cardValue(p.environment?.externalTemperatureC, 1, ' °C') },
      { key: 'bodyTemperature', label: t('pilot.bodyTemperature'), value: cardValue(p.bodyTemperatureC, 1, ' °C'), unverified: true },
    ];
    return h('div', { className: 'sct-stack' },
      place.length ? h('div', { className: 'sct-indStrip sct-crewStrip' },
        p.locomotion && p.locomotion !== 'UNSPECIFIED' ? h('span', { className: 'sct-ind sct-indOn' }, enumText(p.locomotion, t)) : null,
        p.crewRole && p.crewRole !== 'UNSPECIFIED' ? h('span', { className: 'sct-ind sct-indOn' }, enumText(p.crewRole, t)) : null,
        p.operatorMode && p.operatorMode !== 'UNSPECIFIED' ? h('span', { className: 'sct-ind sct-indActive' }, t('pilot.operatorMode') + ': ' + enumText(p.operatorMode, t)) : null,
        p.seatName ? h('span', { className: 'sct-ind' }, p.seatName) : null,
      ) : null,
      h('div', { className: 'sct-pilotBoard' },
        h(MfdPanel, { title: t('mfd.vitals'), tone: 'emerald', className: 'sct-vitalsPanel' },
          vitals.length ? h('div', { className: 'sct-vitalsRings' },
            vitals.map((v) => h(VitalRing, {
              key: v.key, label: t('pilot.' + v.key), text: v.text, ratio: v.ratio, tone: v.tone,
              unverified: v.unverified ? t('unverified') : null, sub: v.sub ? t('pilot.higherIsBetter') : null,
            })),
          ) : h('div', { className: 'sct-muted' }, t('empty')),
          h('div', { className: 'sct-pulseBlock' },
            h('div', { className: 'sct-pulseHead' },
              h('span', { className: 'sct-label' }, t('pilot.heartRate')),
              h('span', { className: 'sct-pulseBpm' }, bpmText),
            ),
            // The waveform scrolls by moving an HTML element exactly one cycle wide by -100% of its own
            // width and starting over (the path repeats every cycle, so the loop is seamless). Moving an
            // HTML element lets the browser run the animation on the compositor; animating an SVG <g>
            // forced a style recalc and layout on the main thread for every frame (60 per second).
            pulse.valid ? h('div', { className: 'sct-pulseView', role: 'img', 'aria-label': t('pilot.heartRate') + ' ' + bpmText },
              h('div', {
                className: 'sct-pulseGroup' + (live ? ' sct-pulseLive' : ''),
                style: { width: (pulse.cycleWidth / pulse.width * 100) + '%', '--sct-pulse-period': pulse.periodMs + 'ms' },
              },
                h('svg', { className: 'sct-pulseSvg', viewBox: '0 0 ' + (pulse.cycles * pulse.cycleWidth) + ' ' + pulse.height, preserveAspectRatio: 'none', style: { width: (pulse.cycles * 100) + '%' }, 'aria-hidden': true },
                  h('path', { d: pulse.path, className: 'sct-pulsePath' })),
              ),
            ) : null,
            h('div', { className: 'sct-pulseNote' }, t('pilot.waveNote')),
          ),
        ),
        h(MfdPanel, { title: t('mfd.environment'), tone: 'cyan', className: 'sct-envPanel' },
          h('div', { className: 'sct-envGrid' },
            env.map((c) => h('div', { key: c.key, className: 'sct-envCard' },
              h('div', { className: 'sct-envLabel' }, c.label, c.unverified ? h('span', { className: 'sct-tag sct-tagUnv' }, t('unverified')) : null),
              h('span', { className: 'sct-envValue' }, c.value),
              c.sub ? h('span', { className: 'sct-envSub' }, c.sub) : null,
            )),
          ),
        ),
      ),
    );
  }

  // ---------------- Trends ----------------

  function TrendsPage(props) {
    const { t, points, minutes, historyError } = props;
    const cards = cachedSeries(points, 'trends', () => trendCards(points));
    const unitOf = (k) => t('trend.unit.' + k);
    return h(MfdPanel, { title: t('trend.title', { minutes }), tone: 'emerald', className: 'sct-trendPanel', aside: historyError ? h('span', { className: 'sct-sub' }, t('trend.error')) : null },
      h('div', { className: 'sct-trends' }, cards.map((c) => h('div', { key: c.key, className: 'sct-trendCard' },
        h('div', { className: 'sct-trendHead' },
          h('span', { className: 'sct-label' }, t('trend.' + c.key)),
          h('span', { className: 'sct-trendRange' }, c.samples >= 2 ? c.fmt(c.min) + ' – ' + c.fmt(c.max) + ' ' + unitOf(c.key) : ''),
        ),
        c.samples >= 2 ? h('svg', { viewBox: '0 0 260 46', preserveAspectRatio: 'none', className: 'sct-trendSpark', role: 'img', 'aria-label': t('trend.' + c.key) },
          h('line', { x1: 0, y1: 12, x2: 260, y2: 12, stroke: 'currentColor', strokeOpacity: 0.14, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke' }),
          h('line', { x1: 0, y1: 23, x2: 260, y2: 23, stroke: 'currentColor', strokeOpacity: 0.14, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke' }),
          h('line', { x1: 0, y1: 34, x2: 260, y2: 34, stroke: 'currentColor', strokeOpacity: 0.14, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke' }),
          h('polyline', { points: c.points, fill: 'none', stroke: 'currentColor', strokeWidth: '1.8', vectorEffect: 'non-scaling-stroke' }),
        ) : h('div', { className: 'sct-muted sct-trendEmpty' }, t('trend.needMore')),
      ))),
    );
  }

  // ---------------- Debug / Config ----------------

  function GameDebugSection(props) {
    const { t, snapshot, debugEnabled, onToggleDebug } = props;
    const g = gameViewOf(snapshot);
    const d = g.debug;
    return h('details', { className: 'sct-panel sct-details' },
      h('summary', null, t('debug.summary')),
      h('div', { className: 'sct-detailBody' },
        h('div', { className: 'sct-debugBar' },
          h('button', { type: 'button', className: 'sct-btn' + (debugEnabled ? ' sct-btnPrimary' : ''), onClick: onToggleDebug }, debugEnabled ? t('debug.toggleOff') : t('debug.toggleOn')),
        ),
        !debugEnabled ? h('div', { className: 'sct-note' }, t('debug.disabledHint')) : h('div', { className: 'sct-stack' },
          h('div', { className: 'sct-debugGroup' },
            h('div', { className: 'sct-debugTitle' }, t('debug.session')),
            h(MfdDataRow, { label: t('debug.state'), value: enumText(g.state, t) }),
            h(MfdDataRow, { label: t('debug.gameMode'), value: g.gameMode ?? DASH }),
            h(MfdDataRow, { label: t('debug.pauseMenu'), value: g.menuOpen === true ? t('debug.menuOpen') : g.menuOpen === false ? t('debug.menuClosed') : DASH }),
          ),
          !d ? h('div', { className: 'sct-note' }, t('debug.noGameDebug')) : h('div', { className: 'sct-stack' },
            h('div', { className: 'sct-debugGroup' },
              h('div', { className: 'sct-debugTitle' }, t('debug.clientPerf')),
              h(MfdDataRow, { label: t('debug.clientFps'), value: d.fps }),
              h(MfdDataRow, { label: t('debug.frameTime'), value: d.frameTimeMs }),
              h(MfdDataRow, { label: t('debug.threads'), value: d.mainThreadMs + ' / ' + d.renderThreadMs }),
              h(MfdDataRow, { label: t('debug.gpu'), value: d.gpuMs }),
              h(MfdDataRow, { label: t('debug.vram'), value: d.vram, ratio: d.vramRatio }),
            ),
            h('div', { className: 'sct-debugGroup' },
              h('div', { className: 'sct-debugTitle' }, t('debug.serverPerf')),
              h(MfdDataRow, { label: t('debug.server'), value: d.serverFps }),
              h(MfdDataRow, { label: t('debug.serverRange'), value: d.serverFrameRange }),
              h(MfdDataRow, { label: t('debug.serverHitch'), value: d.serverHitch }),
              h(MfdDataRow, { label: t('debug.network'), value: d.pingMs + ' / ' + d.packetLoss }),
              h(MfdDataRow, { label: t('debug.bitrate'), value: d.bitrateIn + ' / ' + d.bitrateOut }),
              h(MfdDataRow, { label: t('debug.universeTime'), value: d.universeTime }),
              (d.shardName || d.shardId) ? h(MfdDataRow, { label: t('debug.shard'), value: [d.shardName, d.shardId].filter(Boolean).join(' · ') }) : null,
            ),
          ),
        ),
      ),
    );
  }

  function Panel(props) {
    const t = translator(props);
    const [data, setData] = useState(null);
    const [points, setPoints] = useState([]);
    const [error, setError] = useState(null);
    const [historyError, setHistoryError] = useState(null);
    const [fetchedAt, setFetchedAt] = useState(null);
    const [nonce, setNonce] = useState(0);
    const [secret, setSecret] = useState('');
    const [remember, setRemember] = useState(true);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState(null);
    const [page, setPage] = useState('flight');
    const [sysTab, setSysTab] = useState('self');
    const [debugEnabled, setDebugEnabled] = useState(false);
    const busy = useRef(false);
    const tickRef = useRef(0);
    const debugRef = useRef(false);
    debugRef.current = debugEnabled;

    useEffect(() => {
      let alive = true;
      let timer = null;
      let inFlight = false;
      let current = null; // deadline of the request in flight; aborted on cleanup
      // History is fetched every 8th poll, and also on the first good poll after each start (mount,
      // the refresh button, a passphrase save, or the panel becoming visible again), so trends are
      // never shown from before the panel was hidden.
      let historyDue = true;
      const load = async () => {
        if (inFlight) return;
        inFlight = true;
        const req = deadline(POLL_TIMEOUT_MS);
        current = req;
        try {
          const r = await fetch(API + '/snapshot' + (debugRef.current ? '?debug=1' : ''), { cache: 'no-store', credentials: 'same-origin', signal: req.signal });
          const j = await r.json();
          req.done();
          if (!alive) return;
          if (!r.ok || !j || j.ok !== true) throw new Error('bad response');
          setData(j); setError(null); setFetchedAt(Date.now()); tickRef.current += 1;
          if (historyDue || tickRef.current % 8 === 0) {
            historyDue = false;
            const hreq = deadline(POLL_TIMEOUT_MS);
            current = hreq;
            try {
              const hr = await fetch(API + '/history', { cache: 'no-store', credentials: 'same-origin', signal: hreq.signal });
              const hj = await hr.json();
              if (alive && hr.ok && hj?.ok === true) { setPoints(Array.isArray(hj.points) ? hj.points : []); setHistoryError(null); }
              else if (alive) setHistoryError('history');
            } catch { if (alive) setHistoryError('history'); }
            finally { hreq.done(); }
          }
        } catch (e) {
          if (alive) { setError(String(e?.message ?? e)); setData(null); }
          historyDue = true; // refetch trends as soon as the interface answers again
        } finally { req.done(); current = null; inFlight = false; }
      };
      const start = () => { if (timer == null) { historyDue = true; load(); timer = setInterval(load, 500); } };
      const stop = () => { if (timer != null) { clearInterval(timer); timer = null; } };
      const onVis = () => { if (document.visibilityState === 'hidden') stop(); else start(); };
      if (document.visibilityState !== 'hidden') start();
      document.addEventListener('visibilitychange', onVis);
      return () => { alive = false; stop(); if (current) current.abort(); document.removeEventListener('visibilitychange', onVis); };
    }, [nonce]);

    const conn = connectionOf(data);
    const snapshot = data?.snapshot ?? null;
    const status = data?.status ?? null;
    const reason = reasonOf(status);
    const alerts = data?.alerts ?? { active: [], recent: [] };
    const live = conn.live;
    const loading = !data && !error;
    const showCode = loading ? 'connecting' : conn.code;
    const banner = !loading && conn.code !== 'live' ? t(statusLabelKey(conn.code, status)) : null;
    const ageMs = isNum(conn.ageMs) && fetchedAt ? conn.ageMs + Math.max(0, Date.now() - fetchedAt) : conn.ageMs;
    const pinfo = data?.passphrase ?? (status ? { configured: status.hasPassphrase === true, source: status.passphraseSource, canSave: false, canClear: false } : null);
    const problem = secret ? passphraseProblem(secret) : null;
    const cannotSave = !!pinfo && pinfo.canSave === false;
    const canPersist = pinfo?.canSave === true;
    const effectiveRemember = canPersist && remember !== false;

    const retry = useCallback(() => { setNonce((n) => n + 1); }, []);
    const goPrev = useCallback(() => { setPage((p) => stepMfdPage(p, -1)); }, []);
    const goNext = useCallback(() => { setPage((p) => stepMfdPage(p, 1)); }, []);
    const toggleDebug = useCallback(() => { setDebugEnabled((v) => !v); setNonce((n) => n + 1); }, []);

    const credErrKey = (code) => {
      const k = 'credential.err.' + (code || 'unknown');
      return (DICT.zh && k in DICT.zh) ? k : 'credential.err.unknown';
    };
    const submit = async (event) => {
      if (event && event.preventDefault) event.preventDefault();
      const bad = passphraseProblem(secret);
      if (bad) { setNotice({ ok: false, key: 'credential.err.' + bad }); return; }
      if (saving) return;
      setSaving(true); setNotice(null);
      const req = deadline(CREDENTIAL_TIMEOUT_MS);
      try {
        const r = await fetch(API + '/credential', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'save', passphrase: secret, remember: effectiveRemember }), signal: req.signal });
        const j = await r.json();
        if (r.ok && j && j.ok === true) { setSecret(''); setNotice({ ok: true, key: j.remembered ? 'credential.savedStored' : 'credential.savedMemory' }); setNonce((n) => n + 1); }
        else setNotice({ ok: false, key: credErrKey(j && j.code) });
      } catch (e) { setNotice({ ok: false, key: req.aborted ? 'credential.err.timeout' : 'credential.err.network' }); }
      finally { req.done(); setSaving(false); }
    };
    const clearPass = async () => {
      if (saving) return;
      setSaving(true); setNotice(null);
      const req = deadline(CREDENTIAL_TIMEOUT_MS);
      try {
        const r = await fetch(API + '/credential', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'clear' }), signal: req.signal });
        const j = await r.json();
        if (r.ok && j && j.ok === true) { setSecret(''); setNotice({ ok: true, key: j.cleared ? 'credential.cleared' : 'credential.nothingToClear' }); setNonce((n) => n + 1); }
        else setNotice({ ok: false, key: credErrKey(j && j.code) });
      } catch (e) { setNotice({ ok: false, key: req.aborted ? 'credential.err.timeout' : 'credential.err.network' }); }
      finally { req.done(); setSaving(false); }
    };

    const credentialPanel = h('form', { className: 'sct-panel sct-cred', onSubmit: submit, autoComplete: 'off' },
      h('div', { className: 'sct-panelHead' }, h('h2', { className: 'sct-panelTitle' }, t('credential.title'))),
      h('div', { className: 'sct-credState' },
        h('span', { className: 'sct-label' }, t('credential.current') + ' '),
        h('strong', null, t(passphraseSourceKey(pinfo))),
      ),
      cannotSave ? h('div', { className: 'sct-note' }, t('credential.noStore')) : null,
      h('div', { className: 'sct-credRow' },
        h('input', { type: 'password', name: 'sc-telemetry-passphrase', className: 'sct-input', value: secret, onChange: (e) => setSecret(e.target.value), placeholder: t('credential.placeholder'), autoComplete: 'new-password', spellCheck: false, maxLength: 1024, disabled: saving, 'aria-label': t('credential.inputLabel') }),
        h('button', { type: 'submit', className: 'sct-btn sct-btnPrimary', disabled: saving || !!problem || !secret }, saving ? t('credential.saving') : t('credential.save')),
        (pinfo && pinfo.canClear) ? h('button', { type: 'button', className: 'sct-btn', disabled: saving, onClick: clearPass }, t('credential.clear')) : null,
      ),
      h('label', { className: 'sct-credRemember' }, h('input', { type: 'checkbox', checked: effectiveRemember, onChange: (e) => setRemember(e.target.checked !== false), disabled: saving || !canPersist }), ' ' + t('credential.remember')),
      h('div', { className: 'sct-note' }, t('credential.hint')),
      problem ? h('div', { className: 'sct-note sct-credErr' }, t('credential.err.' + problem)) : null,
      notice ? h('div', { className: (notice.ok ? 'sct-note sct-credOk' : 'sct-note sct-credErr'), role: 'status' }, t(notice.key)) : null,
    );

    const pageIndex = Math.max(0, MFD_PAGES.indexOf(page));
    const pageContent = (() => {
      if (page === 'config') {
        return h('div', { className: 'sct-stack' },
          credentialPanel,
          h('details', { className: 'sct-panel sct-details' }, h('summary', null, t('details')),
            h('div', { className: 'sct-detailBody' }, status ? statusRowsOf(status).map((row) => h(MfdDataRow, { key: row.labelKey, label: t('details.' + row.labelKey), value: row.isKey ? t('details.' + row.value) : row.value })) : h('div', { className: 'sct-muted' }, t('empty'))),
          ),
          h(GameDebugSection, { t, snapshot, debugEnabled, onToggleDebug: toggleDebug }),
        );
      }
      if (!data && !error) return h('div', { className: 'sct-empty' }, t('loading'));
      if (!data && error) return h('div', { className: 'sct-empty' }, t('status.error'));
      if (data && !status && error) return h('div', { className: 'sct-empty' }, t('status.error'));
      if (!snapshot && live && page !== 'trends') return h('div', { className: 'sct-empty' }, t('empty'));
      if (page === 'flight') return h(FlightPage, { t, snapshot, points });
      if (page === 'systems') return h(SystemsPage, { t, snapshot, sysTab, onSysTab: setSysTab });
      if (page === 'weapons') return h(WeaponsPage, { t, snapshot });
      if (page === 'pilot') return h(PilotPage, { t, snapshot, live });
      return h(TrendsPage, { t, points, minutes: data?.status?.historyMinutes ?? 15, historyError });
    })();

    return h('div', { className: 'sct-page' },
      h('style', null, CSS),
      h('header', { className: 'sct-bezelTop' },
        h('div', { className: 'sct-headerLeft' },
          h('h1', { className: 'sct-title' }, t('title')),
          h('div', { className: 'sct-subtitle' }, t('subtitle')),
        ),
        h('div', { className: 'sct-headerRight' },
          h('span', { className: 'sct-statusDot sct-status-' + showCode }, h('span', { className: 'sct-dot' }), t(statusLabelKey(showCode, status))),
          live ? h('span', { className: 'sct-age' }, t('updated', { age: ageText(ageMs), fps: conn.fps ?? 0 })) : null,
          h('button', { type: 'button', className: 'sct-btn', onClick: retry }, t('refresh')),
        ),
      ),
      banner ? h('div', { className: 'sct-banner sct-banner-' + conn.code, role: 'status' },
        h('div', { className: 'sct-bannerRow' },
          h('strong', null, banner),
          (conn.code === 'unauthorized' && page !== 'config') ? h('button', { type: 'button', className: 'sct-btn sct-btnPrimary', onClick: () => setPage('config') }, t('mfd.openConfig')) : null,
        ),
        reason && (conn.code === 'unauthorized' || conn.code === 'incompatible' || conn.code === 'stale') ? h('div', { className: 'sct-note' },
          reason.key ? t(reason.key, reason.vars) : reason.text,
          reason.detail ? h('div', { className: 'sct-sub' }, t('reason.detail', { detail: reason.detail })) : null,
        ) : null,
      ) : null,
      status ? h(AlertBanner, { t, alerts }) : null,

      h('div', { className: 'sct-mfdFrame' },
        h('div', { className: 'sct-mfdScroll sct-mfdScreen' + (page !== 'config' && data && !live ? ' sct-dimmed' : '') },
          pageContent,
          h('footer', { className: 'sct-footer' }, h('div', null, t('footer')), h('div', { className: 'sct-footerNote' }, t('footerNote'))),
        ),
        h('nav', { className: 'sct-mfdNav', 'aria-label': t('title') },
          h('button', { type: 'button', className: 'sct-navArrow', onClick: goPrev, 'aria-label': t('mfd.prev') }, h(ChevronSvg, { dir: 'left' })),
          h('div', { className: 'sct-mfdTitleBar' },
            h('span', { className: 'sct-mfdTitleText' }, t('mfd.' + page)),
            h('span', { className: 'sct-mfdSteps', 'aria-hidden': true }, MFD_PAGES.map((k, i) => h('span', { key: k, className: 'sct-mfdStep' + (i === pageIndex ? ' sct-mfdStepOn' : '') }))),
            h('span', { className: 'sct-mfdTitleCount' }, t('mfd.pageCounter', { n: pageIndex + 1, total: MFD_PAGES.length })),
          ),
          h('button', { type: 'button', className: 'sct-navArrow', onClick: goNext, 'aria-label': t('mfd.next') }, h(ChevronSvg, { dir: 'right' })),
        ),
      ),
    );
  }

  function NavIcon(props) {
    const size = (props && props.size) || 18;
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: 'M4 16a9 9 0 0 1 16 0' }),
      h('path', { d: 'M8 16a5 5 0 0 1 8 0' }),
      h('circle', { cx: 12, cy: 17, r: 1.3, fill: 'currentColor', stroke: 'none' }),
    );
  }

  return function register(NS, PAGE_KEY) {
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const NS = 'dsh-sc-telemetry';
        ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'dsh-sc-telemetry.dict');
        let bound = (k) => (DICT.zh && DICT.zh[k] != null ? DICT.zh[k] : k);
        try { bound = ctx.locale.bind(NS); } catch { /* default zh fallback */ }
        try {
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist', id: 'dsh-sc-telemetry-panel', order: 34,
            label: () => bound('nav'), locale: NS,
          }, (p) => h(NavIcon, { size: p && p.size })));
          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main', key: 'dsh-sc-telemetry-panel', locale: NS,
          }, (p) => h(Panel, { t: p && p.t })));
        } catch (error) {
          try { ctx.logger?.warn?.('[dsh-sc-telemetry] slot registration failed: ' + String(error?.message ?? error)); } catch { /* noop */ }
        }
      },
    };
  };
}
