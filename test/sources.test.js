'use strict';

// Every source in the repository: manifest valid, fixtures give expected.json, items valid.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const testing = require('../sdk/testing');
const { checkSource } = require('../tools/lib');

const ROOT = path.join(__dirname, '..');

for (const dir of testing.listSources(ROOT)) {
  const rel = testing.relPath(ROOT, dir);
  test(rel, async () => {
    const r = await checkSource(dir);
    assert.deepEqual(r.errors, []);
  });
}

test('api-bg-roadworks on its fixtures', async () => {
  const dir = path.join(ROOT, 'sources', 'bg', 'api-bg-roadworks');
  const { items, calls } = await testing.runOnFixtures(dir);
  assert.deepEqual(calls, [
    'https://datasheet.api.bg/files/20261217_roadworks_r01.xml',
    'https://datasheet.api.bg/files/20261217_roadworks_r02.xml',
    'https://datasheet.api.bg/files/20261217_roadworks_r03.xml',
  ]);
  assert.equal(items.length, 41);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  const now = Date.parse('2026-12-17T14:00:00+02:00');
  for (const it of items) {
    assert.ok(Date.parse(it.endAt) >= now, `${it.id} ended`);
    const pts = it.geometry.type === 'Point' ? [it.geometry.coordinates] : it.geometry.coordinates;
    for (const [lng, lat] of pts) {
      // Bulgaria's bounding box
      assert.ok(lng > 22.3 && lng < 28.7 && lat > 41.2 && lat < 44.3, `${it.id} outside Bulgaria: ${lat},${lng}`);
    }
    assert.match(it.title, /[А-Яа-я]/, `${it.id} title is not Bulgarian`);
    assert.match(it.authority, /^ОПУ /);
  }
});

test('fintraffic-fi-roads on its fixtures', async () => {
  const dir = path.join(ROOT, 'sources', 'fi', 'fintraffic-fi-roads');
  const { items, calls } = await testing.runOnFixtures(dir);
  assert.deepEqual(calls, [
    'https://tie.digitraffic.fi/api/traffic-message/v2/roadworks',
    'https://tie.digitraffic.fi/api/traffic-message/v2/traffic-announcements',
  ]);
  assert.equal(items.length, 78);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  const now = Date.parse('2026-12-18T13:10:00+02:00');
  for (const it of items) {
    assert.match(it.id, /^GUID\d+$/);
    if (it.endAt) assert.ok(Date.parse(it.endAt) >= now, `${it.id} ended`);
    if (it.startAt) assert.ok(Date.parse(it.startAt) <= now, `${it.id} not started`);
    const pts = it.geometry.type === 'Point' ? [it.geometry.coordinates] : it.geometry.coordinates;
    assert.ok(pts.length <= 25);
    for (const [lng, lat] of pts) {
      // Finland's bounding box
      assert.ok(lng > 19 && lng < 31.6 && lat > 59.6 && lat < 70.2, `${it.id} outside Finland: ${lat},${lng}`);
    }
    assert.equal(it.url, 'https://liikennetilanne.fintraffic.fi/');
    assert.ok(it.authority, `${it.id} has no sender`);
  }
  assert.ok(items.some((i) => i.category === 'accident'));
});
