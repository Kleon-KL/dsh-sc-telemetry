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

  function Meter(props) {
    if (!isNum(props.ratio)) return null;
    const width = Math.round(Math.max(0, Math.min(1, props.ratio)) * 100);
    return h('div', { className: 'sct-meter', role: 'presentation' }, h('span', { className: 'sct-meterFill ' + (props.tone ? 'sct-tone-' + props.tone : ''), style: { width: width + '%' } }));
  }

  function StatCard(props) {
    const { t } = props;
    return h('div', { className: 'sct-card sct-stat' + (props.tone ? ' sct-tone-' + props.tone : '') },
      h('div', { className: 'sct-cardHead' }, h('span', { className: 'sct-label' }, props.label), props.unverified ? h('span', { className: 'sct-badge sct-badge-unv' }, t('unverified')) : null),
      h('div', { className: 'sct-value' }, props.value),
      props.sub ? h('div', { className: 'sct-sub' }, props.sub) : null,
      h(Meter, { ratio: props.ratio, tone: props.tone }),
    );
  }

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

  function Chips(props) { return h('div', { className: 'sct-chips' }, props.items.map((it) => h('span', { key: it.key, className: 'sct-chip' + (it.on ? ' sct-chipOn' : '') }, it.label + ' ' + it.text))); }

  function ShipSection(props) {
    const { t, snapshot } = props;
    const v = buildShipView(snapshot);
    if (!snapshot?.ship) {
      return h('div', { className: 'sct-empty' }, t('ship.noShip'));
    }
    const title = v.title.name ?? t('ship.unnamed');
    const labelOf = (k) => t('gauge.' + k);
    return h('div', { className: 'sct-stack' },
      h('div', { className: 'sct-hero' },
        h('div', { className: 'sct-heroMain' },
          h('div', { className: 'sct-heroName' }, title),
          h('div', { className: 'sct-heroSub' }, [v.title.className, enumText(v.type, t)].filter(Boolean).join(' · ')),
        ),
        h('div', { className: 'sct-heroChips' },
          h('span', { className: 'sct-pill' }, t('ship.masterMode') + ' ' + enumText(v.masterMode, t) + (v.spooled ? ' · ' + t('ship.spooled') : '')),
          h('span', { className: 'sct-pill' }, v.landed === true ? t('ship.landed') : v.landed === false ? t('ship.airborne') : t('ship.unknown')),
          h('span', { className: 'sct-pill' }, t('ship.gear') + ' ' + enumText(v.gear, t)),
          v.vtol ? h('span', { className: 'sct-pill' }, 'VTOL ' + enumText(v.vtol, t)) : null,
        ),
      ),
      h('div', { className: 'sct-grid' }, v.gauges.map((g) => h(StatCard, {
        key: g.key, t, label: labelOf(g.key), value: g.value, tone: g.tone, ratio: g.ratio, unverified: g.unverified,
        sub: g.subKey ? t('gauge.' + g.subKey, g.subVars) : g.sub,
      }))),
      h('div', { className: 'sct-heroChips' }, v.faces.length ? v.faces.map((f) => h('span', { key: f.key, className: 'sct-face' }, t('ship.face', { n: Number(f.key) + 1 }) + ' ' + f.value, h(Meter, { ratio: f.ratio }))) : h('span', { className: 'sct-muted' }, t('ship.noFaces'))),
      h('div', { className: 'sct-split' },
        h('div', { className: 'sct-card' },
          h('div', { className: 'sct-cardTitle' }, t('ship.power')),
          v.power.length ? h(Chips, { items: v.power.map((p) => ({ key: p.key, on: p.on, label: t('power.' + p.key), text: p.on ? t('on') : t('off') })) }) : h('div', { className: 'sct-muted' }, t('empty')),
        ),
        h('div', { className: 'sct-card' },
          h('div', { className: 'sct-cardTitle' }, t('ship.lights')),
          v.lights.length ? h('div', { className: 'sct-lights' }, v.lights.map((l) => h('span', { key: l.key, className: 'sct-light' + (l.on ? ' sct-lightOn' : '') },
            l.label + ' · ' + (l.on ? enumText(l.state, t) : t('lights.ok')) + (l.unverified ? '*' : ''),
          ))) : h('div', { className: 'sct-muted' }, t('empty')),
          v.lights.length ? h('div', { className: 'sct-note' }, t('lights.note')) : null,
        ),
      ),
      v.ifcs.length ? h('div', { className: 'sct-card' },
        h('div', { className: 'sct-cardTitle' }, t('ship.ifcs')),
        h(Chips, { items: v.ifcs.map((i) => ({ key: i.key, on: i.active, label: t('ifcs.' + i.key), text: i.active ? t('ifcs.active') : i.enabled ? t('ifcs.standby') : t('off') })) }),
      ) : null,
    );
  }

  function PilotSection(props) {
    const { t, snapshot } = props;
    const p = snapshot?.pilot;
    if (!p) return h('div', { className: 'sct-empty' }, t('pilot.noPilot'));
    const place = pilotPlaceOf(p).map((x) => enumText(x, t));
    return h('div', { className: 'sct-grid sct-gridTight' },
      pilotCardsOf(snapshot).map((c) => h(StatCard, { key: c.key, t, label: t('pilot.' + c.key), value: c.value, ratio: c.ratio, tone: c.tone, unverified: c.unverified, sub: c.subKey ? t('pilot.' + c.subKey) : null })),
      place.length ? h('div', { className: 'sct-place' }, h('span', { className: 'sct-label' }, t('pilot.place')), h('span', null, place.join(' · '))) : null,
    );
  }

  function TrendsSection(props) {
    const { t, points } = props;
    const cards = trendCards(points);
    const unitOf = (k) => t('trend.unit.' + k);
    return h('div', { className: 'sct-trends' }, cards.map((c) => h('div', { key: c.key, className: 'sct-card sct-trend' },
      h('div', { className: 'sct-cardHead' }, h('span', { className: 'sct-label' }, t('trend.' + c.key)), h('span', { className: 'sct-sub' }, c.samples >= 2 ? c.fmt(c.min) + ' – ' + c.fmt(c.max) + ' ' + unitOf(c.key) : '')),
      c.samples >= 2 ? h('svg', { viewBox: '0 0 260 46', preserveAspectRatio: 'none', className: 'sct-spark', role: 'img', 'aria-label': t('trend.' + c.key) }, h('polyline', { points: c.points, fill: 'none', stroke: 'currentColor', strokeWidth: '1.8', vectorEffect: 'non-scaling-stroke' })) : h('div', { className: 'sct-muted sct-trendEmpty' }, t('trend.needMore')),
    )));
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
    const busy = useRef(false);
    const tickRef = useRef(0);

    useEffect(() => {
      let alive = true;
      let timer = null;
      const load = async () => {
        if (busy.current) return;
        busy.current = true;
        try {
          const r = await fetch(API + '/snapshot', { cache: 'no-store', credentials: 'same-origin' });
          const j = await r.json();
          if (!alive) return;
          if (!r.ok || !j || j.ok !== true) throw new Error('bad response');
          setData(j); setError(null); setFetchedAt(Date.now()); tickRef.current += 1;
          if (tickRef.current % 8 === 0) {
            try {
              const hr = await fetch(API + '/history', { cache: 'no-store', credentials: 'same-origin' });
              const hj = await hr.json();
              if (alive && hr.ok && hj?.ok === true) { setPoints(Array.isArray(hj.points) ? hj.points : []); setHistoryError(null); }
            } catch { if (alive) setHistoryError('history'); }
          }
        } catch (e) {
          if (alive) { setError(String(e?.message ?? e)); setData((prev) => prev ? { ...prev, status: null } : null); }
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
    const showCode = loading ? 'connecting' : conn.code; // no false "cannot reach plugin" flash before the first reply
    const banner = !loading && conn.code !== 'live' ? t('status.' + conn.code) : null;
    const ageMs = isNum(conn.ageMs) && fetchedAt ? conn.ageMs + Math.max(0, Date.now() - fetchedAt) : conn.ageMs;
    const pinfo = data?.passphrase ?? (status ? { configured: status.hasPassphrase === true, source: status.passphraseSource, canSave: false, canClear: false } : null);
    const problem = secret ? passphraseProblem(secret) : null;
    const cannotSave = !!pinfo && pinfo.canSave === false;

    const retry = useCallback(() => { setNonce((n) => n + 1); }, []);
    const submit = async (event) => {
      if (event && event.preventDefault) event.preventDefault();
      const bad = passphraseProblem(secret);
      if (bad) { setNotice({ ok: false, key: 'credential.err.' + bad }); return; }
      if (saving) return;
      setSaving(true); setNotice(null);
      try {
        const r = await fetch(API + '/credential', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'save', passphrase: secret, remember: remember !== false }) });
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

    const credentialPanel = h('form', { className: 'sct-card sct-cred', onSubmit: submit, autoComplete: 'off' },
      h('div', { className: 'sct-cardTitle' }, t('credential.title')),
      h('div', { className: 'sct-credState' },
        h('span', { className: 'sct-label' }, t('credential.current') + ' '),
        h('strong', null, t(passphraseSourceKey(pinfo))),
      ),
      cannotSave ? h('div', { className: 'sct-note' }, t('credential.noStore')) : null,
      h('div', { className: 'sct-credRow' },
        h('input', { type: 'password', name: 'sc-telemetry-passphrase', className: 'sct-input', value: secret, onChange: (e) => setSecret(e.target.value), placeholder: t('credential.placeholder'), autoComplete: 'new-password', spellCheck: false, maxLength: 1024, disabled: saving, 'aria-label': t('credential.inputLabel') }),
        h('button', { type: 'submit', className: 'sct-btn sct-btnPrimary', disabled: saving || !!problem || cannotSave || !secret }, saving ? t('credential.saving') : t('credential.save')),
        (pinfo && pinfo.canClear) ? h('button', { type: 'button', className: 'sct-btn', disabled: saving, onClick: clearPass }, t('credential.clear')) : null,
      ),
      h('label', { className: 'sct-credRemember' }, h('input', { type: 'checkbox', checked: remember !== false, onChange: (e) => setRemember(e.target.checked !== false), disabled: saving || !(pinfo && pinfo.canSave === true) }), ' ' + t('credential.remember')),
      h('div', { className: 'sct-note' }, t('credential.hint')),
      problem ? h('div', { className: 'sct-note sct-credErr' }, t('credential.err.' + problem)) : null,
      notice ? h('div', { className: (notice.ok ? 'sct-note sct-credOk' : 'sct-note sct-credErr'), role: 'status' }, t(notice.key)) : null,
    );

    return h('div', { className: 'sct-page' },
      h('style', null, CSS),
      h('header', { className: 'sct-header' },
        h('div', null,
          h('h1', { className: 'sct-title' }, t('title')),
          h('div', { className: 'sct-subtitle' }, t('subtitle')),
        ),
        h('div', { className: 'sct-headerRight' },
          h('span', { className: 'sct-statusDot sct-status-' + showCode }, h('span', { className: 'sct-dot' }), t('status.' + showCode)),
          live ? h('span', { className: 'sct-age' }, t('updated', { age: ageText(ageMs), fps: conn.fps ?? 0 })) : null,
          h('button', { type: 'button', className: 'sct-btn', onClick: retry }, t('refresh')),
        ),
      ),
      banner ? h('div', { className: 'sct-banner sct-banner-' + conn.code, role: 'status' }, h('strong', null, banner), status?.reason && (conn.code === 'unauthorized' || conn.code === 'incompatible' || conn.code === 'stale') ? h('div', { className: 'sct-note' }, status.reason) : null) : null,
      credentialPanel,
      !data && !error ? h('div', { className: 'sct-empty' }, t('loading')) : null,
      data ? h('div', { className: 'sct-content' + (live ? '' : ' sct-dimmed') },
        h(AlertBanner, { t, alerts }),
        snapshot?.ship ? h(ShipSection, { t, snapshot }) : null,
        snapshot && !snapshot.ship ? h('div', { className: 'sct-empty' }, t('ship.noShip')) : null,
        snapshot?.pilot ? h('section', { className: 'sct-section' }, h('h2', { className: 'sct-h2' }, t('pilot.title')), h(PilotSection, { t, snapshot })) : null,
        !snapshot && live ? h('div', { className: 'sct-empty' }, t('empty')) : null,
        h('section', { className: 'sct-section' },
          h('div', { className: 'sct-h2row' }, h('h2', { className: 'sct-h2' }, t('trend.title', { minutes: data?.status?.historyMinutes ?? 15 })), historyError ? h('span', { className: 'sct-note' }, t('trend.error')) : null),
          h(TrendsSection, { t, points }),
        ),
        h('details', { className: 'sct-details' }, h('summary', null, t('details')),
          h('div', { className: 'sct-detailBody' }, status ? statusRowsOf(status).map((row) => h('div', { key: row.labelKey, className: 'sct-detailRow' }, h('span', { className: 'sct-label' }, t('details.' + row.labelKey)), h('span', null, row.isKey ? t('details.' + row.value) : row.value))) : null),
        ),
      ) : null,
      h('footer', { className: 'sct-footer' }, h('div', null, t('footer')), h('div', { className: 'sct-footerNote' }, t('footerNote'))),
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
