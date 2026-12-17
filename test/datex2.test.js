'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runSource, validateItem } = require('..');
const datex2 = require('../adapters/datex2');

const NOW = new Date('2026-12-17T14:00:00+02:00');

function situation({ id = 's1', version = '2', end = '2027-01-31T23:59:59+0200', start = '2026-12-01T08:00:00+0200', points = [[42.7, 23.3]], values = ['Заглавие', 'Описание на ремонта', 'ОПУ София'], severity = 'high', extra = '' } = {}) {
  const pts = points
    .map(([lat, lng]) => `<pointByCoordinates><pointCoordinates><latitude>${lat}</latitude><longitude>${lng}</longitude></pointCoordinates></pointByCoordinates>`)
    .join('');
  const vals = values.map((v) => `<value lang="bg">${v}</value>`).join('') + '<value lang="en"></value>';
  return `<situation id="${id}" version="${version}"><overallSeverity>${severity}</overallSeverity>
<headerInformation><informationStatus>real</informationStatus></headerInformation>
<situationRecord xsi:type="Roadworks" id="${id}" version="1"><validity><validityStatus>definedByValidityTimeSpec</validityStatus>
<validityTimeSpecification><overallStartTime>${start}</overallStartTime>${end ? `<overallEndTime>${end}</overallEndTime>` : ''}</validityTimeSpecification></validity>
<generalPublicComment><comment><values>${vals}</values></comment></generalPublicComment>
<groupOfLocations xsi:type="Point">${pts}</groupOfLocations>${extra}</situationRecord></situation>`;
}

function doc(...situations) {
  return `<?xml version="1.0" encoding="UTF-16"?><d2LogicalModel xmlns="http://datex2.eu/schema/2/2_0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><payloadPublication xsi:type="SituationPublication" lang="bg">${situations.join('')}</payloadPublication></d2LogicalModel>`;
}

function manifest(config) {
  return {
    id: 'test-datex',
    version: '1.0.0',
    name: { en: 'Test' },
    description: { en: 'Test' },
    region: 'bg',
    maintainer: 'someone',
    official: true,
    timeZone: 'Europe/Sofia',
    licence: { name: 'Test', url: 'https://example.org/', attribution: 'Test', publicApi: false },
    hosts: ['example.org'],
    schedule: { everyMinutes: 15 },
    produces: { kind: 'incident', categories: ['road_block', 'other'] },
    adapter: 'datex2',
    config: {
      lang: 'bg',
      commentRoles: ['title', 'text', 'authority'],
      feeds: [{ url: 'https://example.org/{yyyyMMdd}_a.xml', category: 'road_block', link: 'https://example.org/a' }],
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
        return typeof r === 'string' ? { status: 200, headers: {}, text: r } : r;
      },
    },
  };
}

test('maps a situation to Item v1', async () => {
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': doc(situation()) });
  const items = await runSource(manifest(), ctx);
  assert.deepEqual(items, [
    {
      id: 's1',
      version: '2.1',
      kind: 'incident',
      category: 'road_block',
      title: 'Заглавие',
      text: 'Описание на ремонта',
      lang: 'bg',
      geometry: { type: 'Point', coordinates: [23.3, 42.7] },
      startAt: '2026-12-01T06:00:00Z',
      endAt: '2027-01-31T21:59:59Z',
      url: 'https://example.org/a',
      severity: 'high',
      authority: 'ОПУ София',
    },
  ]);
  assert.equal(validateItem(items[0]).ok, true);
});

test('several points become a MultiPoint [lng, lat]; duplicates and 0,0 dropped', async () => {
  const s = situation({ points: [[41.1, 24.1], [41.2, 24.2], [41.1, 24.1], [0, 0], [41.3, 24.3]] });
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': doc(s) });
  const [item] = await runSource(manifest(), ctx);
  assert.deepEqual(item.geometry, { type: 'MultiPoint', coordinates: [[24.1, 41.1], [24.2, 41.2], [24.3, 41.3]] });
});

test('skips ended situations and those without coordinates; keeps open-ended ones', async () => {
  const xml = doc(
    situation({ id: 'ended', end: '2026-12-17T13:59:59+0200' }),
    situation({ id: 'nowhere', points: [] }),
    situation({ id: 'open', end: null }),
    situation({ id: 'later', end: '2026-12-17T14:00:01+0200' }),
  );
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': xml });
  const items = await runSource(manifest(), ctx);
  assert.deepEqual(items.map((i) => i.id), ['open', 'later']);
  assert.equal(items[0].endAt, undefined);
});

test('dedupes by id across feeds, the first feed wins', async () => {
  const cfg = {
    feeds: [
      { url: 'https://example.org/{yyyyMMdd}_a.xml', category: 'road_block', link: 'https://example.org/a' },
      { url: 'https://example.org/{yyyyMMdd}_b.xml', category: 'other', link: 'https://example.org/b' },
    ],
  };
  const { ctx } = ctxWith({
    'https://example.org/20261217_a.xml': doc(situation({ id: 'x' })),
    'https://example.org/20261217_b.xml': doc(situation({ id: 'x' }), situation({ id: 'y' })),
  });
  const items = await runSource(manifest(cfg), ctx);
  assert.deepEqual(items.map((i) => [i.id, i.category, i.url]), [
    ['x', 'road_block', 'https://example.org/a'],
    ['y', 'other', 'https://example.org/b'],
  ]);
});

test('the dated URL uses the source time zone; 404 falls back to the day before', async () => {
  // 23:30 UTC on the 16th is already the 17th in Sofia.
  const { ctx, calls } = ctxWith({ 'https://example.org/20261216_a.xml': doc(situation()) });
  ctx.now = new Date('2026-12-16T23:30:00Z');
  const items = await runSource(manifest({ fallbackDays: 1 }), ctx);
  assert.deepEqual(calls, ['https://example.org/20261217_a.xml', 'https://example.org/20261216_a.xml']);
  assert.equal(items.length, 1);
});

test('without fallback a missing feed fails the whole run', async () => {
  const { ctx } = ctxWith({});
  await assert.rejects(runSource(manifest(), ctx), /feed not found/);
});

test('a server error fails the run', async () => {
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': { status: 503, headers: {}, text: '' } });
  await assert.rejects(runSource(manifest(), ctx), /HTTP 503/);
});

test('rejects documents that are not a SituationPublication', async () => {
  const xml = '<d2LogicalModel xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><payloadPublication xsi:type="MeasuredDataPublication"/></d2LogicalModel>';
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': xml });
  await assert.rejects(runSource(manifest(), ctx), /SituationPublication expected/);
});

test('caps title at 120 and text at 2000 characters; trims stray punctuation', async () => {
  const s = situation({ values: [`: ${'Дълго заглавие '.repeat(20)},`, 'т'.repeat(3000), 'ОПУ'] });
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': doc(s) });
  const [item] = await runSource(manifest(), ctx);
  assert.ok(Array.from(item.title).length <= 120);
  assert.ok(item.title.startsWith('Дълго'));
  assert.ok(item.title.endsWith('…'));
  assert.equal(Array.from(item.text).length, 2000);
  assert.equal(validateItem(item).ok, true);
});

test('default commentRoles: the first value is the text, the title comes from it', async () => {
  const cfg = { commentRoles: undefined, lang: undefined };
  const m = manifest(cfg);
  delete m.config.commentRoles;
  delete m.config.lang;
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': doc(situation({ values: ['Само текст'] })) });
  const [item] = await runSource(m, ctx);
  assert.equal(item.title, 'Само текст');
  assert.equal(item.text, undefined);
  assert.equal(item.authority, undefined);
});

test('severity map', async () => {
  const xml = doc(
    situation({ id: 'a', severity: 'highest' }),
    situation({ id: 'b', severity: 'medium' }),
    situation({ id: 'c', severity: 'lowest' }),
    situation({ id: 'd', severity: 'unknown' }),
  );
  const { ctx } = ctxWith({ 'https://example.org/20261217_a.xml': xml });
  const items = await runSource(manifest(), ctx);
  assert.deepEqual(items.map((i) => i.severity), ['high', 'medium', 'low', undefined]);
});

test('reads locationForDisplay of non-point locations', () => {
  const positions = datex2._internal.collectPositions({
    '@type': 'Linear',
    locationForDisplay: { latitude: '42.5', longitude: '25.5' },
  });
  assert.deepEqual(positions, [[25.5, 42.5]]);
});

test('config validation', () => {
  const m = manifest();
  assert.deepEqual(datex2.validateConfig(m.config, m), []);
  const errors = datex2.validateConfig(
    { feeds: [{ url: 'ftp://x/{nope}', category: 'flood' }], fallbackDays: 9, commentRoles: ['body'], kind: 'event', typo: 1 },
    m,
  );
  const text = errors.join('\n');
  for (const part of ['config.typo', 'url: http(s)', 'not in produces.categories', 'fallbackDays', 'commentRoles', 'differs from produces.kind']) {
    assert.ok(text.includes(part), `expected an error about ${part}:\n${text}`);
  }
  assert.match(
    datex2.validateConfig({ feeds: [{ url: 'https://example.org/{nope}', category: 'road_block' }] }, m).join(),
    /unknown placeholder \{nope\}/,
  );
});
