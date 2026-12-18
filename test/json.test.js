'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runSource, validateItem } = require('..');
const json = require('../adapters/json');
const time = require('../sdk/time');

const NOW = new Date('2026-12-18T13:00:00+02:00');
const BASE = 'https://example.org/api/events';

function manifest(config, extra = {}) {
  return {
    id: 'test-json',
    version: '1.0.0',
    name: { en: 'Test' },
    description: { en: 'Test source' },
    region: 'fi',
    maintainer: 'someone',
    official: true,
    status: 'active',
    timeZone: 'Europe/Helsinki',
    adapter: 'json',
    hosts: ['example.org'],
    schedule: { everyMinutes: 60 },
    produces: { kind: 'event', categories: ['concert', 'exhibition', 'other'] },
    licence: { name: 'CC-BY-4.0', url: 'https://example.org/licence', attribution: 'Example', publicApi: true },
    config,
    ...extra,
  };
}

const BASIC = {
  feeds: [{ url: BASE, category: 'other' }],
  items: 'data',
  next: 'meta.next',
  properties: {
    id: 'id',
    version: 'last_modified_time',
    title: 'name.fi|name.en',
    text: ['short_description.fi', 'offers.0.price.fi'],
    startAt: 'start_time',
    endAt: 'end_time',
    position: 'location.position',
    address: ['location.name.fi', 'location.street_address.fi'],
    url: 'info_url.fi',
  },
  categories: [{ path: 'keywords.*.id', values: ['yso:p11185'], category: 'concert' }],
  skip: [{ path: 'event_status', values: ['EventCancelled'] }],
};

function event(over = {}) {
  return {
    id: 'helsinki:1',
    last_modified_time: '2026-12-01T10:00:00Z',
    name: { fi: 'Joulukonsertti', en: 'Christmas concert' },
    short_description: { fi: 'Kuorot laulavat.' },
    offers: [{ price: { fi: '10 €' } }],
    start_time: '2026-12-20T17:00:00Z',
    end_time: '2026-12-20T19:00:00Z',
    location: {
      name: { fi: 'Musiikkitalo' },
      street_address: { fi: 'Mannerheimintie 13' },
      position: { type: 'Point', coordinates: [24.9338, 60.1747] },
    },
    info_url: { fi: 'https://example.org/e/1' },
    keywords: [{ id: 'yso:p11185' }],
    event_status: 'EventScheduled',
    ...over,
  };
}

/** A ctx whose fetch answers from [pages] (url → body) and records the calls. */
function ctxFor(pages, calls = []) {
  return {
    now: NOW,
    timeZone: 'Europe/Helsinki',
    log: () => {},
    fetch: async (url) => {
      calls.push(url);
      if (!(url in pages)) return { status: 404, headers: {}, text: 'not found' };
      const body = pages[url];
      return typeof body === 'number'
        ? { status: body, headers: {}, text: '' }
        : { status: 200, headers: {}, text: typeof body === 'string' ? body : JSON.stringify(body) };
    },
  };
}

test('json: a record becomes a valid event item with place, venue, times and link', async () => {
  const items = await runSource(manifest(BASIC), ctxFor({ [BASE]: { meta: {}, data: [event()] } }));
  assert.equal(items.length, 1);
  const [it] = items;
  assert.deepEqual(validateItem(it), { ok: true });
  assert.equal(it.id, 'helsinki:1');
  assert.equal(it.version, '2026-12-01T10:00:00Z');
  assert.equal(it.kind, 'event');
  assert.equal(it.category, 'concert');
  assert.equal(it.title, 'Joulukonsertti');
  assert.equal(it.text, 'Kuorot laulavat.\n10 €');
  assert.deepEqual(it.geometry, { type: 'Point', coordinates: [24.9338, 60.1747] });
  assert.equal(it.address, 'Musiikkitalo, Mannerheimintie 13');
  assert.equal(it.startAt, '2026-12-20T17:00:00Z');
  assert.equal(it.endAt, '2026-12-20T19:00:00Z');
  assert.equal(it.url, 'https://example.org/e/1');

  const noOwn = await runSource(
    manifest({ ...BASIC, linkTemplate: 'https://example.org/events/{id}' }),
    ctxFor({ [BASE]: { data: [event({ info_url: { fi: '' } })] } }),
  );
  assert.equal(noOwn[0].url, 'https://example.org/events/helsinki:1');
  assert.ok(json.validateConfig({ ...BASIC, linkTemplate: 'https://x/' }, manifest(BASIC)).includes('config.linkTemplate: http(s) URL with {id} expected'));
});

test('json: follows next links, and more pages than maxPages fails the run', async () => {
  const p2 = `${BASE}?page=2`;
  const calls = [];
  const pages = {
    [BASE]: { meta: { next: p2 }, data: [event()] },
    [p2]: { meta: { next: null }, data: [event({ id: 'helsinki:2' })] },
  };
  const items = await runSource(manifest(BASIC), ctxFor(pages, calls));
  assert.deepEqual(items.map((i) => i.id), ['helsinki:1', 'helsinki:2']);
  assert.deepEqual(calls, [BASE, p2]);

  await assert.rejects(
    runSource(manifest({ ...BASIC, maxPages: 1 }), ctxFor(pages)),
    /more than 1 pages/,
  );
});

test('json: an HTTP error or broken JSON fails the run (never a partial set)', async () => {
  await assert.rejects(runSource(manifest(BASIC), ctxFor({ [BASE]: 503 })), /HTTP 503/);
  await assert.rejects(runSource(manifest(BASIC), ctxFor({ [BASE]: '<html>' })), /not valid JSON/);
  await assert.rejects(
    runSource(manifest(BASIC), ctxFor({ [BASE]: { data: { not: 'a list' } } })),
    /no list at data/,
  );
});

test('json: ended, cancelled, far-ahead, duplicate and placeless records are left out', async () => {
  const data = [
    event({ id: 'past', start_time: '2026-12-10T17:00:00Z', end_time: '2026-12-10T19:00:00Z' }),
    event({ id: 'old-no-end', start_time: '2026-12-16T17:00:00Z', end_time: null }),
    event({ id: 'cancelled', event_status: 'EventCancelled' }),
    event({ id: 'far', start_time: '2027-06-01T17:00:00Z', end_time: null }),
    event({ id: 'helsinki:1' }),
    event({ id: 'helsinki:1' }),
    event({ id: 'online', location: { name: { fi: '' } } }),
    event({ id: 'running', start_time: '2026-12-01T08:00:00Z', end_time: '2027-01-31T16:00:00Z' }),
  ];
  const logs = [];
  const ctx = { ...ctxFor({ [BASE]: { data } }), log: (m) => logs.push(m) };
  const items = await runSource(manifest({ ...BASIC, withinDays: 90 }), ctx);
  assert.deepEqual(items.map((i) => i.id), ['helsinki:1', 'running']);
  assert.match(logs.join('\n'), /2 ended, 1 skip rule, 1 too far ahead, 1 duplicate, 1 no coordinates/);
});

test('json: lat/lng fields, swapped or outside the box → the address is geocoded by the core instead', async () => {
  const config = {
    feeds: [{ url: BASE, category: 'other' }],
    properties: { id: 'UID', title: 'title', lat: 'lat', lng: 'lng', address: 'place', startAt: 'start' },
    bbox: [119, 21, 123, 26],
  };
  const data = [
    { UID: 'a', title: 'In box', lat: '25.03', lng: '121.56', place: 'Taipei', start: '2026-12-20' },
    { UID: 'b', title: 'Swapped', lat: '121.56', lng: '25.03', place: 'Taipei Arena', start: '2026-12-20' },
    { UID: 'c', title: 'Zero', lat: 0, lng: 0, start: '2026-12-20' },
  ];
  const items = await runSource(manifest(config), ctxFor({ [BASE]: data }));
  assert.deepEqual(items.map((i) => i.id), ['a', 'b']);
  assert.deepEqual(items[0].geometry.coordinates, [121.56, 25.03]);
  assert.equal(items[1].geometry, undefined);
  assert.equal(items[1].address, 'Taipei Arena');
});

test('json: sessions → one pin per venue with its next session that is not over', async () => {
  const config = {
    feeds: [{ url: BASE, category: 'other' }],
    sessions: 'showInfo',
    html: true,
    properties: {
      id: 'UID',
      title: 'title',
      text: ['descriptionFilterHtml', 'session.price'],
      startAt: 'session.time',
      endAt: 'session.endTime',
      lat: 'session.latitude',
      lng: 'session.longitude',
      address: ['session.locationName', 'session.location'],
      url: 'sourceWebPromote',
    },
  };
  const show = (time, lat, endTime = null) => ({
    time,
    endTime,
    latitude: lat,
    longitude: '121.5',
    locationName: '國家音樂廳',
    location: '臺北市中正區中山南路21-1號',
    price: '500',
  });
  const data = [
    {
      UID: 'u1',
      title: '冬季音樂會',
      descriptionFilterHtml: '<p>An evening&nbsp;of music &amp; song</p>',
      sourceWebPromote: 'https://example.org/u1',
      showInfo: [
        show('2026/12/01 19:30:00', '25.0'), // over (no end; 24 h after its start)
        show('2026/12/21 19:30:00', '25.0'),
        show('2026/12/20 19:30:00', '25.0', '2026/12/20 21:30:00'),
        show('2026/12/28 19:30:00', '25.1'),
      ],
    },
    { UID: 'u2', title: 'No sessions', showInfo: [] },
    { UID: 'u3', title: 'All over', showInfo: [show('2026/12/01 19:30:00', '25.0')] },
  ];
  const logs = [];
  const items = await runSource(manifest(config, { timeZone: 'Asia/Taipei' }), {
    ...ctxFor({ [BASE]: data }),
    timeZone: 'Asia/Taipei',
    log: (m) => logs.push(m),
  });
  assert.deepEqual(
    items.map((i) => [i.id, i.startAt]),
    [
      ['u1@121.5,25', '2026-12-20T11:30:00Z'],
      ['u1@121.5,25.1', '2026-12-28T11:30:00Z'],
    ],
  );
  assert.equal(items[0].endAt, '2026-12-20T13:30:00Z');
  assert.equal(items[0].text, 'An evening of music & song\n500');
  assert.equal(items[0].address, '國家音樂廳, 臺北市中正區中山南路21-1號');
  assert.match(logs.join('\n'), /3 records, 2 items \(skipped: 1 no sessions, 1 ended\)/);
  for (const it of items) assert.deepEqual(validateItem(it), { ok: true });
});

test('json: numbered pages, an id from several fields, labels split in a rule', async () => {
  const config = {
    feeds: [{ url: `${BASE}?format=JSON&page=1`, category: 'other' }],
    items: 'event_data',
    pageParam: 'page',
    pageCount: 'total_pages',
    properties: { id: ['created_date', 'organizer'], title: 'title', lat: 'place_lat', lng: 'place_lon', startAt: 'd' },
    categories: [{ path: 'type1', values: ['音楽'], split: ',', category: 'concert' }],
  };
  const ev = (n, type1 = '体感・体験') => ({
    created_date: `2026-03-27 21:21:1${n}`,
    organizer: '川崎市',
    title: `Event ${n}`,
    place_lat: 35.6,
    place_lon: 139.6,
    d: '2026-12-20',
    type1,
  });
  const calls = [];
  const pages = {
    [`${BASE}?format=JSON&page=1`]: { total_pages: 2, event_data: [ev(1, '体感・体験,音楽')] },
    [`${BASE}?format=JSON&page=2`]: { total_pages: 2, event_data: [ev(2)] },
  };
  const items = await runSource(manifest(config), ctxFor(pages, calls));
  assert.equal(calls.length, 2);
  assert.deepEqual(items.map((i) => [i.id, i.category]), [
    ['2026-03-27 21:21:11|川崎市', 'concert'],
    ['2026-03-27 21:21:12|川崎市', 'other'],
  ]);
  assert.equal(json._internal.idAt({ a: 'x'.repeat(90), b: 'y'.repeat(20) }, ['a', 'b']).length, 40);
  assert.equal(json._internal.idAt({ a: 'x' }, ['a', 'b']), 'x');
  assert.equal(json._internal.idAt({ b: 'x' }, ['a', 'b']), undefined);
});

test('json: a date and a time in two fields', async () => {
  const config = {
    feeds: [{ url: BASE, category: 'other' }],
    sessions: 'date_list',
    properties: {
      id: 'id',
      title: 'title',
      startAt: ['session.date', 'session.time_from'],
      endAt: ['session.date', 'session.time_to'],
      lat: 'lat',
      lng: 'lng',
    },
  };
  const rec = (id, list) => ({ id, title: 'Class', lat: 35.53, lng: 139.7, date_list: list });
  const data = [
    rec('k1', [
      { date: '2026-12-17', time_from: '09:30:00', time_to: '12:00:00' },
      { date: '2026-12-19', time_from: '09:30:00', time_to: '12:00:00' },
    ]),
    rec('k2', [{ date: '2026-12-20', time_from: '', time_to: '' }]),
  ];
  const items = await runSource(manifest(config, { timeZone: 'Asia/Tokyo' }), { ...ctxFor({ [BASE]: data }), timeZone: 'Asia/Tokyo' });
  assert.deepEqual(
    items.map((i) => [i.startAt, i.endAt]),
    [
      ['2026-12-19T00:30:00Z', '2026-12-19T03:00:00Z'],
      ['2026-12-19T15:00:00Z', '2026-12-20T14:59:59Z'],
    ],
  );
});

test('json: a "lat,lng" text, and standing offers longer than maxDays are left out', async () => {
  const config = {
    feeds: [{ url: BASE, category: 'other' }],
    items: 'elements',
    maxDays: 92,
    properties: { id: 'acte_id', title: 'titol', startAt: 'data_inici', endAt: 'data_fi', latlng: 'grup_adreca.localitzacio' },
  };
  const rec = (id, start, end, where = '41.4069600,2.1866000') => ({
    acte_id: id,
    titol: 'Concert',
    data_inici: start,
    data_fi: end,
    grup_adreca: { localitzacio: where },
  });
  const data = {
    elements: [
      rec('a', '2026-12-19 00:00:00', '2026-12-19 23:59:59'),
      rec('b', '2026-11-15 00:00:00', '2028-12-13 23:59:59'),
      rec('c', '2026-12-19 00:00:00', '2026-12-19 23:59:59', ''),
    ],
  };
  const items = await runSource(manifest(config, { timeZone: 'Europe/Madrid' }), { ...ctxFor({ [BASE]: data }), timeZone: 'Europe/Madrid' });
  assert.deepEqual(items.map((i) => i.id), ['a']);
  assert.deepEqual(items[0].geometry.coordinates, [2.1866, 41.40696]);
  assert.equal(items[0].startAt, '2026-12-18T23:00:00Z');
});

test('json: dates as publishers write them', () => {
  const { parseWhen } = json._internal;
  const tz = 'Asia/Seoul';
  assert.equal(parseWhen('2026-12-20 00:00:00.0', tz).toISOString(), '2026-12-19T15:00:00.000Z');
  assert.equal(parseWhen('2026/1/5', tz).toISOString(), '2026-01-04T15:00:00.000Z');
  assert.equal(parseWhen('2026.12.20', tz, true).toISOString(), '2026-12-20T14:59:59.000Z');
  assert.equal(parseWhen('20261220', tz).toISOString(), '2026-12-19T15:00:00.000Z');
  assert.equal(parseWhen('2026-12-20T10:00:00+09:00').toISOString(), '2026-12-20T01:00:00.000Z');
  assert.equal(parseWhen(1797000000, tz).toISOString(), new Date(1797000000000).toISOString());
  assert.equal(parseWhen('soon', tz), null);
  assert.equal(parseWhen('', tz), null);
});

test('json: URL date placeholders with a day offset', async () => {
  assert.equal(
    time.expandDateTemplate('https://x/?start={yyyy-MM-dd}&end={yyyy-MM-dd+60}', NOW, 'Europe/Helsinki'),
    'https://x/?start=2026-12-18&end=2027-02-16',
  );
  assert.deepEqual(time.unknownPlaceholders('https://x/{yyyy-MM-dd-1}/{yyyyMMdd+7}'), []);
  assert.deepEqual(time.unknownPlaceholders('https://x/{key}+1'), ['{key}']);

  const calls = [];
  const config = { ...BASIC, feeds: [{ url: `${BASE}?start={yyyy-MM-dd}&end={yyyy-MM-dd+30}`, category: 'other' }] };
  await runSource(manifest(config), ctxFor({}, calls)).catch(() => {});
  assert.deepEqual(calls, [`${BASE}?start=2026-12-18&end=2027-01-17`]);
});

test('json: config checks', () => {
  const m = manifest(BASIC);
  assert.deepEqual(json.validateConfig(BASIC, m), []);
  const errors = json.validateConfig(
    {
      ...BASIC,
      maxPages: 0,
      bbox: [10, 10, 5, 20],
      withinDays: 400,
      extra: 1,
      properties: { ...BASIC.properties, lat: 'lat' },
    },
    m,
  );
  assert.ok(errors.includes('config.extra: unknown setting for json'));
  assert.ok(errors.includes('config.maxPages: integer 1..50'));
  assert.ok(errors.includes('config.bbox: [minLng, minLat, maxLng, maxLat] expected'));
  assert.ok(errors.includes('config.withinDays: integer 1..366'));
  assert.ok(errors.includes('config.properties: lat and lng go together'));
  assert.ok(errors.includes('config.properties: one of position, lat/lng or latlng'));
  assert.ok(
    json
      .validateConfig({ ...BASIC, categories: [{ path: 'x', values: ['1'], category: 'party' }] }, m)
      .includes('config.categories[0].category: "party" is not in produces.categories'),
  );
});
