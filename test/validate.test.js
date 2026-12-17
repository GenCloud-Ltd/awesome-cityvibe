'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { validateItem, validateManifest } = require('..');
const { ITEM_FIELDS, MANIFEST_FIELDS } = require('../sdk/validate');
const itemSchema = require('../schema/item.v1.json');
const manifestSchema = require('../schema/manifest.v1.json');
const testing = require('../sdk/testing');

const good = {
  id: 'a1',
  kind: 'incident',
  category: 'road_block',
  title: 'Closed road',
  geometry: { type: 'Point', coordinates: [23.32, 42.69] },
};

test('the JS validators know exactly the fields of the JSON Schemas', () => {
  assert.deepEqual([...ITEM_FIELDS].sort(), Object.keys(itemSchema.properties).sort());
  assert.deepEqual([...MANIFEST_FIELDS].sort(), Object.keys(manifestSchema.properties).sort());
  for (const k of itemSchema.required) {
    const it = { ...good };
    delete it[k];
    assert.equal(validateItem(it).ok, false, `item without ${k}`);
  }
  const m = testing.loadManifest(path.join(__dirname, '..', 'sources', 'bg', 'api-bg-roadworks'));
  for (const k of manifestSchema.required) {
    const copy = { ...m };
    delete copy[k];
    assert.equal(validateManifest(copy).ok, false, `manifest without ${k}`);
  }
});

test('validateItem accepts a minimal and a full item', () => {
  assert.deepEqual(validateItem(good), { ok: true });
  assert.deepEqual(
    validateItem({
      ...good,
      version: '1.1',
      text: 'x',
      lang: 'bg',
      geometry: { type: 'MultiPoint', coordinates: [[23, 42], [24, 43]] },
      startAt: '2026-12-01T06:00:00Z',
      endAt: '2027-01-31T21:59:59+02:00',
      url: 'https://example.org/a',
      severity: 'low',
      authority: 'ОПУ София',
    }),
    { ok: true },
  );
  assert.deepEqual(validateItem({ id: 'b', kind: 'event', category: 'music', title: 'Concert', address: 'ул. Шипка 1, София' }), { ok: true });
});

test('validateItem rejects what the schema rejects', () => {
  const cases = [
    [{ ...good, kind: 'news' }, /kind/],
    [{ ...good, category: 'Road Block' }, /category/],
    [{ ...good, title: '' }, /title/],
    [{ ...good, title: 'я'.repeat(121) }, /title: at most 120/],
    [{ ...good, text: 'я'.repeat(2001) }, /text: at most 2000/],
    [{ ...good, geometry: { type: 'Point', coordinates: [42.69, 123.32] } }, /latitude/],
    [{ ...good, geometry: { type: 'LineString', coordinates: [] } }, /geometry.type/],
    [{ ...good, geometry: { type: 'MultiPoint', coordinates: [] } }, /MultiPoint/],
    [{ id: 'x', kind: 'incident', category: 'other', title: 't' }, /geometry or address/],
    [{ ...good, startAt: '2026-12-01' }, /startAt/],
    [{ ...good, endAt: '2026-12-01T10:00:00+0200' }, /endAt/],
    [{ ...good, url: 'javascript:alert(1)' }, /url/],
    [{ ...good, severity: 'critical' }, /severity/],
    [{ ...good, colour: 'red' }, /colour: unknown field/],
    [null, /must be an object/],
  ];
  for (const [item, re] of cases) {
    const r = validateItem(item);
    assert.equal(r.ok, false, JSON.stringify(item));
    assert.match(r.errors.join('\n'), re);
  }
});

test('validateManifest', () => {
  const m = testing.loadManifest(path.join(__dirname, '..', 'sources', 'bg', 'api-bg-roadworks'));
  assert.deepEqual(validateManifest(m), { ok: true });
  const cases = [
    [{ ...m, id: 'API_bg' }, /id/],
    [{ ...m, version: '1.0' }, /version/],
    [{ ...m, name: { bg: 'само български' } }, /name.en: required/],
    [{ ...m, region: 'BG' }, /region/],
    [{ ...m, official: 'yes' }, /official/],
    [{ ...m, licence: { ...m.licence, attribution: '' } }, /licence.attribution/],
    [{ ...m, licence: undefined }, /licence/],
    [{ ...m, hosts: ['https://datasheet.api.bg'] }, /hosts\[0\]/],
    [{ ...m, schedule: { everyMinutes: 1 } }, /everyMinutes/],
    [{ ...m, produces: { kind: 'incident', categories: [] } }, /produces.categories/],
    [{ ...m, plugin: 'plugin.js' }, /exactly one/],
    [{ ...m, status: 'broken' }, /status/],
    [{ ...m, extra: 1 }, /extra: unknown field/],
  ];
  for (const [bad, re] of cases) {
    const r = validateManifest(bad);
    assert.equal(r.ok, false, re.toString());
    assert.match(r.errors.join('\n'), re);
  }
});
