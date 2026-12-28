/** Local passphrase control for the Host plugin.
 * Validation, environment fallback, DSH credential lookup/save and safe (value-free) status.
 * The value only lives in the TelemetryService's memory and, when the user saves it, in DSH's own
 * credential store via ctx.credentials.set(). This module never writes a secret file directly. */

import { scrub } from './service.js';

export const PASSPHRASE_REF = 'SC_TELEMETRY_PASSPHRASE';
export const MAX_PASSPHRASE_LENGTH = 1024;
// The game accepts "up to 128 printable ASCII characters, with no space at either end" (official SC SDK
// docs/telemetry-service.md); a custom passphrase set through server.game.telemetry.passphrase may contain
// inner spaces. After trim() no edge space is left, so printable ASCII (0x20-0x7E) is the whole rule here.
// Control characters (CR/LF/TAB) stay rejected: the value becomes an HTTP/2 header. The 128 limit is left
// to the game (it answers UNAUTHENTICATED) so a future longer limit is not blocked by the plugin.
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;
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
  let epoch = 0;
  // Order of credential lookups: a lookup that returns after a later-started one was applied is dropped.
  let startedLookup = 0;
  let appliedLookup = 0;

  function info() {
    return {
      configured: !!service.passphrase,
      source: service.passphraseSource || 'none',
      stored,
      canSave: canSet,
      canClear: stored || service.passphraseSource === 'memory',
    };
  }

  function _applyEnv() {
    let raw = '';
    try { raw = env()?.[PASSPHRASE_REF]; } catch { raw = ''; }
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value) service.setPassphrase(value, 'env');
    else service.setPassphrase('', 'none');
    return info();
  }

  function applyEnvironment() {
    epoch++;
    return _applyEnv();
  }

  /** Re-read DSH credentials (the mounted service is authoritative); fall back to process.env when it has no hit. */
  async function refresh({ allowMemoryOverride = false } = {}) {
    const current = credentials;
    const myEpoch = epoch;
    const lookup = ++startedLookup;
    const outdated = () => current !== credentials || myEpoch !== epoch || lookup < appliedLookup;
    if (!allowMemoryOverride && service.passphraseSource === 'memory') {
      if (current && typeof current.describe === 'function') {
        try {
          const described = await current.describe(PASSPHRASE_REF);
          if (!outdated() && described) { appliedLookup = lookup; stored = isStoredInfo(described); }
        } catch { /* keep prior stored state */ }
      }
      return info(); // memory-only save wins until replaced or cleared
    }
    if (!current || typeof current.resolve !== 'function') { appliedLookup = lookup; _applyEnv(); return info(); }
    let hit;
    try { hit = await current.resolve(PASSPHRASE_REF); }
    catch (error) { log('credential lookup failed (' + scrub(error?.code ?? error?.name ?? 'error', service.passphrase) + ')'); return info(); }
    if (outdated() || (!allowMemoryOverride && service.passphraseSource === 'memory')) return info();
    let described = null;
    if (typeof current.describe === 'function') {
      try { described = await current.describe(PASSPHRASE_REF); } catch { described = null; }
    }
    if (outdated() || (!allowMemoryOverride && service.passphraseSource === 'memory')) return info();
    appliedLookup = lookup;
    if (described) stored = isStoredInfo(described);
    else if (hit) stored = hit.source === 'file';
    else stored = false;
    if (hit && typeof hit.value === 'string' && hit.value.trim()) {
      service.setPassphrase(hit.value.trim(), 'credentials:' + (hit.source || 'store'));
    } else {
      _applyEnv();
    }
    return info();
  }

  /** Attach the DSH credentials service once it is active (called from a ctx.inject child context). */
  async function attach(next) {
    epoch++;
    credentials = next || null;
    canSet = !!(next && typeof next.set === 'function');
    canUnset = !!(next && typeof next.unset === 'function');
    stored = false;
    return refresh();
  }

  /** The credentials service went away (plugin reload/dispose): drop its influence and fall back to env. */
  function detach(next) {
    if (next && credentials !== next) return info();
    epoch++;
    credentials = null; canSet = false; canUnset = false; stored = false;
    if (service.passphraseSource !== 'memory') _applyEnv();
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
      const myEpoch = ++epoch;
      stored = true;
      const ownLookup = startedLookup + 1;
      await refresh({ allowMemoryOverride: true });
      // A later lookup may already have applied a newer store state (e.g. the value was removed again).
      const newerApplied = appliedLookup > ownLookup && service.passphraseSource !== 'memory';
      // A provider that committed successfully but has not reflected the value in resolve() yet:
      // still apply it now; the credential-update event will reconcile the source label.
      // Also step out of a previous memory-only override (refresh() keeps memory overrides stable).
      if (myEpoch === epoch && !newerApplied && (service.passphrase !== secret || !String(service.passphraseSource).startsWith('credentials'))) service.setPassphrase(secret, 'credentials');
      return { ok: true, remembered: true, info: info() };
    }
    epoch++;
    service.setPassphrase(secret, 'memory');
    return { ok: true, remembered: false, info: info() };
  }

  /** Remove the DSH-stored passphrase (or the memory-only override). Environment fallback may remain. */
  async function clear() {
    const hadMemory = service.passphraseSource === 'memory';
    if (credentials && canUnset && stored) {
      try { await credentials.unset(PASSPHRASE_REF); }
      catch (error) { log('removing the passphrase from DSH credentials failed (' + scrub(error?.message ?? error, service.passphrase) + ')'); return { ok: false, code: 'remove-failed' }; }
      epoch++;
      stored = false;
      service.setPassphrase('', 'none'); // clear active secret immediately even if refresh() fails
      await refresh();
      return { ok: true, cleared: true, info: info() };
    }
    if (hadMemory) {
      epoch++;
      service.setPassphrase('', 'none');
      if (credentials) await refresh();
      else _applyEnv(); // reveal an env fallback again if one exists
      return { ok: true, cleared: true, info: info() };
    }
    return { ok: true, cleared: false, info: info() };
  }

  return { info, applyEnvironment, refresh, attach, detach, save, clear };
}
