'use strict';

// DATEX II (v2.x) SituationPublication → Item v1.
// Generic: nothing here is specific to one publisher; the source's `config` says how to read it.

const { XMLParser } = require('fast-xml-parser');
const { defineAdapter } = require('../sdk/define');
const { toArray, cleanText, truncate, stripBom } = require('../sdk/text');
const {
  parseDateTime,
  expandDateTemplate,
  unknownPlaceholders,
  hasDatePlaceholder,
} = require('../sdk/time');

const ROLES = ['title', 'text', 'authority', 'skip'];
const KINDS = ['incident', 'event', 'signal'];
const CONFIG_KEYS = ['feeds', 'fallbackDays', 'lang', 'commentRoles', 'kind', 'category', 'link', 'defaultTitle'];
const FEED_KEYS = ['url', 'category', 'link'];
const CATEGORY_RE = /^[a-z][a-z0-9_]*$/;
const SEVERITY = {
  highest: 'high',
  high: 'high',
  medium: 'medium',
  low: 'low',
  lowest: 'low',
};

const isHttpUrl = (v) => {
  try {
    const u = new URL(String(v).replace(/\{[^{}]*\}/g, 'x'));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

function validateConfig(config, manifest) {
  const errors = [];
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['config: object required'];
  for (const k of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(k)) errors.push(`config.${k}: unknown setting for datex2`);
  }
  const allowedCategories = manifest && manifest.produces ? manifest.produces.categories : null;
  const checkCategory = (path, c) => {
    if (typeof c !== 'string' || !CATEGORY_RE.test(c)) errors.push(`${path}: category key expected`);
    else if (allowedCategories && !allowedCategories.includes(c)) {
      errors.push(`${path}: "${c}" is not in produces.categories`);
    }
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
  if (config.category !== undefined) checkCategory('config.category', config.category);
  if (config.fallbackDays !== undefined) {
    const n = config.fallbackDays;
    if (!Number.isInteger(n) || n < 0 || n > 7) errors.push('config.fallbackDays: integer 0..7');
  }
  if (config.lang !== undefined && (typeof config.lang !== 'string' || !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(config.lang))) {
    errors.push('config.lang: BCP 47 language tag expected');
  }
  if (config.commentRoles !== undefined) {
    if (!Array.isArray(config.commentRoles) || config.commentRoles.some((r) => !ROLES.includes(r))) {
      errors.push(`config.commentRoles: list of ${ROLES.join(' | ')}`);
    }
  }
  if (config.kind !== undefined) {
    if (!KINDS.includes(config.kind)) errors.push(`config.kind: one of ${KINDS.join(', ')}`);
    else if (manifest && manifest.produces && manifest.produces.kind !== config.kind) {
      errors.push(`config.kind: "${config.kind}" differs from produces.kind "${manifest.produces.kind}"`);
    }
  }
  if (config.link !== undefined && !isHttpUrl(config.link)) errors.push('config.link: http(s) URL expected');
  if (config.defaultTitle !== undefined && (typeof config.defaultTitle !== 'string' || !config.defaultTitle.trim())) {
    errors.push('config.defaultTitle: text expected');
  }
  return errors;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) =>
    [
      'situation',
      'situationRecord',
      'pointByCoordinates',
      'value',
      'generalPublicComment',
      'nonGeneralPublicComment',
    ].includes(name),
});

/** Parses a DATEX II document; returns the situations (raw objects). */
function parseSituations(xml) {
  let doc;
  try {
    doc = parser.parse(stripBom(xml));
  } catch (e) {
    throw new Error(`datex2: not well-formed XML (${e.message})`);
  }
  const root = doc && doc.d2LogicalModel;
  if (!root) throw new Error('datex2: no d2LogicalModel root element');
  const pubs = toArray(root.payloadPublication);
  if (pubs.length === 0) throw new Error('datex2: no payloadPublication');
  const situations = [];
  for (const pub of pubs) {
    const type = pub['@type'] || '';
    if (!/SituationPublication$/.test(type)) {
      throw new Error(`datex2: payloadPublication is ${type || 'untyped'}, SituationPublication expected`);
    }
    situations.push(...toArray(pub.situation));
  }
  return situations;
}

const textOf = (v) => {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return v['#text'] === undefined ? '' : String(v['#text']);
  return String(v);
};

/** Comment values of a record: [{ lang, text }] in document order, empty ones dropped. */
function commentValues(record) {
  const out = [];
  for (const gpc of toArray(record.generalPublicComment)) {
    for (const comment of toArray(gpc.comment)) {
      for (const value of toArray(comment && comment.values && comment.values.value)) {
        const text = cleanText(textOf(value));
        if (!text) continue;
        out.push({ lang: typeof value === 'object' ? value['@lang'] : undefined, text });
      }
    }
  }
  return out;
}

/** 2026-12-31T21:59:59Z (milliseconds only when they are not zero). */
const isoSeconds = (d) => d.toISOString().replace('.000Z', 'Z');

const round7 = (n) => Math.round(n * 1e7) / 1e7;

/** Every coordinate pair under a location, in document order: [[lng, lat], …], de-duplicated. */
function collectPositions(node, out = [], seen = new Set()) {
  if (Array.isArray(node)) {
    for (const n of node) collectPositions(n, out, seen);
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  if (node.latitude !== undefined && node.longitude !== undefined) {
    const lat = Number.parseFloat(textOf(node.latitude));
    const lng = Number.parseFloat(textOf(node.longitude));
    const ok =
      Number.isFinite(lat) && Number.isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
      !(lat === 0 && lng === 0);
    if (ok) {
      const pos = [round7(lng), round7(lat)];
      const key = pos.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        out.push(pos);
      }
    }
    return out;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('@')) continue;
    collectPositions(v, out, seen);
  }
  return out;
}

function geometryOf(positions) {
  if (positions.length === 0) return undefined;
  if (positions.length === 1) return { type: 'Point', coordinates: positions[0] };
  return { type: 'MultiPoint', coordinates: positions.slice(0, 100) };
}

/** "Roadworks" → "Roadworks", "AbnormalTraffic" → "Abnormal traffic". */
function humanType(type) {
  if (!type) return '';
  const words = String(type).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One situation → one Item v1, or null when it is to be skipped.
 * `reason` is filled with why it was skipped.
 */
function situationToItem(situation, opts, reason = {}) {
  const { config, kind, category, link, now, timeZone } = opts;
  const id = situation['@id'];
  if (!id) {
    reason.why = 'no id';
    return null;
  }
  const records = toArray(situation.situationRecord);
  if (records.length === 0) {
    reason.why = 'no situationRecord';
    return null;
  }
  const header = situation.headerInformation || {};
  if (textOf(header.informationStatus) === 'test') {
    reason.why = 'test record';
    return null;
  }

  const starts = [];
  const ends = [];
  let openEnded = false;
  for (const r of records) {
    const v = r.validity || {};
    if (textOf(v.validityStatus) === 'suspended') continue;
    const spec = v.validityTimeSpecification || {};
    const s = parseDateTime(textOf(spec.overallStartTime), timeZone);
    const e = parseDateTime(textOf(spec.overallEndTime), timeZone);
    if (s) starts.push(s);
    if (e) ends.push(e);
    else openEnded = true;
  }
  if (starts.length === 0 && ends.length === 0 && !openEnded) {
    reason.why = 'all records suspended';
    return null;
  }
  const startAt = starts.length ? new Date(Math.min(...starts.map(Number))) : undefined;
  const endAt = !openEnded && ends.length ? new Date(Math.max(...ends.map(Number))) : undefined;
  if (endAt && endAt.getTime() < now.getTime()) {
    reason.why = 'ended';
    return null;
  }

  const positions = [];
  const seen = new Set();
  for (const r of records) collectPositions(r.groupOfLocations, positions, seen);
  const geometry = geometryOf(positions);
  if (!geometry) {
    reason.why = 'no coordinates';
    return null;
  }

  // Comment values → roles (title, text, authority) in the configured order.
  const roles = config.commentRoles || ['text'];
  const fields = {};
  for (const r of records) {
    let values = commentValues(r);
    if (config.lang) {
      const lang = config.lang.toLowerCase();
      const inLang = values.filter((v) => !v.lang || v.lang.toLowerCase().split('-')[0] === lang);
      if (inLang.length) values = inLang;
    }
    values.forEach((v, i) => {
      const role = roles[i];
      if (!role || role === 'skip' || fields[role]) return;
      fields[role] = v.text;
    });
    if (fields.title && fields.text && fields.authority) break;
  }

  let title = fields.title || fields.text || config.defaultTitle || humanType(records[0]['@type']);
  // Publishers leave stray punctuation around titles (": Движение …", "… Царево,").
  title = truncate(cleanText(title).replace(/^[\s:;,.\-–—]+/, '').replace(/[\s,;:]+$/, ''), 120);
  let text = fields.text ? truncate(fields.text, 2000) : undefined;
  if (text && text === title) text = undefined;
  if (!title) {
    reason.why = 'no title';
    return null;
  }

  const recordVersions = records.map((r) => r['@version']).filter((v) => v !== undefined);
  const versionParts = [situation['@version'], ...recordVersions].filter((v) => v !== undefined && v !== '');
  const severity = SEVERITY[textOf(situation.overallSeverity)] || SEVERITY[textOf(records[0].severity)];

  const item = { id: String(id) };
  if (versionParts.length) item.version = versionParts.join('.');
  item.kind = kind;
  item.category = category;
  item.title = title;
  if (text) item.text = text;
  if (config.lang) item.lang = config.lang;
  item.geometry = geometry;
  if (startAt) item.startAt = isoSeconds(startAt);
  if (endAt) item.endAt = isoSeconds(endAt);
  if (link) item.url = link;
  if (severity) item.severity = severity;
  if (fields.authority) item.authority = truncate(fields.authority, 200);
  return item;
}

/** Fetches one feed, trying earlier dates on 404 when the URL is dated. Returns { url, text }. */
async function fetchFeed(feed, config, ctx) {
  const dated = hasDatePlaceholder(feed.url);
  const tries = dated ? (config.fallbackDays || 0) + 1 : 1;
  const missing = [];
  for (let day = 0; day < tries; day++) {
    const url = dated ? expandDateTemplate(feed.url, ctx.now, ctx.timeZone, -day) : feed.url;
    let res;
    try {
      res = await ctx.fetch(url);
    } catch (e) {
      throw new Error(`datex2: ${url}: ${e.message}`);
    }
    if (res.status === 404 || res.status === 410) {
      missing.push(url);
      if (day + 1 < tries) ctx.log(`datex2: ${url} is ${res.status}, trying the day before`);
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`datex2: ${url}: HTTP ${res.status}`);
    return { url, text: res.text || '' };
  }
  throw new Error(`datex2: feed not found (${missing.join(', ')})`);
}

async function run({ manifest, config, ctx }) {
  const kind = config.kind || manifest.produces.kind;
  const items = [];
  const ids = new Set();
  // All feeds or nothing: a partial run would make the core resolve the missing feed's records.
  const docs = [];
  for (const feed of config.feeds) docs.push({ feed, ...(await fetchFeed(feed, config, ctx)) });

  for (const { feed, url, text } of docs) {
    const situations = parseSituations(text);
    const skipped = {};
    let added = 0;
    for (const s of situations) {
      const reason = {};
      const item = situationToItem(
        s,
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
    ctx.log(`datex2: ${url}: ${situations.length} situations, ${added} items${why ? ` (skipped: ${why})` : ''}`);
  }
  return items;
}

module.exports = defineAdapter({
  name: 'datex2',
  description: 'DATEX II 2.x SituationPublication (XML): road works, closures, traffic events.',
  validateConfig,
  urls: (config) => toArray(config && config.feeds).map((f) => f && f.url).filter(Boolean),
  run,
  // exported for tests
  _internal: { parseSituations, situationToItem, collectPositions, commentValues },
});
