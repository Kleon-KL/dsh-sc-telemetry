// React factory body for the DSH Web Client plugin (bundled into client.js by scripts/build-client.mjs).
// Pure view helpers live in src/client-helpers.js; DSH module plumbing sits at the bottom.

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
      if (s == null || s === key) {
        const en = (typeof navigator !== 'undefined' && navigator.language && !String(navigator.language).toLowerCase().startsWith('zh')) ? DICT.en : null;
        s = (en && en[key] != null) ? en[key] : (dict[key] ?? key);
      }
      return interpolate(s, vars);
    };
  }
  const enumText = (v, t) => { if (!v || v === 'UNSPECIFIED') return DASH; const k = 'enum.' + v; const s = t(k); return s === k ? String(v) : DASH === s ? DASH : s; };

  // ---------------- Shared MFD vector primitives ----------------

  function ChevronSvg(props) {
    const d = props.dir === 'left' ? 'M14 5 L7 12 L14 19' : 'M10 5 L17 12 L10 19';
    return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'square', strokeLinejoin: 'miter', 'aria-hidden': true },
      h('path', { d }),
    );
  }

  function MfdSegBar(props) {
    if (!isNum(props.ratio)) return null;
    const width = Math.round(Math.max(0, Math.min(1, props.ratio)) * 100);
    return h('div', { className: 'sct-segBar', role: 'presentation' },
      h('span', { className: 'sct-segFill' + (props.tone ? ' sct-tone-' + props.tone : ''), style: { width: width + '%' } }),
    );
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

  // Dotted row with triangle bullet and read-only rectangular slide indicator (span, not an input control).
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
        props.ratio != null ? h('div', { className: 'sct-rowBar' }, h(MfdSegBar, { ratio: props.ratio, tone: props.tone })) : null,
        h('span', { className: 'sct-rowVal' + (props.tone ? ' sct-val-' + props.tone : '') }, props.value),
      ),
    );
  }

  // Tapered wedge ramp gauge with baseline tick marks (low ticks tinted critical) & marker triangle.
  function TaperedRampGauge(props) {
    const r = clampRatio(props.ratio);
    const fillW = rampFillWidth(r, 180);
    const clipId = 'sct-ramp-' + props.id;
    const ticks = [];
    for (let i = 0; i <= 18; i++) {
      const x = 6 + i * 10;
      ticks.push(h('line', {
        key: 't' + i, x1: x, y1: 23, x2: x, y2: i % 6 === 0 ? 29 : 27,
        stroke: i <= 3 ? 'var(--sct-crit)' : 'currentColor',
        strokeWidth: i % 6 === 0 ? 1.4 : 1,
        opacity: i <= 3 ? 0.9 : 0.45,
      }));
    }
    const markerX = r == null ? null : 6 + fillW;
    return h('div', { className: 'sct-ramp' + (props.tone ? ' sct-ramp-' + props.tone : '') },
      h('div', { className: 'sct-rampLead' },
        h('span', { className: 'sct-rampPct' }, props.pctText),
        h('div', { className: 'sct-rampMeta' },
          h('span', { className: 'sct-rampName' }, props.label),
          props.unverified ? h('span', { className: 'sct-tag sct-tagUnv' }, props.unverified) : null,
          props.sub ? h('span', { className: 'sct-rampSub' }, props.sub) : null,
        ),
      ),
      h('svg', { className: 'sct-rampSvg', viewBox: '0 0 194 31', preserveAspectRatio: 'none', role: 'presentation' },
        h('defs', null,
          h('clipPath', { id: clipId }, h('polygon', { points: '6,4 186,20 6,20' })),
        ),
        // Outline wedge
        h('polygon', { points: '6,4 186,20 6,20', fill: 'currentColor', fillOpacity: 0.08, stroke: 'currentColor', strokeOpacity: 0.55, strokeWidth: 1 }),
        // Filled active wedge clipped to width
        r != null ? h('rect', { x: 6, y: 2, width: fillW, height: 20, fill: 'currentColor', fillOpacity: 0.92, clipPath: 'url(#' + clipId + ')' }) : null,
        // Baseline
        h('line', { x1: 6, y1: 21, x2: 186, y2: 21, stroke: 'currentColor', strokeOpacity: 0.65, strokeWidth: 1 }),
        // End cap vertical tick
        h('line', { x1: 186, y1: 4, x2: 186, y2: 21, stroke: 'currentColor', strokeOpacity: 0.65, strokeWidth: 1 }),
        // Baseline ticks
        ticks,
        // Live pointer triangle
        markerX != null ? h('polygon', { points: (markerX - 3) + ',1 ' + (markerX + 3) + ',1 ' + markerX + ',5', fill: 'var(--sct-warn)' }) : null,
      ),
    );
  }

  // Winged VEL scale with tick marks and live pointer cursor.
  function VelocityScaleSvg(props) {
    const spd = isNum(props.speedMps) ? Math.max(0, props.speedMps) : null;
    const ratio = spd == null ? null : clampRatio(spd / 1200);
    const ptrX = ratio == null ? null : 10 + ratio * 180;
    const ticks = [];
    for (let i = 0; i <= 20; i++) {
      const x = 10 + i * 9;
      ticks.push(h('line', {
        key: 'v' + i, x1: x, y1: 25, x2: x, y2: i % 5 === 0 ? 32 : 30,
        stroke: (i === 0 || i === 20) ? 'var(--sct-crit)' : 'currentColor',
        strokeWidth: i % 5 === 0 ? 1.5 : 1,
        opacity: (i === 0 || i === 20) ? 0.9 : 0.55,
      }));
    }
    return h('div', { className: 'sct-velWrap' },
      h('svg', { className: 'sct-velSvg', viewBox: '0 0 200 35', preserveAspectRatio: 'xMidYMid meet', role: 'presentation' },
        h('polygon', { points: '10,8 100,22 10,22', fill: 'currentColor', fillOpacity: 0.24 }),
        h('polygon', { points: '190,8 100,22 190,22', fill: 'currentColor', fillOpacity: 0.24 }),
        h('line', { x1: 10, y1: 6, x2: 10, y2: 23, stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.75 }),
        h('line', { x1: 190, y1: 6, x2: 190, y2: 23, stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.75 }),
        h('line', { x1: 10, y1: 23, x2: 190, y2: 23, stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.85 }),
        h('line', { x1: 100, y1: 4, x2: 100, y2: 23, stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.8 }),
        ticks,
        ptrX != null ? h('g', null,
          h('line', { x1: ptrX, y1: 5, x2: ptrX, y2: 24, stroke: 'var(--sct-warn)', strokeWidth: 1.8 }),
          h('polygon', { points: (ptrX - 3.5) + ',2 ' + (ptrX + 3.5) + ',2 ' + ptrX + ',7', fill: 'var(--sct-warn)' }),
        ) : null,
      ),
      h('span', { className: 'sct-velTag' }, props.label),
    );
  }

  // Compact vertical weapon pips.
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

  // Top-down vector ship silhouette surrounded by curved shield arcs (quad/dual/bubble).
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
      // Subtle targeting crosshair grid
      h('line', { x1: 120, y1: 12, x2: 120, y2: 182, stroke: 'currentColor', strokeOpacity: 0.1, strokeDasharray: '2 4' }),
      h('line', { x1: 18, y1: 97, x2: 222, y2: 97, stroke: 'currentColor', strokeOpacity: 0.1, strokeDasharray: '2 4' }),

      // Shield arcs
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

      // Top-down delta fighter silhouette (tinted by hull integrity)
      h('g', { transform: 'translate(120, 97)', className: 'sct-shipSil' },
        h('path', {
          d: 'M0 -42 L9 -24 L13 -4 L38 24 L34 32 L14 20 L10 34 L4 34 L3 26 L-3 26 L-4 34 L-10 34 L-14 20 L-34 32 L-38 24 L-13 -4 L-9 -24 Z',
          fill: schematic.hullTone === 'crit' ? 'var(--sct-crit)' : schematic.hullTone === 'warn' ? 'var(--sct-warn)' : 'var(--sct-accent)',
          fillOpacity: 0.24,
          stroke: schematic.hullTone === 'crit' ? 'var(--sct-crit)' : schematic.hullTone === 'warn' ? 'var(--sct-warn)' : 'var(--sct-accent)',
          strokeWidth: 1.3,
        }),
        // Cockpit canopy + wing engines
        h('ellipse', { cx: 0, cy: -14, rx: 4, ry: 8, fill: 'currentColor', fillOpacity: 0.35 }),
        h('line', { x1: -10, y1: 6, x2: -10, y2: 24, stroke: 'currentColor', strokeOpacity: 0.5, strokeWidth: 1.5 }),
        h('line', { x1: 10, y1: 6, x2: 10, y2: 24, stroke: 'currentColor', strokeOpacity: 0.5, strokeWidth: 1.5 }),
      ),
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

  // ---------------- MFD Pages ----------------

  function QuantumModule(props) {
    const { t, qt } = props;
    if (!qt || !qt.visible) return null;
    const stateLabel = qt.state ? t('qt.state.' + qt.state) : DASH;
    const stateClass = qt.state === 'TRAVELING' ? 'sct-indActive' : (qt.state === 'ALIGNING' || qt.state === 'COOLDOWN') ? 'sct-indWarn' : '';
    return h('div', { className: 'sct-mfdBlock sct-qtBlock' },
      h('div', { className: 'sct-blockHead' },
        h('span', { className: 'sct-blockTitle' }, '▸ ' + t('qt.title')),
        h('span', { className: 'sct-ind ' + stateClass }, stateLabel),
      ),
      h(MfdDataRow, { label: t('qt.spool'), value: qt.spoolText, ratio: qt.spoolRatio, tone: qt.state === 'TRAVELING' ? '' : 'warn' }),
      h(MfdDataRow, { label: t('qt.calibration'), value: qt.calibrationText, ratio: qt.calibrationRatio }),
      (qt.showDestination && (qt.destinationName || qt.destinationId)) ? h('div', { className: 'sct-qtDest' },
        h('span', { className: 'sct-label' }, t('qt.destination')),
        h('strong', { className: 'sct-qtDestName' }, qt.destinationName || qt.destinationId),
        (qt.destinationId && qt.destinationName) ? h('span', { className: 'sct-sub' }, t('qt.destinationId') + ': ' + qt.destinationId) : null,
      ) : null,
      qt.showTravelStats ? h('div', { className: 'sct-qtStats' },
        h('div', { className: 'sct-tapeCell' }, h('span', { className: 'sct-label' }, t('qt.eta')), h('span', { className: 'sct-tapeVal' }, qt.etaText)),
        h('div', { className: 'sct-tapeCell' }, h('span', { className: 'sct-label' }, t('qt.distance')), h('span', { className: 'sct-tapeVal' }, qt.distanceText)),
      ) : null,
    );
  }

  function FlightPage(props) {
    const { t, snapshot } = props;
    if (!snapshot?.ship) return h('div', { className: 'sct-empty' }, t('ship.noShip'));
    const s = snapshot.ship;
    const f = s.flight;
    const titleInfo = shipTitle(s);
    const masterMode = s.masterMode?.mode ?? null;
    const spooled = s.masterMode?.spooled === true;
    const qt = quantumTravelOf(s);
    const w = weaponsOf(snapshot);
    const indicators = flightIndicatorsOf(s);
    const title = titleInfo.name ?? t('ship.unnamed');
    const meta = [titleInfo.manufacturer, titleInfo.className, enumText(s.type ?? null, t)].filter((x) => x && x !== DASH).join(' · ');
    const opMode = snapshot.pilot?.operatorMode && snapshot.pilot.operatorMode !== 'UNSPECIFIED' ? enumText(snapshot.pilot.operatorMode, t) : null;
    const modeClass = masterMode === 'NAVIGATION' ? 'sct-modeNav' : masterMode === 'SCM' ? 'sct-modeScm' : '';
    const spdVal = isNum(f?.speedMps) ? num(f.speedMps, 0) : DASH;
    const spdKmh = isNum(f?.speedMps) ? kmh(f.speedMps) : null;
    const gVal = isNum(f?.gCurrent) ? num(f.gCurrent, 1) + ' G' : DASH;
    const gPeak = isNum(f?.gMax) ? t('gauge.gPeak', { v: num(f.gMax, 1) }) : null;

    return h('div', { className: 'sct-stack' },
      // Ship identity strip
      h('div', { className: 'sct-idStrip' },
        h('div', { className: 'sct-idName' }, title),
        h('div', { className: 'sct-idMeta' }, meta || DASH),
      ),

      // HUD Flight Cluster
      h('div', { className: 'sct-hudCluster' },
        h('div', { className: 'sct-hudLeft' },
          h('div', { className: 'sct-hudModes' },
            h('span', { className: 'sct-modeBadge ' + modeClass }, enumText(masterMode, t) + (spooled ? '*' : '')),
            opMode ? h('span', { className: 'sct-modeSub' }, opMode) : null,
          ),
          h(WeaponPipsSvg, { weapons: w.weapons }),
        ),
        h(VelocityScaleSvg, { speedMps: f?.speedMps, gCurrent: f?.gCurrent, gMax: f?.gMax, label: t('mfd.vel') }),
        h('div', { className: 'sct-hudRight' },
          h('div', { className: 'sct-hudBigRow' },
            h('span', { className: 'sct-hudUnit' }, 'M/S'),
            h('span', { className: 'sct-hudBig' }, spdVal),
          ),
          h('div', { className: 'sct-hudSubRow' },
            h('span', { className: isNum(f?.gCurrent) && f.gCurrent > 8 ? 'sct-val-warn' : '' }, gVal),
            gPeak ? h('span', { className: 'sct-sub' }, gPeak) : null,
          ),
          spdKmh ? h('div', { className: 'sct-sub' }, spdKmh) : null,
        ),
      ),

      // Compact tape row: HDG / ALT / R-ALT / V-SPD / ATMO
      h('div', { className: 'sct-tapeGrid' },
        h('div', { className: 'sct-tapeCell' },
          h('span', { className: 'sct-label' }, t('mfd.hdg')),
          h('span', { className: 'sct-tapeVal' }, headingText(f?.headingDeg)),
          isNum(f?.headingDeg) ? h('span', { className: 'sct-sub' }, compassDir(f.headingDeg)) : null,
        ),
        h('div', { className: 'sct-tapeCell' }, h('span', { className: 'sct-label' }, t('mfd.alt')), h('span', { className: 'sct-tapeVal' }, metres(f?.altitudeM))),
        h('div', { className: 'sct-tapeCell' }, h('span', { className: 'sct-label' }, t('mfd.ralt')), h('span', { className: 'sct-tapeVal' }, metres(f?.radarAltitudeM))),
        h('div', { className: 'sct-tapeCell' }, h('span', { className: 'sct-label' }, t('mfd.vspd')), h('span', { className: 'sct-tapeVal' }, mps(f?.verticalSpeedMps, 1))),
        h('div', { className: 'sct-tapeCell' },
          h('span', { className: 'sct-label' }, t('mfd.atmo') + '*'),
          h('span', { className: 'sct-tapeVal' }, isNum(f?.atmosphericDensity) ? num(f.atmosphericDensity, 4) : DASH),
          h('span', { className: 'sct-sub' }, 'kg/m³'),
        ),
      ),

      // Tapered reserve gauges
      h('div', { className: 'sct-mfdBlock' },
        h(TaperedRampGauge, {
          id: 'h2', label: t('mfd.h2'), pctText: pct(f?.hydrogenPct, 0), ratio: isNum(f?.hydrogenPct) ? f.hydrogenPct / 100 : null,
          tone: isNum(f?.hydrogenPct) && f.hydrogenPct < 15 ? 'warn' : '',
        }),
        h(TaperedRampGauge, {
          id: 'qt', label: t('mfd.qt'), pctText: pct(f?.quantumPct, 0), ratio: isNum(f?.quantumPct) ? f.quantumPct / 100 : null,
          unverified: t('unverified'),
        }),
        f?.boost ? h(TaperedRampGauge, {
          id: 'aft', label: t('mfd.aft'), pctText: pct(isNum(f.boost.reserves) ? f.boost.reserves * 100 : null, 0),
          ratio: f.boost.reserves, sub: f.boost.engaged ? t('gauge.boostOn') : t('gauge.boostOff'),
          tone: f.boost.critical ? 'crit' : '', unverified: t('unverified'),
        }) : null,
      ),

      // Quantum Travel (strictly NAV mode only)
      h(QuantumModule, { t, qt }),

      // Bottom flush indicator strip
      indicators.length ? h('div', { className: 'sct-indStrip' },
        indicators.map((ind) => h('span', { key: ind.key, className: 'sct-ind' + (ind.on ? ' sct-indOn' : '') }, ind.label)),
      ) : null,
    );
  }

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

    return h('div', { className: 'sct-stack' },
      h(MfdSubTabs, {
        active: sysTab,
        onSelect: onSysTab,
        tabs: [
          { key: 'self', label: t('mfd.sub.selfStatus') },
          { key: 'power', label: t('mfd.sub.powerIfcs') },
        ],
      }),

      sysTab === 'self' ? h('div', { className: 'sct-stack' },
        // Stacked shield/hull numeric boxes + center vector schematic
        h('div', { className: 'sct-schStage' },
          h('div', { className: 'sct-bigStack' },
            h('div', { className: 'sct-bigBox sct-bigBoxSolid' + (sch.overallTone ? ' sct-tone-' + sch.overallTone : '') },
              h('span', { className: 'sct-bigNum' }, sch.overallText),
              h('span', { className: 'sct-bigLbl' }, t('mfd.shieldShort')),
            ),
            h('div', { className: 'sct-bigBox sct-bigBoxOutline' + (sch.hullTone ? ' sct-tone-' + sch.hullTone : '') },
              h('span', { className: 'sct-bigNum' }, sch.hullText),
              h('span', { className: 'sct-bigLbl' }, t('mfd.hullShort')),
            ),
          ),
          h('div', { className: 'sct-schCanvas' },
            h(ShieldSchematicSvg, { schematic: sch, t }),
          ),
        ),

        // Exterior state row
        h('div', { className: 'sct-indStrip' },
          h('span', { className: 'sct-ind' + (doors?.openState === 'OPENED' ? ' sct-indOn' : '') }, t('ship.doors') + ' ' + doorsText),
          h('span', { className: 'sct-ind' + (lightsOn === true ? ' sct-indOn' : '') }, t('ship.extLights') + ' ' + extLightsText),
          transformation ? h('span', { className: 'sct-ind' + ((transformation === 'DEPLOYED' || transformation === 'DEPLOYING') ? ' sct-indOn' : '') }, t('ship.transformation') + ' ' + enumText(transformation, t)) : null,
        ),

        // Annunciator matrix
        h('div', { className: 'sct-mfdBlock' },
          h('div', { className: 'sct-blockTitle' }, '▸ ' + t('mfd.annunciators')),
          lights.length ? h('div', { className: 'sct-annGrid' },
            lights.map((l) => h('div', { key: l.key, className: 'sct-annTile' + (l.on ? ' sct-annOn' : '') },
              h('span', { className: 'sct-annKey' }, String(l.label || l.key || '').toUpperCase() + (l.unverified ? '*' : '')),
              h('span', { className: 'sct-annState' }, l.on ? enumText(l.state, t) : t('lights.ok')),
            )),
          ) : h('div', { className: 'sct-muted' }, t('empty')),
          lights.length ? h('div', { className: 'sct-note' }, t('lights.note')) : null,
        ),
      ) : h('div', { className: 'sct-stack' },
        // Dotted toggle rows for Power & IFCS
        h('div', { className: 'sct-mfdBlock' },
          h('div', { className: 'sct-blockTitle' }, '▸ ' + t('mfd.powerGroup')),
          power.length ? power.map((p) => h(MfdToggleRow, {
            key: p.key, label: t('power.' + p.key), on: p.on, sub: p.on ? t('on') : t('off'),
          })) : h('div', { className: 'sct-muted' }, t('empty')),
        ),
        ifcs.length ? h('div', { className: 'sct-mfdBlock' },
          h('div', { className: 'sct-blockTitle' }, '▸ ' + t('mfd.ifcsGroup')),
          ifcs.map((i) => h(MfdToggleRow, {
            key: i.key, label: t('ifcs.' + i.key), on: i.active, standby: !i.active && i.enabled,
            sub: i.active ? t('ifcs.active') : i.enabled ? t('ifcs.standby') : t('off'),
          })),
        ) : null,
      ),
    );
  }

  function WeaponsPage(props) {
    const { t, snapshot } = props;
    const w = weaponsOf(snapshot);
    if (!w.present) return h('div', { className: 'sct-empty' }, t('weapons.noWeapons'));
    const presetText = w.presetName || (w.presetIndex != null ? '#' + w.presetIndex : DASH);
    return h('div', { className: 'sct-stack' },
      h('div', { className: 'sct-wpnHead' },
        h('div', { className: 'sct-wpnHeadLeft' },
          h('span', { className: 'sct-label' }, t('weapons.preset')),
          h('div', { className: 'sct-idName' }, presetText),
          h(WeaponPipsSvg, { weapons: w.weapons }),
        ),
        // Stacked right-aligned DECOY / NOISE readouts
        h('div', { className: 'sct-cmStack' },
          h('div', { className: 'sct-cmRow' }, h('span', { className: 'sct-cmNum' }, w.decoy != null ? String(w.decoy) : DASH), h('span', { className: 'sct-cmLbl' }, t('weapons.decoy'))),
          h('div', { className: 'sct-cmRow' }, h('span', { className: 'sct-cmNum' }, w.noise != null ? String(w.noise) : DASH), h('span', { className: 'sct-cmLbl' }, t('weapons.noise'))),
        ),
      ),
      h('div', { className: 'sct-mfdBlock' },
        h('div', { className: 'sct-blockHead' },
          h('span', { className: 'sct-blockTitle' }, '▸ ' + t('weapons.title')),
          h('span', { className: 'sct-sub' }, t('weapons.readOnly')),
        ),
        w.weapons.length ? w.weapons.map((item) =>
          h('div', { key: item.key, className: 'sct-row' },
            h('div', { className: 'sct-rowLeft' },
              h('span', { className: 'sct-rowBullet', 'aria-hidden': true }, '▸'),
              h('span', { className: 'sct-rowLabel sct-wpnName' }, item.name || DASH),
              item.containedInPreset ? h('span', { className: 'sct-tag sct-tagAccent' }, t('weapons.inPreset')) : null,
            ),
            h('div', { className: 'sct-rowRight' },
              h('span', { className: 'sct-ind' + (item.isPowered ? ' sct-indOn' : '') }, item.isPowered ? t('weapons.powered') : t('weapons.unpowered')),
              h('span', { className: 'sct-ind' + (item.readyToFire ? ' sct-indActive' : '') }, item.readyToFire ? t('weapons.ready') : t('weapons.notReady')),
            ),
          ),
        ) : h('div', { className: 'sct-muted' }, t('weapons.emptyList')),
      ),
    );
  }

  function PilotPage(props) {
    const { t, snapshot } = props;
    const p = snapshot?.pilot;
    if (!p) return h('div', { className: 'sct-empty' }, t('pilot.noPilot'));
    const place = pilotPlaceOf(p);
    return h('div', { className: 'sct-stack' },
      place.length ? h('div', { className: 'sct-indStrip' },
        p.locomotion && p.locomotion !== 'UNSPECIFIED' ? h('span', { className: 'sct-ind sct-indOn' }, enumText(p.locomotion, t)) : null,
        p.crewRole && p.crewRole !== 'UNSPECIFIED' ? h('span', { className: 'sct-ind sct-indOn' }, enumText(p.crewRole, t)) : null,
        p.operatorMode && p.operatorMode !== 'UNSPECIFIED' ? h('span', { className: 'sct-ind sct-indActive' }, t('pilot.operatorMode') + ': ' + enumText(p.operatorMode, t)) : null,
        p.seatName ? h('span', { className: 'sct-ind' }, p.seatName) : null,
      ) : null,
      h('div', { className: 'sct-mfdBlock' },
        h('div', { className: 'sct-blockTitle' }, '▸ ' + t('pilot.title')),
        pilotCardsOf(snapshot).map((c) => h(MfdDataRow, {
          key: c.key,
          label: t('pilot.' + c.key),
          value: c.value,
          ratio: c.ratio,
          tone: c.tone,
          sub: c.subKey ? t('pilot.' + c.subKey) : null,
          unverified: c.unverified ? t('unverified') : null,
        })),
      ),
    );
  }

  function TrendsPage(props) {
    const { t, points, minutes, historyError } = props;
    const cards = trendCards(points);
    const unitOf = (k) => t('trend.unit.' + k);
    return h('div', { className: 'sct-stack' },
      h('div', { className: 'sct-blockHead' },
        h('span', { className: 'sct-blockTitle' }, '▸ ' + t('trend.title', { minutes })),
        historyError ? h('span', { className: 'sct-note' }, t('trend.error')) : null,
      ),
      h('div', { className: 'sct-trends' }, cards.map((c) => h('div', { key: c.key, className: 'sct-mfdBlock sct-trend' },
        h('div', { className: 'sct-blockHead' },
          h('span', { className: 'sct-label' }, t('trend.' + c.key)),
          h('span', { className: 'sct-sub' }, c.samples >= 2 ? c.fmt(c.min) + ' – ' + c.fmt(c.max) + ' ' + unitOf(c.key) : ''),
        ),
        c.samples >= 2 ? h('svg', { viewBox: '0 0 260 46', preserveAspectRatio: 'none', className: 'sct-spark', role: 'img', 'aria-label': t('trend.' + c.key) },
          h('line', { x1: 0, y1: 12, x2: 260, y2: 12, stroke: 'currentColor', strokeOpacity: 0.14, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke' }),
          h('line', { x1: 0, y1: 23, x2: 260, y2: 23, stroke: 'currentColor', strokeOpacity: 0.14, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke' }),
          h('line', { x1: 0, y1: 34, x2: 260, y2: 34, stroke: 'currentColor', strokeOpacity: 0.14, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke' }),
          h('polyline', { points: c.points, fill: 'none', stroke: 'currentColor', strokeWidth: '1.8', vectorEffect: 'non-scaling-stroke' }),
        ) : h('div', { className: 'sct-muted sct-trendEmpty' }, t('trend.needMore')),
      ))),
    );
  }

  function GameDebugSection(props) {
    const { t, snapshot, debugEnabled, onToggleDebug } = props;
    const g = gameViewOf(snapshot);
    const d = g.debug;
    return h('details', { className: 'sct-mfdBlock sct-details' },
      h('summary', null, t('debug.summary')),
      h('div', { className: 'sct-detailBody' },
        h('div', { className: 'sct-debugBar' },
          h('button', { type: 'button', className: 'sct-btn' + (debugEnabled ? ' sct-btnPrimary' : ''), onClick: onToggleDebug }, debugEnabled ? t('debug.toggleOff') : t('debug.toggleOn')),
        ),
        !debugEnabled ? h('div', { className: 'sct-note' }, t('debug.disabledHint')) : h('div', { className: 'sct-stack' },
          h('div', { className: 'sct-debugGroup' },
            h('div', { className: 'sct-blockTitle' }, '▸ ' + t('debug.session')),
            h(MfdDataRow, { label: t('debug.state'), value: enumText(g.state, t) }),
            h(MfdDataRow, { label: t('debug.gameMode'), value: g.gameMode ?? DASH }),
            h(MfdDataRow, { label: t('debug.pauseMenu'), value: g.menuOpen === true ? t('debug.menuOpen') : g.menuOpen === false ? t('debug.menuClosed') : DASH }),
          ),
          !d ? h('div', { className: 'sct-note' }, t('debug.noGameDebug')) : h('div', { className: 'sct-stack' },
            h('div', { className: 'sct-debugGroup' },
              h('div', { className: 'sct-blockTitle' }, '▸ ' + t('debug.clientPerf')),
              h(MfdDataRow, { label: t('debug.clientFps'), value: d.fps }),
              h(MfdDataRow, { label: t('debug.frameTime'), value: d.frameTimeMs }),
              h(MfdDataRow, { label: t('debug.threads'), value: d.mainThreadMs + ' / ' + d.renderThreadMs }),
              h(MfdDataRow, { label: t('debug.gpu'), value: d.gpuMs }),
              h(MfdDataRow, { label: t('debug.vram'), value: d.vram, ratio: d.vramRatio }),
            ),
            h('div', { className: 'sct-debugGroup' },
              h('div', { className: 'sct-blockTitle' }, '▸ ' + t('debug.serverPerf')),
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
      const load = async () => {
        if (busy.current) return;
        busy.current = true;
        try {
          const r = await fetch(API + '/snapshot' + (debugRef.current ? '?debug=1' : ''), { cache: 'no-store', credentials: 'same-origin' });
          const j = await r.json();
          if (!alive) return;
          if (!r.ok || !j || j.ok !== true) throw new Error('bad response');
          setData(j); setError(null); setFetchedAt(Date.now()); tickRef.current += 1;
          if (tickRef.current === 1 || tickRef.current % 8 === 0) {
            try {
              const hr = await fetch(API + '/history', { cache: 'no-store', credentials: 'same-origin' });
              const hj = await hr.json();
              if (alive && hr.ok && hj?.ok === true) { setPoints(Array.isArray(hj.points) ? hj.points : []); setHistoryError(null); }
              else if (alive) setHistoryError('history');
            } catch { if (alive) setHistoryError('history'); }
          }
        } catch (e) {
          if (alive) { setError(String(e?.message ?? e)); setData((prev) => prev ? { ...prev, status: null, snapshot: null, alerts: { active: [], recent: [] } } : null); }
        } finally { busy.current = false; }
      };
      const start = () => { if (timer == null) { load(); timer = setInterval(load, 500); } };
      const stop = () => { if (timer != null) { clearInterval(timer); timer = null; } };
      const onVis = () => { if (document.visibilityState === 'hidden') stop(); else start(); };
      if (document.visibilityState !== 'hidden') start();
      document.addEventListener('visibilitychange', onVis);
      return () => { alive = false; stop(); document.removeEventListener('visibilitychange', onVis); };
    }, [nonce]);

    const conn = connectionOf(data);
    const snapshot = data?.snapshot ?? null;
    const status = data?.status ?? null;
    const alerts = data?.alerts ?? { active: [], recent: [] };
    const live = conn.live;
    const loading = !data && !error;
    const showCode = loading ? 'connecting' : conn.code;
    const banner = !loading && conn.code !== 'live' ? t('status.' + conn.code) : null;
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

    const submit = async (event) => {
      if (event && event.preventDefault) event.preventDefault();
      const bad = passphraseProblem(secret);
      if (bad) { setNotice({ ok: false, key: 'credential.err.' + bad }); return; }
      if (saving) return;
      setSaving(true); setNotice(null);
      try {
        const r = await fetch(API + '/credential', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'save', passphrase: secret, remember: effectiveRemember }) });
        const j = await r.json();
        if (j && j.ok === true) { setSecret(''); setNotice({ ok: true, key: j.remembered ? 'credential.savedStored' : 'credential.savedMemory' }); setNonce((n) => n + 1); }
        else setNotice({ ok: false, key: 'credential.err.' + ((j && j.code) || 'unknown') });
      } catch (e) { setNotice({ ok: false, key: 'credential.err.network' }); }
      finally { setSaving(false); }
    };
    const clearPass = async () => {
      if (saving) return;
      setSaving(true); setNotice(null);
      try {
        const r = await fetch(API + '/credential', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'clear' }) });
        const j = await r.json();
        if (j && j.ok === true) { setSecret(''); setNotice({ ok: true, key: j.cleared ? 'credential.cleared' : 'credential.nothingToClear' }); setNonce((n) => n + 1); }
        else setNotice({ ok: false, key: 'credential.err.' + ((j && j.code) || 'unknown') });
      } catch (e) { setNotice({ ok: false, key: 'credential.err.network' }); }
      finally { setSaving(false); }
    };

    const credentialPanel = h('form', { className: 'sct-mfdBlock sct-cred', onSubmit: submit, autoComplete: 'off' },
      h('div', { className: 'sct-blockTitle' }, '▸ ' + t('credential.title')),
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
          h('details', { className: 'sct-mfdBlock sct-details' }, h('summary', null, t('details')),
            h('div', { className: 'sct-detailBody' }, status ? statusRowsOf(status).map((row) => h(MfdDataRow, { key: row.labelKey, label: t('details.' + row.labelKey), value: row.isKey ? t('details.' + row.value) : row.value })) : h('div', { className: 'sct-muted' }, t('empty'))),
          ),
          h(GameDebugSection, { t, snapshot, debugEnabled, onToggleDebug: toggleDebug }),
        );
      }
      if (!data && !error) return h('div', { className: 'sct-empty' }, t('loading'));
      if (!data && error) return h('div', { className: 'sct-empty' }, t('status.error'));
      if (data && !status && error) return h('div', { className: 'sct-empty' }, t('status.error'));
      if (!snapshot && live && page !== 'trends') return h('div', { className: 'sct-empty' }, t('empty'));
      if (page === 'flight') return h(FlightPage, { t, snapshot });
      if (page === 'systems') return h(SystemsPage, { t, snapshot, sysTab, onSysTab: setSysTab });
      if (page === 'weapons') return h(WeaponsPage, { t, snapshot });
      if (page === 'pilot') return h(PilotPage, { t, snapshot });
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
          h('span', { className: 'sct-statusDot sct-status-' + showCode }, h('span', { className: 'sct-dot' }), t('status.' + showCode)),
          live ? h('span', { className: 'sct-age' }, t('updated', { age: ageText(ageMs), fps: conn.fps ?? 0 })) : null,
          h('button', { type: 'button', className: 'sct-btn', onClick: retry }, t('refresh')),
        ),
      ),
      banner ? h('div', { className: 'sct-banner sct-banner-' + conn.code, role: 'status' },
        h('div', { className: 'sct-bannerRow' },
          h('strong', null, banner),
          (conn.code === 'unauthorized' && page !== 'config') ? h('button', { type: 'button', className: 'sct-btn sct-btnPrimary', onClick: () => setPage('config') }, t('mfd.openConfig')) : null,
        ),
        status?.reason && (conn.code === 'unauthorized' || conn.code === 'incompatible' || conn.code === 'stale') ? h('div', { className: 'sct-note' }, status.reason) : null,
      ) : null,
      data ? h(AlertBanner, { t, alerts }) : null,

      // Unified MFD Screen Frame
      h('div', { className: 'sct-mfdFrame' },
        h('div', { className: 'sct-mfdScroll sct-mfdScreen' + (page !== 'config' && data && !live ? ' sct-dimmed' : '') },
          pageContent,
          h('footer', { className: 'sct-footer' }, h('div', null, t('footer')), h('div', { className: 'sct-footerNote' }, t('footerNote'))),
        ),
        // Flush bottom MFD navigation bar: [ < ] [ SOLID INVERTED TITLE ] [ > ]
        h('nav', { className: 'sct-mfdNav', 'aria-label': t('title') },
          h('button', { type: 'button', className: 'sct-navArrow', onClick: goPrev, 'aria-label': t('mfd.prev') }, h(ChevronSvg, { dir: 'left' })),
          h('div', { className: 'sct-mfdTitleBar' },
            h('span', { className: 'sct-mfdTitleText' }, t('mfd.' + page)),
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
