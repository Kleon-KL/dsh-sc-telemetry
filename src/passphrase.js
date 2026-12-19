/** Local passphrase control for the Host plugin.
 * Validation, environment fallback, DSH credential lookup/save and safe (value-free) status.
 * The value only lives in the TelemetryService's memory and, when the user saves it, in DSH's own
 * credential store via ctx.credentials.set(). This module never writes a secret file directly. */

import { scrub } from './service.js';

export const PASSPHRASE_REF = 'SC_TELEMETRY_PASSPHRASE';
export const MAX_PASSPHRASE_LENGTH = 1024;
// Same transport invariant DSH uses for credential values placed in an HTTP header: visible ASCII, no spaces.
const PRINTABLE_ASCII = /^[\x21-\x7E]+$/;
const ENV_LAYERS = new Set(['env', 'project-env', 'user-env']);

/** Trim and validate a pasted game passphrase. A rejected candidate is never echoed. */
export function validatePassphrase(value) {
  if (typeof value !== 'string') return { ok: false, code: 'empty' };
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, code: 'empty' };
  if (trimmed.length > MAX_PASSPHRASE_LENGTH) return { ok: false, code: 'too-long' };
  if (!PRINTABLE_ASCII.test(trimmed)) return { ok: false, code: 'bad-format' };
  return { ok: true, value: trimmed };
}

/** DSH credential descriptions use provider-defined source ids. Ambient layers are not the stored file. */
function isStoredInfo(info) {
  return !!(info && info.configured === true && typeof info.source === 'string' && !ENV_LAYERS.has(info.source));
}

export function createPassphraseManager({ service, log = () => {}, env = () => ({}) } = {}) {
  let credentials = null;
  let canSet = false;
  let canUnset = false;
  let stored = false;

  function info() {
    return {
      configured: !!service.passphrase,
      source: service.passphraseSource || 'none',
      stored,
      canSave: canSet,
      canClear: stored || service.passphraseSource === 'memory',
    };
  }

  function applyEnvironment() {
    let raw = '';
    try { raw = env()?.[PASSPHRASE_REF]; } catch { raw = ''; }
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value) service.setPassphrase(value, 'env');
    else service.setPassphrase('', 'none');
    return info();
  }

  /** Re-read DSH credentials (the mounted service is authoritative); fall back to process.env when it has no hit. */
  async function refresh() {
    const current = credentials;
    if (service.passphraseSource === 'memory') return info(); // memory-only save wins until replaced or cleared
    if (!current || typeof current.resolve !== 'function') { applyEnvironment(); return info(); }
    let hit;
    try { hit = await current.resolve(PASSPHRASE_REF); }
    catch (error) { log('credential lookup failed (' + scrub(error?.code ?? error?.name ?? 'error', service.passphrase) + ')'); return info(); }
    if (current !== credentials) return info();
    let described = null;
    if (typeof current.describe === 'function') {
      try { described = await current.describe(PASSPHRASE_REF); } catch { described = null; }
    }
    if (current !== credentials) return info();
    if (described) stored = isStoredInfo(described);
    else if (hit) stored = hit.source === 'file';
    if (hit && typeof hit.value === 'string' && hit.value.trim()) {
      service.setPassphrase(hit.value.trim(), 'credentials:' + (hit.source || 'store'));
    } else {
      applyEnvironment();
    }
    return info();
  }

  /** Attach the DSH credentials service once it is active (called from a ctx.inject child context). */
  async function attach(next) {
    credentials = next || null;
    canSet = !!(next && typeof next.set === 'function');
    canUnset = !!(next && typeof next.unset === 'function');
    stored = false;
    return refresh();
  }

  /** The credentials service went away (plugin reload/dispose): drop its influence and fall back to env. */
  function detach(next) {
    if (next && credentials !== next) return info();
    credentials = null; canSet = false; canUnset = false; stored = false;
    applyEnvironment();
    return info();
  }

  /** Save a validated passphrase. remember=true persists through DSH credentials; false is memory only. */
  async function save(value, { remember = true } = {}) {
    const checked = validatePassphrase(value);
    if (!checked.ok) return { ok: false, code: checked.code };
    const secret = checked.value;
    if (remember) {
      if (!credentials || !canSet) return { ok: false, code: 'credentials-unavailable' };
      try { await credentials.set(PASSPHRASE_REF, secret); }
      catch (error) { log('saving the passphrase in DSH credentials failed (' + scrub(error?.message ?? error, secret) + ')'); return { ok: false, code: 'save-failed' }; }
      stored = true;
      await refresh();
      // A provider that committed successfully but has not reflected the value in resolve() yet:
      // still apply it now; the credential-update event will reconcile the source label.
      // Also step out of a previous memory-only override (refresh() keeps memory overrides stable).
      if (service.passphrase !== secret || !String(service.passphraseSource).startsWith('credentials')) service.setPassphrase(secret, 'credentials');
      return { ok: true, remembered: true, info: info() };
    }
    service.setPassphrase(secret, 'memory');
    return { ok: true, remembered: false, info: info() };
  }

  /** Remove the DSH-stored passphrase (or the memory-only override). Environment fallback may remain. */
  async function clear() {
    const hadMemory = service.passphraseSource === 'memory';
    if (credentials && canUnset && stored) {
      try { await credentials.unset(PASSPHRASE_REF); }
      catch (error) { log('removing the passphrase from DSH credentials failed (' + scrub(error?.message ?? error, service.passphrase) + ')'); return { ok: false, code: 'remove-failed' }; }
      stored = false;
      if (hadMemory) service.setPassphrase('', 'none'); // the explicit clear covers the memory override too
      await refresh();
      return { ok: true, cleared: true, info: info() };
    }
    if (hadMemory) {
      service.setPassphrase('', 'none');
      applyEnvironment(); // reveal an env fallback again if one exists
      return { ok: true, cleared: true, info: info() };
    }
    return { ok: true, cleared: false, info: info() };
  }

  return { info, applyEnvironment, refresh, attach, detach, save, clear };
}
