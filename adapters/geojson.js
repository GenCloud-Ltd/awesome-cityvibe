'use strict';

// GeoJSON FeatureCollection → Item v1.
// Generic: the source's `config` says which properties hold the id, title, times and so on.

const { defineAdapter } = require('../sdk/define');
const { toArray, cleanText, truncate, stripBom } = require('../sdk/text');
const { parseDateTime, expandDateTemplate, hasDatePlaceholder } = require('../sdk/time');
const {
  isHttpUrl,
  valuesAt,
  asText,
  textAt,
  firstAt,
  matches,
  validateCommon,
  position,
  isoSeconds,
} = require('./lib/fields');

const CONFIG_KEYS = ['feeds', 'properties', 'categories', 'skip', 'startedOnly', 'maxPoints', 'lang', 'kind', 'category', 'link'];
const FEED_KEYS = ['url', 'category', 'link'];
const PROPERTY_KEYS = ['id', 'version', 'title', 'text', 'startAt', 'endAt', 'authority', 'url'];
const DEFAULT_MAX_POINTS = 25;

function validateConfig(config, manifest) {
  const errors = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['config: object required'];
  for (const k of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(k)) errors.push(`config.${k}: unknown setting for geojson`);
  }
  validateCommon(errors, config, manifest, {
    feedKeys: FEED_KEYS,
    propertyKeys: PROPERTY_KEYS,
    listKeys: ['title', 'text'],
    required: ['id', 'title'],
  });
  if (config.startedOnly !== undefined && typeof config.startedOnly !== 'boolean') {
    errors.push('config.startedOnly: true or false');
  }
  if (config.maxPoints !== undefined) {
    const n = config.maxPoints;
    if (!Number.isInteger(n) || n < 1 || n > 100) errors.push('config.maxPoints: integer 1..100');
  }
  return errors;
}

/** The lines of a geometry (a Point is a line of one); null for types Item v1 cannot carry. */
function linesOf(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const c = geometry.coordinates;
  switch (geometry.type) {
    case 'Point':
      return [[c]];
    case 'MultiPoint':
    case 'LineString':
      return [toArray(c)];
    case 'MultiLineString':
      return toArray(c).map(toArray);
    case 'GeometryCollection': {
      const parts = toArray(geometry.geometries).map(linesOf);
      return parts.some((x) => x === null) ? null : parts.flat();
    }
    default:
      return null; // Polygon and others: no honest single place
  }
}

/** Evenly spaced picks of [list] (first and last kept), at most [n]. */
function sample(list, n) {
  if (list.length <= n) return list;
  if (n === 1) return [list[0]];
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[Math.round((i * (list.length - 1)) / (n - 1))]);
  return out;
}

/**
 * Geometry → Point or MultiPoint. A line keeps its start and end and evenly spaced points
 * between; the first position (where CityVibe puts the pin) is the start of the first line.
 */
function geometryOf(geometry, maxPoints) {
  if (!geometry) return { why: 'no coordinates' };
  const lines = linesOf(geometry);
  if (!lines) return { why: 'unsupported geometry' };
  const seen = new Set();
  const all = [];
  for (const line of lines) {
    for (const p of line) {
      const pos = position(p);
      if (!pos) continue;
      const key = pos.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(pos);
    }
  }
  if (all.length === 0) return { why: 'no coordinates' };
  if (all.length === 1) return { geometry: { type: 'Point', coordinates: all[0] } };
  return { geometry: { type: 'MultiPoint', coordinates: sample(all, maxPoints) } };
}

/** One feature → one Item v1, or null (then `reason.why` says why). */
function featureToItem(feature, opts, reason = {}) {
  const { config, kind, category, link, now, timeZone } = opts;
  const props = (feature && feature.properties) || {};
  const map = config.properties;
  const rawId = firstAt(props, map.id) ?? (feature && feature.id);
  if (rawId === undefined || rawId === null || rawId === '' || typeof rawId === 'object') {
    reason.why = 'no id';
    return null;
  }
  for (const rule of config.skip || []) {
    if (matches(props, rule)) {
      reason.why = 'skip rule';
      return null;
    }
  }

  const startAt = parseDateTime(asText(firstAt(props, map.startAt)), timeZone);
  const endAt = parseDateTime(asText(firstAt(props, map.endAt)), timeZone);
  if (endAt && endAt.getTime() < now.getTime()) {
    reason.why = 'ended';
    return null;
  }
  if (config.startedOnly && startAt && startAt.getTime() > now.getTime()) {
    reason.why = 'not started';
    return null;
  }

  const { geometry, why } = geometryOf(feature && feature.geometry, config.maxPoints || DEFAULT_MAX_POINTS);
  if (!geometry) {
    reason.why = why;
    return null;
  }

  // Publishers leave stray punctuation and spaces around titles ("Tie 110, Salo. Tietyö. ").
  const title = truncate(textAt(props, map.title, ' ').replace(/^[\s:;,.\-–—]+/, '').replace(/[\s,;:]+$/, ''), 120);
  if (!title) {
    reason.why = 'no title';
    return null;
  }
  let text = map.text ? textAt(props, map.text) : '';
  text = text && text !== title ? truncate(text, 2000) : undefined;

  let cat = category;
  for (const rule of config.categories || []) {
    if (matches(props, rule)) {
      cat = rule.category;
      break;
    }
  }

  const version = map.version ? asText(firstAt(props, map.version)) : '';
  const ownUrl = map.url ? asText(firstAt(props, map.url)) : '';
  const authority = map.authority ? cleanText(asText(firstAt(props, map.authority))) : '';

  const item = { id: String(rawId) };
  if (version) item.version = version;
  item.kind = kind;
  item.category = cat;
  item.title = title;
  if (text) item.text = text;
  if (config.lang) item.lang = config.lang;
  item.geometry = geometry;
  if (startAt) item.startAt = isoSeconds(startAt);
  if (endAt) item.endAt = isoSeconds(endAt);
  const url = ownUrl && isHttpUrl(ownUrl) ? ownUrl : link;
  if (url) item.url = url;
  if (authority) item.authority = truncate(authority, 200);
  return item;
}

/** Parses a GeoJSON FeatureCollection; returns its features. */
function parseFeatures(text) {
  let doc;
  try {
    doc = JSON.parse(stripBom(text));
  } catch (e) {
    throw new Error(`geojson: not valid JSON (${e.message})`);
  }
  if (!doc || doc.type !== 'FeatureCollection' || !Array.isArray(doc.features)) {
    throw new Error('geojson: FeatureCollection expected');
  }
  return doc.features;
}

async function fetchFeed(feed, ctx) {
  const url = hasDatePlaceholder(feed.url) ? expandDateTemplate(feed.url, ctx.now, ctx.timeZone) : feed.url;
  let res;
  try {
    res = await ctx.fetch(url);
  } catch (e) {
    throw new Error(`geojson: ${url}: ${e.message}`);
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`geojson: ${url}: HTTP ${res.status}`);
  return { url, text: res.text || '' };
}

async function run({ manifest, config, ctx }) {
  const kind = config.kind || manifest.produces.kind;
  // All feeds or nothing: a partial run would make the core resolve the missing feed's records.
  const docs = [];
  for (const feed of config.feeds) docs.push({ feed, ...(await fetchFeed(feed, ctx)) });

  const items = [];
  const ids = new Set();
  for (const { feed, url, text } of docs) {
    const features = parseFeatures(text);
    const skipped = {};
    let added = 0;
    for (const f of features) {
      const reason = {};
      const item = featureToItem(
        f,
        {
          config,
          kind,
          category: feed.category || config.category,
          link: feed.link || config.link,
          now: ctx.now,
          timeZone: ctx.timeZone,
        },
        reason,
      );
      if (!item) {
        skipped[reason.why] = (skipped[reason.why] || 0) + 1;
        continue;
      }
      if (ids.has(item.id)) {
        skipped.duplicate = (skipped.duplicate || 0) + 1;
        continue;
      }
      ids.add(item.id);
      items.push(item);
      added++;
    }
    const why = Object.entries(skipped).map(([k, n]) => `${n} ${k}`).join(', ');
    ctx.log(`geojson: ${url}: ${features.length} features, ${added} items${why ? ` (skipped: ${why})` : ''}`);
  }
  return items;
}

module.exports = defineAdapter({
  name: 'geojson',
  description: 'GeoJSON FeatureCollection (JSON): one item per feature, properties chosen by dot paths.',
  validateConfig,
  urls: (config) => toArray(config && config.feeds).map((f) => f && f.url).filter(Boolean),
  run,
  // exported for tests
  _internal: { valuesAt, asText, textAt, geometryOf, featureToItem, parseFeatures, sample },
});
