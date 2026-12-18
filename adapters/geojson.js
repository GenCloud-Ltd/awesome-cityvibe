'use strict';

// GeoJSON FeatureCollection → Item v1.
// Generic: the source's `config` says which properties hold the id, title, times and so on.

const { defineAdapter } = require('../sdk/define');
const { toArray, cleanText, truncate, stripBom } = require('../sdk/text');
const { parseDateTime, expandDateTemplate, unknownPlaceholders, hasDatePlaceholder } = require('../sdk/time');

const KINDS = ['incident', 'event', 'signal'];
const CONFIG_KEYS = ['feeds', 'properties', 'categories', 'skip', 'startedOnly', 'maxPoints', 'lang', 'kind', 'category', 'link'];
const FEED_KEYS = ['url', 'category', 'link'];
const PROPERTY_KEYS = ['id', 'version', 'title', 'text', 'startAt', 'endAt', 'authority', 'url'];
const RULE_KEYS = ['path', 'values', 'category'];
const CATEGORY_RE = /^[a-z][a-z0-9_]*$/;
const PATH_RE = /^[^.\s]+(\.[^.\s]+)*$/;
const DEFAULT_MAX_POINTS = 25;

const isHttpUrl = (v) => {
  try {
    const u = new URL(String(v).replace(/\{[^{}]*\}/g, 'x'));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

const isPath = (p) => typeof p === 'string' && PATH_RE.test(p);
const isPathList = (p) => isPath(p) || (Array.isArray(p) && p.length > 0 && p.every(isPath));

/**
 * Values at a dot path inside [obj]: `a.b`, `a.0.b` (array index), `a.*.b` (every element).
 * Always a flat array; missing parts give [].
 */
function valuesAt(obj, path) {
  let current = [obj];
  for (const part of path.split('.')) {
    const next = [];
    for (const v of current) {
      if (v === null || v === undefined || typeof v !== 'object') continue;
      if (part === '*') {
        if (Array.isArray(v)) next.push(...v);
        else next.push(...Object.values(v));
      } else if (Array.isArray(v) && /^\d+$/.test(part)) {
        next.push(v[Number(part)]);
      } else {
        next.push(v[part]);
      }
    }
    current = next;
  }
  return current.filter((v) => v !== null && v !== undefined && v !== '');
}

/** A value as text: scalars as they are, an object as its scalar values joined ("Speed limit 50 km/h"). */
function asText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    return Object.values(v)
      .filter((x) => x !== null && x !== undefined && typeof x !== 'object')
      .map(String)
      .join(' ');
  }
  return String(v);
}

/** The text at one path or several (list), each cleaned; values of one path joined with ", ". */
function textAt(props, paths, joiner = '\n') {
  return toArray(paths)
    .map((p) => cleanText(valuesAt(props, p).map(asText).map(cleanText).filter(Boolean).join(', ')))
    .filter(Boolean)
    .join(joiner);
}

const firstAt = (props, path) => (path ? valuesAt(props, path)[0] : undefined);

const matches = (props, rule) => {
  const found = valuesAt(props, rule.path).map(asText);
  return found.some((v) => rule.values.includes(v));
};

function validateRules(errors, name, rules, withCategory, checkCategory) {
  if (rules === undefined) return;
  if (!Array.isArray(rules)) {
    errors.push(`config.${name}: list expected`);
    return;
  }
  rules.forEach((r, i) => {
    const p = `config.${name}[${i}]`;
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      errors.push(`${p}: object expected`);
      return;
    }
    for (const k of Object.keys(r)) {
      if (!RULE_KEYS.includes(k) || (k === 'category' && !withCategory)) errors.push(`${p}.${k}: unknown setting`);
    }
    if (!isPath(r.path)) errors.push(`${p}.path: dot path expected`);
    if (!Array.isArray(r.values) || r.values.length === 0 || r.values.some((v) => typeof v !== 'string')) {
      errors.push(`${p}.values: list of texts expected`);
    }
    if (withCategory) checkCategory(`${p}.category`, r.category);
  });
}

function validateConfig(config, manifest) {
  const errors = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['config: object required'];
  for (const k of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(k)) errors.push(`config.${k}: unknown setting for geojson`);
  }
  const allowed = manifest && manifest.produces ? manifest.produces.categories : null;
  const checkCategory = (path, c) => {
    if (typeof c !== 'string' || !CATEGORY_RE.test(c)) errors.push(`${path}: category key expected`);
    else if (allowed && !allowed.includes(c)) errors.push(`${path}: "${c}" is not in produces.categories`);
  };
  if (!Array.isArray(config.feeds) || config.feeds.length === 0) {
    errors.push('config.feeds: at least one feed');
  } else {
    config.feeds.forEach((f, i) => {
      const p = `config.feeds[${i}]`;
      if (!f || typeof f !== 'object') {
        errors.push(`${p}: object expected`);
        return;
      }
      for (const k of Object.keys(f)) if (!FEED_KEYS.includes(k)) errors.push(`${p}.${k}: unknown setting`);
      if (typeof f.url !== 'string' || !isHttpUrl(f.url)) errors.push(`${p}.url: http(s) URL expected`);
      else {
        for (const bad of unknownPlaceholders(f.url)) {
          errors.push(`${p}.url: unknown placeholder ${bad} (date patterns only, e.g. {yyyyMMdd})`);
        }
      }
      if (f.category === undefined && config.category === undefined) errors.push(`${p}.category: required`);
      if (f.category !== undefined) checkCategory(`${p}.category`, f.category);
      if (f.link !== undefined && !isHttpUrl(f.link)) errors.push(`${p}.link: http(s) URL expected`);
    });
  }
  const props = config.properties;
  if (!props || typeof props !== 'object' || Array.isArray(props)) {
    errors.push('config.properties: object expected (at least id and title)');
  } else {
    for (const k of Object.keys(props)) {
      if (!PROPERTY_KEYS.includes(k)) errors.push(`config.properties.${k}: unknown property`);
      else if (k === 'text' || k === 'title' ? !isPathList(props[k]) : !isPath(props[k])) {
        errors.push(`config.properties.${k}: dot path expected${k === 'text' || k === 'title' ? ' (or a list)' : ''}`);
      }
    }
    if (props.id === undefined) errors.push('config.properties.id: required');
    if (props.title === undefined) errors.push('config.properties.title: required');
  }
  validateRules(errors, 'categories', config.categories, true, checkCategory);
  validateRules(errors, 'skip', config.skip, false, checkCategory);
  if (config.category !== undefined) checkCategory('config.category', config.category);
  if (config.startedOnly !== undefined && typeof config.startedOnly !== 'boolean') {
    errors.push('config.startedOnly: true or false');
  }
  if (config.maxPoints !== undefined) {
    const n = config.maxPoints;
    if (!Number.isInteger(n) || n < 1 || n > 100) errors.push('config.maxPoints: integer 1..100');
  }
  if (config.lang !== undefined && (typeof config.lang !== 'string' || !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(config.lang))) {
    errors.push('config.lang: BCP 47 language tag expected');
  }
  if (config.kind !== undefined) {
    if (!KINDS.includes(config.kind)) errors.push(`config.kind: one of ${KINDS.join(', ')}`);
    else if (manifest && manifest.produces && manifest.produces.kind !== config.kind) {
      errors.push(`config.kind: "${config.kind}" differs from produces.kind "${manifest.produces.kind}"`);
    }
  }
  if (config.link !== undefined && !isHttpUrl(config.link)) errors.push('config.link: http(s) URL expected');
  return errors;
}

const round7 = (n) => Math.round(n * 1e7) / 1e7;

/** A [lng, lat] pair that is on the globe and not 0,0; else null. */
function position(p) {
  if (!Array.isArray(p) || p.length < 2) return null;
  const lng = Number(p[0]);
  const lat = Number(p[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) return null;
  return [round7(lng), round7(lat)];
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

const isoSeconds = (d) => d.toISOString().replace('.000Z', 'Z');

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
