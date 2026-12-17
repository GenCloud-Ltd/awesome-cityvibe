'use strict';

/**
 * Declares a built-in adapter. Shape:
 * {
 *   name: 'datex2',
 *   description: '…',
 *   validateConfig(config, manifest) → string[]   // empty when fine
 *   urls(config) → string[]                        // URL templates it reads (tools check hosts)
 *   run({ manifest, config, ctx }) → Promise<ItemV1[]>
 * }
 */
function defineAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') throw new TypeError('defineAdapter: object expected');
  if (typeof adapter.name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(adapter.name)) {
    throw new TypeError('defineAdapter: name must be kebab-case');
  }
  if (typeof adapter.run !== 'function') throw new TypeError(`defineAdapter(${adapter.name}): run() required`);
  return Object.freeze({
    validateConfig: () => [],
    urls: () => [],
    description: '',
    ...adapter,
  });
}

/**
 * Declares a code plugin (phase 2: runs only in the sandbox runner, after human review).
 * plugin.js:  module.exports = defineSource({ async run(ctx, config) { return [/* ItemV1 *\/] } })
 */
function defineSource(source) {
  if (!source || typeof source !== 'object') throw new TypeError('defineSource: object expected');
  if (typeof source.run !== 'function') throw new TypeError('defineSource: run(ctx, config) required');
  return Object.freeze({ apiVersion: 1, ...source });
}

module.exports = { defineAdapter, defineSource };
