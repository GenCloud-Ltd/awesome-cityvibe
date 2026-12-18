'use strict';

// Shared by the adapters that read fields by dot paths (geojson, json): paths, text, rules and
// the validation of the settings they have in common.

const { toArray, cleanText } = require('../../sdk/text');
const { unknownPlaceholders } = require('../../sdk/time');

const KINDS = ['incident', 'event', 'signal'];
const RULE_KEYS = ['path', 'values', 'category', 'split'];
const CATEGORY_RE = /^[a-z][a-z0-9_]*$/;
const PART_RE = /^[^.\s|]+(\.[^.\s|]+)*$/;
const LANG_RE = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/;

const isHttpUrl = (v) => {
  try {
    const u = new URL(String(v).replace(/\{[^{}]*\}/g, 'x'));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

/** A dot path, or alternatives `a.b|c.d` (the first that has a value wins). */
const isPath = (p) => typeof p === 'string' && p.split('|').every((alt) => PART_RE.test(alt));
const isPathList = (p) => isPath(p) || (Array.isArray(p) && p.length > 0 && p.every(isPath));

/** Values at one dot path: `a.b`, `a.0.b` (array index), `a.*.b` (every element). */
function valuesAtOne(obj, path) {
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

/**
 * Values at a dot path inside [obj]; with alternatives (`name.fi|name.en`) those of the first
 * alternative that has any. Always a flat array; missing parts give [].
 */
function valuesAt(obj, path) {
  for (const alt of String(path).split('|')) {
    const found = valuesAtOne(obj, alt);
    if (found.length) return found;
  }
  return [];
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

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Markup out of a text: tags become spaces (block ends become line breaks), common entities decoded. */
function stripHtml(value) {
  return String(value)
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

/**
 * The text at one path or several (list), each cleaned; values of one path joined with ", ",
 * paths joined with [joiner]. [html]: markup is taken out first.
 */
function textAt(obj, paths, joiner = '\n', html = false) {
  return toArray(paths)
    .map((p) =>
      cleanText(
        valuesAt(obj, p)
          .map(asText)
          .map((t) => cleanText(html ? stripHtml(t) : t))
          .filter(Boolean)
          .join(', '),
      ),
    )
    .filter(Boolean)
    .join(joiner);
}

const firstAt = (obj, path) => (path ? valuesAt(obj, path)[0] : undefined);

/**
 * A rule matches when any value at its path, as text, is one of its values. With `split` a text
 * holding several labels ("体感・体験,学び・講座") is cut there first.
 */
const matches = (obj, rule) =>
  valuesAt(obj, rule.path)
    .map(asText)
    .flatMap((v) => (rule.split ? v.split(rule.split).map((x) => x.trim()) : [v]))
    .some((v) => rule.values.includes(v));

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
    if (r.split !== undefined && (typeof r.split !== 'string' || r.split === '')) errors.push(`${p}.split: text expected`);
    if (withCategory) checkCategory(`${p}.category`, r.category);
  });
}

/**
 * Checks the settings the path adapters share: feeds (with [feedKeys] allowed), properties (of
 * [propertyKeys]; [listKeys] may be lists), categories / skip rules, kind, lang, link, category.
 * Pushes error strings into [errors]; returns the category checker for adapter-specific settings.
 */
function validateCommon(errors, config, manifest, { feedKeys, propertyKeys, listKeys, required }) {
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
      for (const k of Object.keys(f)) if (!feedKeys.includes(k)) errors.push(`${p}.${k}: unknown setting`);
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
    errors.push(`config.properties: object expected (at least ${required.join(' and ')})`);
  } else {
    for (const k of Object.keys(props)) {
      if (!propertyKeys.includes(k)) errors.push(`config.properties.${k}: unknown property`);
      else if (listKeys.includes(k) ? !isPathList(props[k]) : !isPath(props[k])) {
        errors.push(`config.properties.${k}: dot path expected${listKeys.includes(k) ? ' (or a list)' : ''}`);
      }
    }
    for (const k of required) if (props[k] === undefined) errors.push(`config.properties.${k}: required`);
  }
  validateRules(errors, 'categories', config.categories, true, checkCategory);
  validateRules(errors, 'skip', config.skip, false, checkCategory);
  if (config.category !== undefined) checkCategory('config.category', config.category);
  if (config.lang !== undefined && (typeof config.lang !== 'string' || !LANG_RE.test(config.lang))) {
    errors.push('config.lang: BCP 47 language tag expected');
  }
  if (config.kind !== undefined) {
    if (!KINDS.includes(config.kind)) errors.push(`config.kind: one of ${KINDS.join(', ')}`);
    else if (manifest && manifest.produces && manifest.produces.kind !== config.kind) {
      errors.push(`config.kind: "${config.kind}" differs from produces.kind "${manifest.produces.kind}"`);
    }
  }
  if (config.link !== undefined && !isHttpUrl(config.link)) errors.push('config.link: http(s) URL expected');
  return checkCategory;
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

const isoSeconds = (d) => d.toISOString().replace('.000Z', 'Z');

module.exports = {
  KINDS,
  isHttpUrl,
  isPath,
  isPathList,
  valuesAt,
  asText,
  stripHtml,
  textAt,
  firstAt,
  matches,
  validateRules,
  validateCommon,
  position,
  isoSeconds,
};
