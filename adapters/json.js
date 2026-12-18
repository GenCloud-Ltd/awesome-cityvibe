'use strict';

// JSON API → Item v1. Generic: the source's `config` says where the list of records is, how to
// reach the next page, and which fields (dot paths) hold the id, title, times, place and so on.
// Made for event APIs (one record, sometimes several sessions), works for any list of records.

const { createHash } = require('node:crypto');
const { defineAdapter } = require('../sdk/define');
const { toArray, cleanText, truncate, stripBom } = require('../sdk/text');
const { parseDateTime, expandDateTemplate, hasDatePlaceholder } = require('../sdk/time');
const {
  isHttpUrl,
  isPath,
  valuesAt,
  asText,
  textAt,
  firstAt,
  matches,
  validateCommon,
  position,
  isoSeconds,
} = require('./lib/fields');

const CONFIG_KEYS = [
  'feeds', 'items', 'next', 'pageParam', 'pageCount', 'maxPages', 'sessions', 'properties', 'html', 'bbox', 'defaultHours',
  'withinDays', 'maxDays', 'categories', 'skip', 'lang', 'kind', 'category', 'link', 'linkTemplate',
];
const FEED_KEYS = ['url', 'category', 'link'];
const PROPERTY_KEYS = [
  'id', 'version', 'title', 'text', 'startAt', 'endAt', 'lat', 'lng', 'latlng', 'position', 'address', 'url',
  'authority',
];
const LIST_KEYS = ['id', 'title', 'text', 'address', 'startAt', 'endAt'];
const DEFAULT_MAX_PAGES = 10;
const DEFAULT_HOURS = 24;
const DAY_MS = 86_400_000;

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

function validateConfig(config, manifest) {
  const errors = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['config: object required'];
  for (const k of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(k)) errors.push(`config.${k}: unknown setting for json`);
  }
  validateCommon(errors, config, manifest, {
    feedKeys: FEED_KEYS,
    propertyKeys: PROPERTY_KEYS,
    listKeys: LIST_KEYS,
    required: ['id', 'title'],
  });
  for (const k of ['items', 'next', 'pageCount', 'sessions']) {
    if (config[k] !== undefined && !isPath(config[k])) errors.push(`config.${k}: dot path expected`);
  }
  if (config.pageParam !== undefined && (typeof config.pageParam !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(config.pageParam))) {
    errors.push('config.pageParam: a query parameter name expected');
  }
  if (config.pageParam !== undefined && config.next !== undefined) errors.push('config: next or pageParam, not both');
  if (config.pageCount !== undefined && config.pageParam === undefined) errors.push('config.pageCount: needs pageParam');
  if (config.maxPages !== undefined && !intIn(config.maxPages, 1, 50)) errors.push('config.maxPages: integer 1..50');
  if (config.html !== undefined && typeof config.html !== 'boolean') errors.push('config.html: true or false');
  if (config.defaultHours !== undefined && !intIn(config.defaultHours, 1, 168)) {
    errors.push('config.defaultHours: integer 1..168');
  }
  if (config.withinDays !== undefined && !intIn(config.withinDays, 1, 366)) {
    errors.push('config.withinDays: integer 1..366');
  }
  if (
    config.linkTemplate !== undefined &&
    (typeof config.linkTemplate !== 'string' || !config.linkTemplate.includes('{id}') || !isHttpUrl(config.linkTemplate))
  ) {
    errors.push('config.linkTemplate: http(s) URL with {id} expected');
  }
  if (config.maxDays !== undefined && !intIn(config.maxDays, 1, 3660)) {
    errors.push('config.maxDays: integer 1..3660');
  }
  if (config.bbox !== undefined) {
    const b = config.bbox;
    const ok =
      Array.isArray(b) &&
      b.length === 4 &&
      b.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      b[0] < b[2] &&
      b[1] < b[3] &&
      b[0] >= -180 &&
      b[2] <= 180 &&
      b[1] >= -90 &&
      b[3] <= 90;
    if (!ok) errors.push('config.bbox: [minLng, minLat, maxLng, maxLat] expected');
  }
  const p = config.properties || {};
  if ((p.lat === undefined) !== (p.lng === undefined)) {
    errors.push('config.properties: lat and lng go together');
  }
  if ([p.position, p.lat, p.latlng].filter((x) => x !== undefined).length > 1) {
    errors.push('config.properties: one of position, lat/lng or latlng');
  }
  return errors;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date or date-time as publishers write it → Date (or null). Accepts ISO 8601, `2026/12/20 19:30`,
 * `2026.12.20`, `20261220`, and epoch seconds / milliseconds. Without an offset it is read in
 * [timeZone]. A date alone is the start of that day, or its last second when [endOfDay].
 */
function parseWhen(value, timeZone, endOfDay = false) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value > 1e11 ? value : value * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value !== 'string') return null;
  let s = value.trim();
  if (!s) return null;
  s = s.replace(/^(\d{4})(\d{2})(\d{2})(?=$|[T ])/, '$1-$2-$3');
  s = s.replace(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
  if (DATE_ONLY_RE.test(s) && endOfDay) s += 'T23:59:59';
  return parseDateTime(s, timeZone);
}

const inBox = ([lng, lat], b) => !b || (lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3]);

/** The record's place: a GeoJSON Point / [lng, lat] at `position`, numbers at `lat` + `lng`, or a "lat,lng" text at `latlng`. */
function placeOf(scope, map, bbox) {
  let pair = null;
  if (map.position) {
    const v = firstAt(scope, map.position);
    if (Array.isArray(v)) pair = v;
    else if (v && typeof v === 'object' && v.type === 'Point') pair = v.coordinates;
  } else if (map.latlng) {
    const parts = asText(firstAt(scope, map.latlng)).split(/[,;\s]+/).filter(Boolean);
    if (parts.length === 2) pair = [Number(parts[1]), Number(parts[0])];
  } else if (map.lat && map.lng) {
    const lat = firstAt(scope, map.lat);
    const lng = firstAt(scope, map.lng);
    const num = (x) => (typeof x === 'string' && x.trim() !== '' ? Number(x) : x);
    if (lat !== undefined && lng !== undefined) pair = [num(lng), num(lat)];
  }
  const pos = position(pair);
  return pos && inBox(pos, bbox) ? pos : null;
}

/**
 * The record's id: the value at `id`, or – for publishers without one – the values at a list of
 * paths joined with "|" (a hash when that gets long). The first part is required; empty later
 * parts are left out.
 */
function idAt(scope, paths) {
  if (!Array.isArray(paths)) return firstAt(scope, paths);
  const parts = paths.map((p) => cleanText(asText(firstAt(scope, p))));
  if (!parts[0]) return undefined;
  const joined = parts.filter(Boolean).join('|');
  return joined.length > 100 ? createHash('sha1').update(joined).digest('hex') : joined;
}

/** The value at a date path; a list of paths (a date and a time apart) is joined with a space. */
const whenAt = (scope, paths) =>
  Array.isArray(paths)
    ? paths.map((p) => cleanText(asText(firstAt(scope, p)))).filter(Boolean).join(' ')
    : firstAt(scope, paths);

/** The scope a record's paths read: the record itself, plus `session.` for one of its sessions. */
const scopeOf = (record, session) =>
  session === undefined ? record : { ...(record && typeof record === 'object' ? record : {}), session };

/** One record (or one of its sessions) → one Item v1, or null (then `reason.why` says why). */
function recordToItem(scope, opts, reason = {}) {
  const { config, kind, category, link, now, timeZone } = opts;
  const map = config.properties;
  const rawId = idAt(scope, map.id);
  if (rawId === undefined || typeof rawId === 'object') {
    reason.why = 'no id';
    return null;
  }
  for (const rule of config.skip || []) {
    if (matches(scope, rule)) {
      reason.why = 'skip rule';
      return null;
    }
  }

  const startAt = map.startAt ? parseWhen(whenAt(scope, map.startAt), timeZone) : null;
  const endAt = map.endAt ? parseWhen(whenAt(scope, map.endAt), timeZone, true) : null;
  const hours = config.defaultHours || DEFAULT_HOURS;
  const overAt = endAt || (startAt ? new Date(startAt.getTime() + hours * 3_600_000) : null);
  if (overAt && overAt.getTime() < now.getTime()) {
    reason.why = 'ended';
    return null;
  }
  if (config.maxDays && startAt && endAt && endAt.getTime() - startAt.getTime() > config.maxDays * DAY_MS) {
    reason.why = 'too long';
    return null;
  }
  if (config.withinDays && startAt && startAt.getTime() > now.getTime() + config.withinDays * DAY_MS) {
    reason.why = 'too far ahead';
    return null;
  }

  const html = config.html === true;
  const title = truncate(
    textAt(scope, map.title, ' ', html).replace(/^[\s:;,.\-–—]+/, '').replace(/[\s,;:]+$/, ''),
    120,
  );
  if (!title) {
    reason.why = 'no title';
    return null;
  }

  const pos = placeOf(scope, map, config.bbox);
  const address = map.address ? truncate(textAt(scope, map.address, ', ', html), 300) : '';
  if (!pos && !address) {
    reason.why = 'no coordinates';
    return null;
  }

  let text = map.text ? textAt(scope, map.text, '\n', html) : '';
  text = text && text !== title ? truncate(text, 2000) : undefined;

  let cat = category;
  for (const rule of config.categories || []) {
    if (matches(scope, rule)) {
      cat = rule.category;
      break;
    }
  }

  const version = map.version ? asText(firstAt(scope, map.version)) : '';
  const ownUrl = map.url ? cleanText(asText(firstAt(scope, map.url))) : '';
  const authority = map.authority ? cleanText(asText(firstAt(scope, map.authority))) : '';

  const item = { id: String(rawId).trim() };
  if (!item.id) {
    reason.why = 'no id';
    return null;
  }
  if (version) item.version = version;
  item.kind = kind;
  item.category = cat;
  item.title = title;
  if (text) item.text = text;
  if (config.lang) item.lang = config.lang;
  if (pos) item.geometry = { type: 'Point', coordinates: pos };
  if (address) item.address = address;
  if (startAt) item.startAt = isoSeconds(startAt);
  if (endAt && (!startAt || endAt > startAt)) item.endAt = isoSeconds(endAt);
  // The record's own link, else its page on the publisher's site (`linkTemplate`), else the source's.
  const page = config.linkTemplate
    ? config.linkTemplate.replace('{id}', encodeURIComponent(String(rawId).trim()).replace(/%3A/gi, ':'))
    : '';
  const url = ownUrl && isHttpUrl(ownUrl) ? ownUrl : page || link;
  if (url) item.url = url;
  if (authority) item.authority = truncate(authority, 200);
  return item;
}

/** The records of one response: the list at `items` (or the response itself). */
function recordsOf(doc, itemsPath, url) {
  const list = itemsPath ? firstAt(doc, itemsPath) : doc;
  if (list === undefined && itemsPath) return [];
  if (!Array.isArray(list)) throw new Error(`json: ${url}: no list at ${itemsPath || 'the top'}`);
  return list;
}

async function fetchJson(url, ctx) {
  let res;
  try {
    res = await ctx.fetch(url, { headers: { accept: 'application/json' } });
  } catch (e) {
    throw new Error(`json: ${url}: ${e.message}`);
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`json: ${url}: HTTP ${res.status}`);
  try {
    return JSON.parse(stripBom(res.text || ''));
  } catch (e) {
    throw new Error(`json: ${url}: not valid JSON (${e.message})`);
  }
}

/** All records of a feed, page after page; more pages than `maxPages` is an error (never a partial set). */
async function fetchRecords(feed, config, ctx) {
  const first = hasDatePlaceholder(feed.url) ? expandDateTemplate(feed.url, ctx.now, ctx.timeZone) : feed.url;
  const maxPages = config.maxPages || DEFAULT_MAX_PAGES;
  const records = [];
  const seen = new Set();
  let url = first;
  for (let page = 1; ; page++) {
    seen.add(url);
    const doc = await fetchJson(url, ctx);
    const list = recordsOf(doc, config.items, url);
    records.push(...list);
    let nextUrl = '';
    if (config.pageParam) {
      // Numbered pages: up to the count the answer gives, or until a page comes back empty.
      const count = config.pageCount ? Number(asText(firstAt(doc, config.pageCount))) : NaN;
      const more = Number.isFinite(count) ? page < count : list.length > 0;
      if (!more) break;
      const u = new URL(first);
      u.searchParams.set(config.pageParam, String(page + 1));
      nextUrl = u.toString();
    } else {
      const next = config.next ? asText(firstAt(doc, config.next)).trim() : '';
      if (!next) break;
      nextUrl = new URL(next, url).toString();
    }
    if (seen.has(nextUrl)) break;
    if (page >= maxPages) throw new Error(`json: ${first}: more than ${maxPages} pages (raise maxPages or narrow the query)`);
    url = nextUrl;
  }
  return { url: first, records };
}

async function run({ manifest, config, ctx }) {
  const kind = config.kind || manifest.produces.kind;
  // All feeds or nothing: a partial run would make the core resolve the missing records.
  const feeds = [];
  for (const feed of config.feeds) feeds.push({ feed, ...(await fetchRecords(feed, config, ctx)) });

  const items = [];
  const ids = new Set();
  for (const { feed, url, records } of feeds) {
    const opts = {
      config,
      kind,
      category: feed.category || config.category,
      link: feed.link || config.link,
      now: ctx.now,
      timeZone: ctx.timeZone,
    };
    const skipped = {};
    const skip = (why) => {
      skipped[why] = (skipped[why] || 0) + 1;
    };
    let added = 0;
    const add = (item) => {
      if (ids.has(item.id)) return skip('duplicate');
      ids.add(item.id);
      items.push(item);
      added++;
    };
    for (const record of records) {
      if (!config.sessions) {
        const reason = {};
        const item = recordToItem(record, opts, reason);
        if (item) add(item);
        else skip(reason.why);
        continue;
      }
      const sessions = toArray(firstAt(record, config.sessions));
      if (sessions.length === 0) {
        skip('no sessions');
        continue;
      }
      // A record with sessions (dates, venues): one pin per place, showing its next session that
      // is not over. When that one passes, the next run moves the pin on to the following date.
      const byPlace = new Map();
      const reasons = [];
      for (const session of sessions) {
        const reason = {};
        const item = recordToItem(scopeOf(record, session), opts, reason);
        if (!item) {
          reasons.push(reason.why);
          continue;
        }
        const place = item.geometry ? item.geometry.coordinates.join(',') : item.address;
        const held = byPlace.get(place);
        if (!held || (item.startAt || '') < (held.startAt || '')) byPlace.set(place, item);
      }
      if (byPlace.size === 0) {
        skip(reasons.length ? reasons[reasons.length - 1] : 'no sessions');
        continue;
      }
      for (const [place, item] of byPlace) {
        // Keyed by venue, so the pin stays the same post from one date to the next.
        item.id = `${item.id}@${place.length > 40 ? createHash('sha1').update(place).digest('hex').slice(0, 12) : place}`;
        add(item);
      }
    }
    const why = Object.entries(skipped).map(([k, n]) => `${n} ${k}`).join(', ');
    ctx.log(`json: ${url}: ${records.length} records, ${added} items${why ? ` (skipped: ${why})` : ''}`);
  }
  return items;
}

module.exports = defineAdapter({
  name: 'json',
  description: 'JSON API: a list of records (with paging), fields chosen by dot paths; one item per record (per venue for records with sessions).',
  validateConfig,
  urls: (config) => toArray(config && config.feeds).map((f) => f && f.url).filter(Boolean),
  run,
  // exported for tests
  _internal: { parseWhen, placeOf, recordToItem, recordsOf, fetchRecords, valuesAt, idAt },
});
