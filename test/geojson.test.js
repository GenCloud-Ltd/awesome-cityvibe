'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runSource, validateItem } = require('..');
const geojson = require('../adapters/geojson');

const NOW = new Date('2026-12-18T13:00:00+02:00');
const URL_A = 'https://example.org/a.json';
const URL_B = 'https://example.org/b.json';

function feature({
  id = 's1',
  version = 3,
  title = 'Tie 110, Salo. Tietyö. ',
  start = '2026-12-18T08:00:00Z',
  end = '2026-12-19T15:00:00Z',
  geometry = { type: 'Point', coordinates: [23.12, 60.39] },
  type = null,
  features = [{ name: 'Nopeusrajoitus', quantity: 50, unit: 'km/h' }, { name: 'Ajokaista suljettu' }],
} = {}) {
  return {
    type: 'Feature',
    geometry,
    properties: {
      situationId: id,
      version,
      trafficAnnouncementType: type,
      announcements: [
        {
          title,
          location: { description: 'Tie 110 välillä Helsinki - Salo.\nTarkempi paikka: Salo.' },
          features,
          timeAndDuration: { startTime: start, endTime: end },
          sender: 'Fintraffic Tieliikennekeskus',
        },
      ],
    },
  };
}

const collection = (...features) => JSON.stringify({ type: 'FeatureCollection', features });

function manifest(config) {
  return {
    id: 'test-geojson',
    version: '1.0.0',
    name: { en: 'Test' },
    description: { en: 'Test' },
    region: 'fi',
    maintainer: 'someone',
    official: true,
    timeZone: 'Europe/Helsinki',
    licence: { name: 'Test', url: 'https://example.org/', attribution: 'Test', publicApi: false },
    hosts: ['example.org'],
    schedule: { everyMinutes: 10 },
    produces: { kind: 'incident', categories: ['road_block', 'accident', 'other'] },
    adapter: 'geojson',
    config: {
      lang: 'fi',
      link: 'https://example.org/map',
      feeds: [{ url: URL_A, category: 'road_block' }],
      properties: {
        id: 'situationId',
        version: 'version',
        title: 'announcements.0.title',
        text: ['announcements.0.location.description', 'announcements.0.features.*'],
        startAt: 'announcements.0.timeAndDuration.startTime',
        endAt: 'announcements.0.timeAndDuration.endTime',
        authority: 'announcements.0.sender',
      },
      ...config,
    },
  };
}

function ctxWith(responses) {
  const calls = [];
  return {
    calls,
    ctx: {
      now: NOW,
      timeZone: 'UTC',
      fetch: async (url) => {
        calls.push(url);
        const r = responses[url];
        if (r === undefined) return { status: 404, headers: {}, text: '' };
        return { status: 200, headers: {}, text: r };
      },
    },
  };
}

test('maps a feature to Item v1', async () => {
  const { ctx } = ctxWith({ [URL_A]: collection(feature()) });
  const items = await runSource(manifest(), ctx);
  assert.deepEqual(items, [
    {
      id: 's1',
      version: '3',
      kind: 'incident',
      category: 'road_block',
      title: 'Tie 110, Salo. Tietyö.',
      text: 'Tie 110 välillä Helsinki - Salo. Tarkempi paikka: Salo.\nNopeusrajoitus 50 km/h, Ajokaista suljettu',
      lang: 'fi',
      geometry: { type: 'Point', coordinates: [23.12, 60.39] },
      startAt: '2026-12-18T08:00:00Z',
      endAt: '2026-12-19T15:00:00Z',
      url: 'https://example.org/map',
      authority: 'Fintraffic Tieliikennekeskus',
    },
  ]);
  assert.equal(validateItem(items[0]).ok, true);
});

test('a line becomes a MultiPoint from its start, sampled to maxPoints; 0,0 and duplicates dropped', async () => {
  const line = Array.from({ length: 50 }, (_, i) => [24 + i / 100, 61 + i / 100]);
  const geometry = { type: 'MultiLineString', coordinates: [[[0, 0], ...line.slice(0, 30)], [line[29], ...line.slice(30)]] };
  const { ctx } = ctxWith({ [URL_A]: collection(feature({ geometry })) });
  const [item] = await runSource(manifest({ maxPoints: 5 }), ctx);
  assert.equal(item.geometry.type, 'MultiPoint');
  assert.equal(item.geometry.coordinates.length, 5);
  assert.deepEqual(item.geometry.coordinates[0], [24, 61]);
  assert.deepEqual(item.geometry.coordinates[4], [24.49, 61.49]);
});

test('skips ended, not started, skip rules, polygons and features without coordinates', async () => {
  const fc = collection(
    feature({ id: 'ended', end: '2026-12-18T10:59:59Z' }),
    feature({ id: 'later', start: '2026-12-18T11:00:01Z' }),
    feature({ id: 'retracted', type: 'retracted' }),
    feature({ id: 'area', geometry: { type: 'Polygon', coordinates: [[[24, 61], [25, 61], [25, 62], [24, 61]]] } }),
    feature({ id: 'nowhere', geometry: null }),
    feature({ id: 'open', end: null }),
    feature({ id: 'now' }),
  );
  const { ctx } = ctxWith({ [URL_A]: fc });
  const logs = [];
  ctx.log = (m) => logs.push(m);
  const cfg = { startedOnly: true, skip: [{ path: 'trafficAnnouncementType', values: ['ended', 'retracted'] }] };
  const items = await runSource(manifest(cfg), ctx);
  assert.deepEqual(items.map((i) => i.id), ['open', 'now']);
  assert.equal(items[0].endAt, undefined);
  assert.match(logs.join('\n'), /7 features, 2 items \(skipped: 1 ended, 1 not started, 1 skip rule, 1 unsupported geometry, 1 no coordinates\)/);
});

test('without startedOnly a record that starts later is kept', async () => {
  const { ctx } = ctxWith({ [URL_A]: collection(feature({ start: '2026-12-20T08:00:00Z' })) });
  const items = await runSource(manifest(), ctx);
  assert.equal(items.length, 1);
});

test('category rules: the first match wins, values inside arrays count', async () => {
  const cfg = {
    categories: [
      { path: 'trafficAnnouncementType', values: ['accident report'], category: 'accident' },
      { path: 'announcements.0.features.*.name', values: ['Tie on suljettu liikenteeltä'], category: 'other' },
    ],
  };
  const fc = collection(
    feature({ id: 'a', type: 'accident report' }),
    feature({ id: 'b', features: [{ name: 'Tie on suljettu liikenteeltä' }] }),
    feature({ id: 'c' }),
  );
  const { ctx } = ctxWith({ [URL_A]: fc });
  const items = await runSource(manifest(cfg), ctx);
  assert.deepEqual(items.map((i) => [i.id, i.category]), [['a', 'accident'], ['b', 'other'], ['c', 'road_block']]);
});

test('dedupes by id across feeds, the first feed wins; a missing feed fails the run', async () => {
  const cfg = { feeds: [{ url: URL_A, category: 'road_block' }, { url: URL_B, category: 'other' }] };
  const { ctx } = ctxWith({
    [URL_A]: collection(feature({ id: 'x' })),
    [URL_B]: collection(feature({ id: 'x' }), feature({ id: 'y' })),
  });
  const items = await runSource(manifest(cfg), ctx);
  assert.deepEqual(items.map((i) => [i.id, i.category]), [['x', 'road_block'], ['y', 'other']]);
  const broken = ctxWith({ [URL_A]: collection(feature()) });
  await assert.rejects(runSource(manifest(cfg), broken.ctx), /HTTP 404/);
});

test('not JSON or not a FeatureCollection fails the run', async () => {
  await assert.rejects(runSource(manifest(), ctxWith({ [URL_A]: '<xml/>' }).ctx), /not valid JSON/);
  await assert.rejects(runSource(manifest(), ctxWith({ [URL_A]: '{"type":"Feature"}' }).ctx), /FeatureCollection expected/);
});

test('validateConfig names the wrong settings', () => {
  const errors = geojson.validateConfig(
    {
      feeds: [{ url: 'ftp://x', category: 'fire', extra: 1 }],
      properties: { title: 'a..b', colour: 'x' },
      categories: [{ path: 'a', values: [], category: 'x' }],
      maxPoints: 0,
      startedOnly: 'yes',
      unknown: true,
    },
    manifest(),
  );
  for (const want of [
    'config.unknown: unknown setting for geojson',
    'config.feeds[0].extra: unknown setting',
    'config.feeds[0].url: http(s) URL expected',
    'config.feeds[0].category: "fire" is not in produces.categories',
    'config.properties.colour: unknown property',
    'config.properties.title: dot path expected (or a list)',
    'config.properties.id: required',
    'config.categories[0].values: list of texts expected',
    'config.categories[0].category: "x" is not in produces.categories',
    'config.maxPoints: integer 1..100',
    'config.startedOnly: true or false',
  ]) {
    assert.ok(errors.includes(want), `missing: ${want}\n${errors.join('\n')}`);
  }
  assert.deepEqual(geojson.validateConfig(manifest().config, manifest()), []);
});

test('valuesAt reads paths with indexes and wildcards', () => {
  const { valuesAt } = geojson._internal;
  const o = { a: [{ b: [{ c: 1 }, { c: 2 }] }, { b: [{ c: 3 }] }] };
  assert.deepEqual(valuesAt(o, 'a.0.b.*.c'), [1, 2]);
  assert.deepEqual(valuesAt(o, 'a.*.b.*.c'), [1, 2, 3]);
  assert.deepEqual(valuesAt(o, 'a.1.b'), [[{ c: 3 }]]);
  assert.deepEqual(valuesAt(o, 'a.5.b'), []);
});
