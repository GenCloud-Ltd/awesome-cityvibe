'use strict';

const adapters = require('../adapters');
const { validateManifest } = require('./validate');
const { guardFetch } = require('./http');
const { assertTimeZone } = require('./time');

const PLUGIN_REFUSED = 'code plugins run in the sandbox runner (phase 2)';

/** Shallow merge: keys in `overrides` replace the manifest's (arrays and objects as a whole). */
function mergeConfig(base, overrides) {
  return { ...(base || {}), ...(overrides || {}) };
}

/**
 * Runs a source that uses a built-in adapter and returns its items.
 * ctx: { fetch(url, opts?) → Promise<{ status, headers, text }>, now: Date, timeZone: string, log?(msg) }
 * ctx.fetch is wrapped so that hosts outside manifest.hosts are refused.
 * The time zone is manifest.timeZone, else ctx.timeZone, else UTC.
 */
async function runSource(manifest, ctx, configOverrides) {
  if (!manifest || typeof manifest !== 'object') throw new TypeError('runSource: manifest required');
  const name = manifest.id || '(no id)';
  if (manifest.plugin !== undefined) throw new Error(`${name}: ${PLUGIN_REFUSED}`);
  const check = validateManifest(manifest);
  if (!check.ok) throw new Error(`${name}: invalid manifest: ${check.errors.join('; ')}`);
  const adapter = Object.prototype.hasOwnProperty.call(adapters, manifest.adapter)
    ? adapters[manifest.adapter]
    : undefined;
  if (!adapter) throw new Error(`${name}: unknown adapter "${manifest.adapter}"`);

  const config = mergeConfig(manifest.config, configOverrides);
  const errors = adapter.validateConfig(config, manifest);
  if (errors.length) throw new Error(`${name}: invalid config: ${errors.join('; ')}`);

  if (!ctx || typeof ctx.fetch !== 'function') throw new TypeError('runSource: ctx.fetch required');
  const now = ctx.now instanceof Date ? ctx.now : new Date(ctx.now === undefined ? Date.now() : ctx.now);
  if (Number.isNaN(now.getTime())) throw new TypeError('runSource: ctx.now is not a valid date');
  const timeZone = assertTimeZone(manifest.timeZone || ctx.timeZone || 'UTC');
  const log = typeof ctx.log === 'function' ? ctx.log : () => {};

  const runCtx = Object.freeze({ fetch: guardFetch(ctx.fetch, manifest.hosts), now, timeZone, log });
  const items = await adapter.run({ manifest, config, ctx: runCtx });
  if (!Array.isArray(items)) throw new Error(`${name}: adapter ${adapter.name} did not return a list`);
  return items;
}

module.exports = { runSource, mergeConfig, PLUGIN_REFUSED };
