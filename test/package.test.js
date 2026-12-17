'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('..');
const { version } = require('../package.json');

const fixedFetch = async () => ({ status: 200, headers: {}, text: '' });

test('exports', () => {
  assert.deepEqual(Object.keys(pkg).sort(), ['SDK', 'adapters', 'catalog', 'runSource', 'validateItem', 'validateManifest']);
  assert.equal(typeof pkg.adapters.datex2.run, 'function');
  assert.equal(typeof pkg.SDK.defineSource, 'function');
  assert.equal(typeof pkg.SDK.testing.runOnFixtures, 'function');
});

test('catalog shape', () => {
  assert.equal(pkg.catalog.version, version);
  assert.ok(!Number.isNaN(Date.parse(pkg.catalog.generatedAt)));
  assert.ok(pkg.catalog.sources.length >= 1);
  for (const m of pkg.catalog.sources) {
    assert.deepEqual(pkg.validateManifest(m), { ok: true }, m.id);
    assert.equal(m.path, `sources/${m.region.split('-')[0]}/${m.id}`);
  }
  assert.ok(pkg.catalog.sources.some((m) => m.id === 'api-bg-roadworks'));
});

test('runSource refuses code plugins', async () => {
  const m = { ...pkg.catalog.sources[0], plugin: 'plugin.js' };
  delete m.adapter;
  await assert.rejects(
    pkg.runSource(m, { fetch: fixedFetch, now: new Date(), timeZone: 'UTC' }),
    /code plugins run in the sandbox runner \(phase 2\)/,
  );
});

test('runSource refuses unknown adapters and invalid manifests', async () => {
  const ctx = { fetch: fixedFetch, now: new Date(), timeZone: 'UTC' };
  await assert.rejects(pkg.runSource({ ...pkg.catalog.sources[0], adapter: 'nope' }, ctx), /unknown adapter "nope"/);
  await assert.rejects(pkg.runSource({ ...pkg.catalog.sources[0], hosts: [] }, ctx), /invalid manifest/);
});

test('runSource keeps ctx.fetch inside the manifest hosts', async () => {
  const m = pkg.catalog.sources.find((s) => s.id === 'api-bg-roadworks');
  const seen = [];
  const ctx = { fetch: async (u) => (seen.push(u), { status: 404, headers: {}, text: '' }), now: new Date(), timeZone: 'UTC' };
  const overrides = { feeds: [{ url: 'https://evil.example/{yyyyMMdd}.xml', category: 'road_block' }] };
  await assert.rejects(pkg.runSource(m, ctx, overrides), /host not allowed/);
  assert.deepEqual(seen, []);
});

test('runSource merges config overrides shallowly', async () => {
  const m = pkg.catalog.sources.find((s) => s.id === 'api-bg-roadworks');
  const seen = [];
  const ctx = { fetch: async (u) => (seen.push(u), { status: 404, headers: {}, text: '' }), now: new Date('2026-12-17T10:00:00Z'), timeZone: 'UTC' };
  await assert.rejects(pkg.runSource(m, ctx, { fallbackDays: 0 }), /feed not found/);
  assert.deepEqual(seen, ['https://datasheet.api.bg/files/20261217_roadworks_r01.xml']);
});
