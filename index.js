/** DSH Host entry: registers read-only Star Citizen telemetry tools and the loopback panel API. */

import path from 'node:path';
import os from 'node:os';
import { TelemetryService, normalizePort, normalizeThresholds, scrub } from './src/service.js';
import { createToolDefinitions } from './src/host.js';
import { createTelemetryApi, API_PREFIX } from './src/server.js';
import { createPassphraseManager, PASSPHRASE_REF } from './src/passphrase.js';
import { DEFAULT_PORT } from './src/service.js';
import { DEFAULT_HISTORY_MINUTES } from './src/sampler.js';

export const name = 'dsh-sc-telemetry';
// tools is a hard requirement. webServer and credentials are optional: they are waited for in child
// contexts (ctx.inject) so the plugin still loads in Host profiles that do not provide them, and the
// panel API is registered as soon as webServer is active — whether or not credentials exist.
export const inject = ['tools'];

export function resolveDataDir(config, env = process.env, home = os.homedir()) {
  if (typeof config?.dataDir === 'string' && config.dataDir.trim()) return path.resolve(config.dataDir);
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() ? env.DSH_HOME : path.join(home, '.dsh');
  return path.join(dshHome, 'sc-telemetry');
}

function normalizeMinutes(v) {
  if (v == null || typeof v === 'boolean' || (typeof v === 'string' && v.trim() === '')) return DEFAULT_HISTORY_MINUTES;
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_HISTORY_MINUTES;
  return Math.min(60, Math.max(1, Math.round(n)));
}

/** @param {object} ctx Cordis context
 *  @param {{ port?: number, historyMinutes?: number, alerts?: object, dataDir?: string }} config */
export function apply(ctx, config = {}) {
  const log = (level, message) => {
    try { ctx.logger?.[level]?.('[dsh-sc-telemetry] ' + message); } catch { /* logging must never break the plugin */ }
  };
  const dataDir = resolveDataDir(config);
  const service = new TelemetryService({
    port: normalizePort(config.port, DEFAULT_PORT),
    dataDir,
    historyMinutes: normalizeMinutes(config.historyMinutes),
    thresholds: normalizeThresholds(config.alerts),
    log: (m) => log('warn', m),
  });
  let disposed = false;
  const passive = (message) => { if (!disposed) log('warn', scrub(message, service.passphrase)); };
  const safe = (error) => scrub(error?.message ?? error, service.passphrase);

  // Passphrase: process environment first, then the DSH credential store. The value stays in memory only
  // and is never logged, stored by this plugin, emitted or returned. The manager refreshes on
  // credentials/reference-updated and persists only through DSH's own ctx.credentials.set().
  const passphrase = createPassphraseManager({ service, log: passive, env: () => process.env });
  passphrase.applyEnvironment();

  const tools = ctx.tools ?? ctx.get?.('tools');
  const definitions = createToolDefinitions(service, { dataDir });
  if (tools && typeof tools.register === 'function') {
    for (const def of definitions) {
      ctx.effect(() => tools.register({
        name: def.name,
        description: def.description,
        parameters: def.parameters,
        output: def.output,
        execute: def.execute,
      }), 'dsh-sc-telemetry.tool.' + def.name);
    }
  } else {
    log('warn', 'tools service unavailable: tools were not registered.');
  }

  const registerApi = (host) => {
    const webServer = host.webServer ?? (typeof host.get === 'function' ? host.get('webServer') : undefined);
    if (!webServer || typeof webServer.register !== 'function') { log('warn', 'webServer service unavailable: the sidebar panel has no data source.'); return; }
    try {
      host.effect(() => webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: createTelemetryApi(service, { passphrase }),
      }), 'dsh-sc-telemetry.api');
    } catch (error) { log('warn', 'panel API registration failed: ' + safe(error)); }
  };

  const attachCredentials = (host) => {
    const credentials = host.credentials ?? (typeof host.get === 'function' ? host.get('credentials') : undefined);
    if (!credentials) return; // env-only profiles still get the API; the panel reports that saving is unavailable
    try { host.on('credentials/reference-updated', (ref) => { if (ref === PASSPHRASE_REF && !disposed) passphrase.refresh().catch(() => {}); }); }
    catch (error) { log('warn', 'credential update subscription failed: ' + safe(error)); }
    Promise.resolve(passphrase.attach(credentials)).catch(() => {});
    host.effect(() => () => { passphrase.detach(credentials); }, 'dsh-sc-telemetry.passphrase-detach');
  };

  // ctx.inject() runs the callback when the named service is active and disposes that child fiber
  // with us. The two injections are independent: the panel API appears as soon as webServer is
  // active, and the passphrase refreshes as soon as credentials is active, each even without the
  // other. (Reading ctx.get('webServer') once in apply() returned undefined before webServer
  // activated and never retried — that is what left the panel with no data source.)
  if (typeof ctx.inject === 'function') {
    try { ctx.inject(['webServer'], (host) => { registerApi(host); }); }
    catch (error) { log('warn', 'panel API injection failed: ' + safe(error)); }
    try { ctx.inject(['credentials'], (host) => { attachCredentials(host); }); }
    catch (error) { log('warn', 'credential injection failed: ' + safe(error)); }
  } else {
    // Plain contexts without ctx.inject: use whatever is already available once.
    registerApi(ctx);
    attachCredentials(ctx);
  }

  ctx.effect(() => {
    service.startTicking();
    return () => { disposed = true; return service.dispose(); };
  }, 'dsh-sc-telemetry.lifecycle');
}
