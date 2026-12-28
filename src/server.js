/** Loopback HTTP endpoints consumed by the DSH sidebar panel.
 * Data endpoints are read-only (GET/HEAD). The only write is POST /credential, which stores a
 * passphrase the user typed into the panel using DSH's own credential service; it never starts
 * recording, never touches game state and never returns the secret. No CORS. */

export const API_PREFIX = '/api/sc-telemetry';
export const MAX_CREDENTIAL_BODY_BYTES = 8192;

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function json(res, status, body, extraHeaders, method = 'GET') {
  const text = JSON.stringify(body);
  res.writeHead(status, { ...JSON_HEADERS, 'content-length': Buffer.byteLength(text), ...(extraHeaders ?? {}) });
  if (method === 'HEAD') res.end();
  else res.end(text);
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function parseLoopbackHost(rawHost, protocol = 'http:') {
  if (typeof rawHost !== 'string') return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[\s/@?#\\]/.test(trimmed)) return null;
  try {
    const u = new URL(protocol + '//' + trimmed);
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null;
    return LOOPBACK_HOSTS.has(u.hostname) ? u : null;
  } catch { return null; }
}

function sameOrigin(req) {
  const rawHost = req.headers?.host;
  const rawOrigin = req.headers?.origin;
  if (rawOrigin !== undefined) {
    if (typeof rawOrigin !== 'string' || typeof rawHost !== 'string') return false;
    let o;
    try { o = new URL(rawOrigin); } catch { return false; }
    if (o.protocol !== 'http:' && o.protocol !== 'https:') return false;
    if (o.username || o.password || o.pathname !== '/' || o.search || o.hash) return false;
    if (!LOOPBACK_HOSTS.has(o.hostname)) return false;
    const h = parseLoopbackHost(rawHost, o.protocol);
    return !!h && o.host === h.host;
  }
  if (rawHost !== undefined) return !!parseLoopbackHost(rawHost);
  return true;
}

/** Read a small JSON body. Discards oversized streams without closing the socket so HTTP 413 can be sent. */
function readJsonBody(req, limit = MAX_CREDENTIAL_BODY_BYTES) {
  return new Promise((resolve) => {
    let size = 0; let done = false; const chunks = [];
    const finish = (value) => { if (!done) { done = true; resolve(value); } };
    try {
      const declared = Number(req.headers?.['content-length']);
      if (Number.isFinite(declared) && declared > limit) {
        req.resume?.();
        finish({ ok: false, code: 'too-large' });
        return;
      }
      req.on('data', (chunk) => {
        if (done) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buf.length;
        if (size > limit) {
          chunks.length = 0;
          req.resume?.();
          finish({ ok: false, code: 'too-large' });
          return;
        }
        chunks.push(buf);
      });
      req.on('end', () => {
        if (done) return;
        try { finish({ ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
        catch { finish({ ok: false, code: 'bad-json' }); }
      });
      req.on('error', () => finish({ ok: false, code: 'bad-json' }));
      req.on('aborted', () => finish({ ok: false, code: 'bad-json' }));
    } catch { finish({ ok: false, code: 'bad-json' }); }
  });
}

/** The webserver prefix match normally passes the full URL; accept a stripped pathname too. */
function localPath(url) {
  return url.pathname === API_PREFIX || url.pathname.startsWith(API_PREFIX + '/') ? url.pathname : API_PREFIX + url.pathname;
}

const BAD_INPUT = new Map([['empty', 400], ['too-long', 400], ['bad-format', 400], ['credentials-unavailable', 503], ['save-failed', 500], ['remove-failed', 500]]);

export function createTelemetryApi(service, { now = () => Date.now(), passphrase = null } = {}) {
  return async function handler(req, res) {
    try {
      const url = new URL(req.url ?? '/', 'http://dsh.local');
      const path = localPath(url);
      const method = String(req.method ?? 'GET').toUpperCase();
      // Same-origin and loopback-host guard against CSRF and DNS rebinding.
      if (!sameOrigin(req)) return json(res, 403, { ok: false, code: 'cross-origin', error: 'cross-origin or non-loopback requests are not allowed' }, undefined, method);

      if (path === API_PREFIX + '/credential') {
        if (method !== 'POST') return json(res, 405, { ok: false, code: 'method-not-allowed', error: 'POST only' }, { allow: 'POST' });
        if (!passphrase) return json(res, 501, { ok: false, code: 'unsupported', error: 'credential management is not available' });
        const type = String(req.headers?.['content-type'] ?? '').toLowerCase();
        if (!type.startsWith('application/json')) return json(res, 415, { ok: false, code: 'unsupported-media-type', error: 'application/json required' });
        const parsed = await readJsonBody(req);
        if (!parsed.ok) {
          if (parsed.code === 'too-large') {
            // Keep reading and discarding the rest of the body (resume) and keep the connection open.
            // Forcing `connection: close` here made Node destroy the socket while the client was still
            // sending, so the kernel answered the unread bytes with a TCP reset and the client got
            // ECONNRESET instead of this 413 (measured: 9 of 3000 one-megabyte requests).
            req.resume?.();
            return json(res, 413, { ok: false, code: 'too-large', error: 'request body too large' });
          }
          return json(res, 400, { ok: false, code: 'bad-json', error: 'invalid JSON body' });
        }
        const body = parsed.value;
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { ok: false, code: 'bad-json', error: 'invalid JSON body' });
        if (body.action === 'save') {
          const result = await passphrase.save(body.passphrase, { remember: body.remember !== false });
          if (!result.ok) return json(res, BAD_INPUT.get(result.code) ?? 400, { ok: false, code: result.code });
          return json(res, 200, { ok: true, saved: true, remembered: result.remembered === true, info: result.info });
        }
        if (body.action === 'clear') {
          const result = await passphrase.clear();
          if (!result.ok) return json(res, BAD_INPUT.get(result.code) ?? 500, { ok: false, code: result.code });
          return json(res, 200, { ok: true, saved: false, cleared: result.cleared === true, info: result.info });
        }
        return json(res, 400, { ok: false, code: 'bad-action', error: 'action must be save or clear' });
      }

      if (method !== 'GET' && method !== 'HEAD') return json(res, 405, { ok: false, code: 'method-not-allowed', error: 'read-only endpoint: GET only' }, { allow: 'GET, HEAD' });
      if (path === API_PREFIX + '/snapshot') {
        service.ensureStarted();
        const t = now();
        const includeDebug = url.searchParams.get('debug') === '1';
        const snapshot = service.snapshot({ now: t, includeDebug });
        return json(res, 200, { ok: true, snapshot, status: service.status(t), alerts: service.alerts(t), ...(passphrase ? { passphrase: passphrase.info() } : {}) }, undefined, method);
      }
      if (path === API_PREFIX + '/history') {
        return json(res, 200, { ok: true, points: service.historyPoints(now()), windowMinutes: Math.round(service.history.windowMs / 60000) }, undefined, method);
      }
      return json(res, 404, { ok: false, code: 'not-found', error: 'not found' }, undefined, method);
    } catch (error) {
      return json(res, 500, { ok: false, code: 'internal', error: 'internal error' }, undefined, String(req.method ?? 'GET').toUpperCase());
    }
  };
}
