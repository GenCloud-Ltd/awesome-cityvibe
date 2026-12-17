'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SDK } = require('..');

test('parseDateTime handles offsets with and without a colon', () => {
  const iso = (s, tz) => SDK.parseDateTime(s, tz)?.toISOString();
  assert.equal(iso('2026-12-31T23:59:59+0200'), '2026-12-31T21:59:59.000Z');
  assert.equal(iso('2026-12-31T23:59:59+02:00'), '2026-12-31T21:59:59.000Z');
  assert.equal(iso('2026-12-31T23:59:59+02'), '2026-12-31T21:59:59.000Z');
  assert.equal(iso('2026-07-01T10:00:00-0430'), '2026-07-01T14:30:00.000Z');
  assert.equal(iso('2026-12-31T23:59:59.5Z'), '2026-12-31T23:59:59.500Z');
  assert.equal(iso('2026-12-31 08:00'), '2026-12-31T08:00:00.000Z');
  // no offset → read in the given zone (winter +2, summer +3 in Sofia)
  assert.equal(iso('2026-12-31T08:00:00', 'Europe/Sofia'), '2026-12-31T06:00:00.000Z');
  assert.equal(iso('2026-07-31T08:00:00', 'Europe/Sofia'), '2026-07-31T05:00:00.000Z');
  assert.equal(SDK.parseDateTime('soon'), null);
  assert.equal(SDK.parseDateTime('2026-13-01T00:00:00Z'), null);
});

test('formatInZone and expandDateTemplate', () => {
  const now = new Date('2026-12-16T22:30:00Z'); // 00:30 on the 17th in Sofia
  assert.equal(SDK.formatInZone(now, 'Europe/Sofia', 'yyyyMMdd'), '20261217');
  assert.equal(SDK.formatInZone(now, 'UTC', 'yyyy-MM-dd HH:mm'), '2026-12-16 22:30');
  assert.equal(SDK.expandDateTemplate('https://x.org/{yyyyMMdd}_r.xml', now, 'Europe/Sofia', -1), 'https://x.org/20261216_r.xml');
  const newYear = new Date('2027-01-01T10:00:00Z');
  assert.equal(SDK.expandDateTemplate('{yyyy}/{MM}/{dd}', newYear, 'UTC', -1), '2026/12/31');
});

test('decodeText: UTF-8 by default whatever the XML declares, BOMs respected', () => {
  const s = '<?xml version="1.0" encoding="UTF-16"?><a>Път</a>';
  assert.equal(SDK.decodeText(Buffer.from(s, 'utf8')), s);
  assert.equal(SDK.decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, 'utf8')])), s);
  assert.equal(SDK.decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')])), s);
  const be = Buffer.from(s, 'utf16le').swap16();
  assert.equal(SDK.decodeText(Buffer.concat([Buffer.from([0xfe, 0xff]), be])), s);
});

test('truncate and cleanText', () => {
  assert.equal(SDK.cleanText('  a\n\t b  '), 'a b');
  assert.equal(SDK.truncate('short', 10), 'short');
  const t = SDK.truncate('one two three four five six', 15);
  assert.ok(Array.from(t).length <= 15);
  assert.ok(t.endsWith('…'));
});

test('hostAllowed and guardFetch', async () => {
  assert.equal(SDK.hostAllowed('https://datasheet.api.bg/files/x.xml', ['datasheet.api.bg']), true);
  assert.equal(SDK.hostAllowed('https://DATASHEET.api.bg/x', ['datasheet.api.bg']), true);
  assert.equal(SDK.hostAllowed('https://api.bg/x', ['datasheet.api.bg']), false);
  assert.equal(SDK.hostAllowed('https://datasheet.api.bg.evil.example/x', ['datasheet.api.bg']), false);
  assert.equal(SDK.hostAllowed('file:///etc/passwd', ['datasheet.api.bg']), false);
  const guarded = SDK.guardFetch(async () => ({ status: 200, headers: {}, text: 'ok' }), ['a.example']);
  assert.equal((await guarded('https://a.example/')).text, 'ok');
  await assert.rejects(guarded('https://b.example/'), SDK.HostNotAllowedError);
});

test('createHttpFetch checks hosts on redirects, decodes and caps the body', async () => {
  const responses = {
    'https://a.example/start': new Response(null, { status: 302, headers: { location: '/next' } }),
    'https://a.example/next': new Response(Buffer.from('Път', 'utf8'), { status: 200, headers: { 'content-type': 'text/xml' } }),
    'https://a.example/away': new Response(null, { status: 301, headers: { location: 'https://b.example/' } }),
    'https://a.example/big': new Response('x'.repeat(100), { status: 200 }),
  };
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push([url, opts.headers['user-agent']]);
    return responses[url];
  };
  const f = SDK.createHttpFetch({ hosts: ['a.example'], fetchImpl, maxBytes: 50 });
  const res = await f('https://a.example/start');
  assert.equal(res.status, 200);
  assert.equal(res.text, 'Път');
  assert.equal(res.headers['content-type'], 'text/xml');
  assert.equal(seen[0][1], SDK.USER_AGENT);
  await assert.rejects(f('https://a.example/away'), /host not allowed/);
  await assert.rejects(f('https://a.example/big'), /too large/);
  await assert.rejects(f('https://c.example/'), /host not allowed/);
});

test('defineSource and defineAdapter', () => {
  const s = SDK.defineSource({ async run() { return []; } });
  assert.equal(s.apiVersion, 1);
  assert.throws(() => SDK.defineSource({}), /run/);
  const a = SDK.defineAdapter({ name: 'demo', run: async () => [] });
  assert.deepEqual(a.validateConfig({}), []);
  assert.throws(() => SDK.defineAdapter({ name: 'Bad Name', run() {} }), /kebab/);
});
