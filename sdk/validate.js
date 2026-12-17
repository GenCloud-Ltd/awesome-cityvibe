'use strict';

// Plain-JS validators that mirror schema/item.v1.json and schema/manifest.v1.json.
// Keep both in step: test/schema-parity.test.js checks that the field lists match.

const { charLength } = require('./text');

const KINDS = ['incident', 'event', 'signal'];
const SEVERITIES = ['low', 'medium', 'high'];
const STATUSES = ['active', 'unmaintained', 'deprecated'];

const ITEM_FIELDS = [
  'id', 'version', 'kind', 'category', 'title', 'text', 'lang', 'geometry', 'address',
  'startAt', 'endAt', 'url', 'severity', 'authority',
];
const MANIFEST_FIELDS = [
  'id', 'version', 'name', 'description', 'region', 'maintainer', 'official', 'status', 'timeZone',
  'homepage', 'licence', 'hosts', 'schedule', 'produces', 'adapter', 'plugin', 'config', 'path',
];

const CATEGORY_RE = /^[a-z][a-z0-9_]*$/;
const LANG_RE = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/;
const LOCALE_KEY_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
const REGION_RE = /^[a-z]{2}(-[a-z0-9]+)*$/;
const GITHUB_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ADAPTER_RE = /^[a-z][a-z0-9-]*$/;
const PLUGIN_RE = /^[A-Za-z0-9_-]+\.js$/;
const TZ_RE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/;
// RFC 3339 date-time (the JSON Schema `date-time` format).
const DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isString = (v) => typeof v === 'string';

function str(errors, path, v, { min = 0, max = Infinity, pattern, required = false } = {}) {
  if (v === undefined) {
    if (required) errors.push(`${path}: required`);
    return;
  }
  if (!isString(v)) {
    errors.push(`${path}: must be a string`);
    return;
  }
  const n = charLength(v);
  if (n < min) errors.push(min === 1 ? `${path}: must not be empty` : `${path}: at least ${min} characters`);
  if (n > max) errors.push(`${path}: at most ${max} characters (has ${n})`);
  if (pattern && !pattern.test(v)) errors.push(`${path}: does not match ${pattern}`);
}

function extraKeys(errors, path, obj, allowed) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) errors.push(`${path}${path ? '.' : ''}${k}: unknown field`);
  }
}

function isUrl(v, schemes) {
  try {
    const u = new URL(v);
    return schemes.includes(u.protocol);
  } catch {
    return false;
  }
}

function position(errors, path, p) {
  if (!Array.isArray(p) || p.length !== 2) {
    errors.push(`${path}: must be [longitude, latitude]`);
    return;
  }
  const [lng, lat] = p;
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.push(`${path}[0]: longitude must be a number in -180..180`);
  }
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.push(`${path}[1]: latitude must be a number in -90..90`);
  }
}

function geometry(errors, g) {
  if (!isObject(g)) {
    errors.push('geometry: must be an object');
    return;
  }
  extraKeys(errors, 'geometry', g, ['type', 'coordinates']);
  if (g.type === 'Point') {
    position(errors, 'geometry.coordinates', g.coordinates);
  } else if (g.type === 'MultiPoint') {
    if (!Array.isArray(g.coordinates) || g.coordinates.length < 1 || g.coordinates.length > 100) {
      errors.push('geometry.coordinates: MultiPoint needs 1..100 positions');
    } else {
      g.coordinates.forEach((p, i) => position(errors, `geometry.coordinates[${i}]`, p));
    }
  } else {
    errors.push('geometry.type: must be Point or MultiPoint');
  }
}

/** Checks one Item v1. Mirrors schema/item.v1.json. */
function validateItem(item) {
  const errors = [];
  if (!isObject(item)) return { ok: false, errors: ['item: must be an object'] };
  extraKeys(errors, '', item, ITEM_FIELDS);
  str(errors, 'id', item.id, { min: 1, max: 200, required: true });
  str(errors, 'version', item.version, { min: 1, max: 100 });
  if (!KINDS.includes(item.kind)) errors.push(`kind: must be one of ${KINDS.join(', ')}`);
  str(errors, 'category', item.category, { max: 50, pattern: CATEGORY_RE, required: true });
  str(errors, 'title', item.title, { min: 1, max: 120, required: true });
  str(errors, 'text', item.text, { max: 2000 });
  str(errors, 'lang', item.lang, { pattern: LANG_RE });
  if (item.geometry !== undefined) geometry(errors, item.geometry);
  str(errors, 'address', item.address, { min: 1, max: 300 });
  if (item.geometry === undefined && item.address === undefined) {
    errors.push('geometry or address: one of them is required');
  }
  for (const k of ['startAt', 'endAt']) {
    if (item[k] !== undefined && !(isString(item[k]) && DATE_TIME_RE.test(item[k]) && !Number.isNaN(Date.parse(item[k])))) {
      errors.push(`${k}: must be an ISO 8601 date-time with an offset`);
    }
  }
  if (item.url !== undefined) {
    str(errors, 'url', item.url, { max: 2000 });
    if (isString(item.url) && !isUrl(item.url, ['http:', 'https:'])) errors.push('url: must be an http(s) URL');
  }
  if (item.severity !== undefined && !SEVERITIES.includes(item.severity)) {
    errors.push(`severity: must be one of ${SEVERITIES.join(', ')}`);
  }
  str(errors, 'authority', item.authority, { min: 1, max: 200 });
  return errors.length ? { ok: false, errors } : { ok: true };
}

function localized(errors, path, v, max) {
  if (v === undefined) {
    errors.push(`${path}: required`);
    return;
  }
  if (!isObject(v)) {
    errors.push(`${path}: must be an object of language → text`);
    return;
  }
  if (v.en === undefined) errors.push(`${path}.en: required`);
  for (const [k, text] of Object.entries(v)) {
    if (!LOCALE_KEY_RE.test(k)) errors.push(`${path}.${k}: not a language code`);
    str(errors, `${path}.${k}`, text, { min: 1, max });
  }
}

/** Checks one manifest v1 (source.yaml as JSON). Mirrors schema/manifest.v1.json. */
function validateManifest(m) {
  const errors = [];
  if (!isObject(m)) return { ok: false, errors: ['manifest: must be an object'] };
  extraKeys(errors, '', m, MANIFEST_FIELDS);
  str(errors, 'id', m.id, { min: 3, max: 64, pattern: ID_RE, required: true });
  str(errors, 'version', m.version, { pattern: SEMVER_RE, required: true });
  localized(errors, 'name', m.name, 120);
  localized(errors, 'description', m.description, 500);
  str(errors, 'region', m.region, { pattern: REGION_RE, required: true });
  str(errors, 'maintainer', m.maintainer, { pattern: GITHUB_RE, required: true });
  if (typeof m.official !== 'boolean') errors.push('official: must be true or false');
  if (m.status !== undefined && !STATUSES.includes(m.status)) {
    errors.push(`status: must be one of ${STATUSES.join(', ')}`);
  }
  str(errors, 'timeZone', m.timeZone, { pattern: TZ_RE });
  if (m.homepage !== undefined && !(isString(m.homepage) && isUrl(m.homepage, ['https:']))) {
    errors.push('homepage: must be an https URL');
  }

  if (!isObject(m.licence)) {
    errors.push('licence: required (name, url, attribution, publicApi)');
  } else {
    extraKeys(errors, 'licence', m.licence, ['name', 'url', 'attribution', 'publicApi']);
    str(errors, 'licence.name', m.licence.name, { min: 1, max: 200, required: true });
    if (!(isString(m.licence.url) && isUrl(m.licence.url, ['http:', 'https:']))) {
      errors.push('licence.url: must be an http(s) URL');
    }
    str(errors, 'licence.attribution', m.licence.attribution, { min: 1, max: 200, required: true });
    if (typeof m.licence.publicApi !== 'boolean') errors.push('licence.publicApi: must be true or false');
  }

  if (!Array.isArray(m.hosts) || m.hosts.length < 1 || m.hosts.length > 10) {
    errors.push('hosts: 1..10 host names');
  } else {
    m.hosts.forEach((h, i) => {
      if (!isString(h) || !HOST_RE.test(h)) errors.push(`hosts[${i}]: must be a lower-case host name without scheme or port`);
    });
    if (new Set(m.hosts).size !== m.hosts.length) errors.push('hosts: duplicates');
  }

  if (!isObject(m.schedule)) {
    errors.push('schedule: required ({ everyMinutes })');
  } else {
    extraKeys(errors, 'schedule', m.schedule, ['everyMinutes']);
    const n = m.schedule.everyMinutes;
    if (!Number.isInteger(n) || n < 5 || n > 10080) errors.push('schedule.everyMinutes: integer 5..10080');
  }

  if (!isObject(m.produces)) {
    errors.push('produces: required ({ kind, categories })');
  } else {
    extraKeys(errors, 'produces', m.produces, ['kind', 'categories']);
    if (!KINDS.includes(m.produces.kind)) errors.push(`produces.kind: must be one of ${KINDS.join(', ')}`);
    const c = m.produces.categories;
    if (!Array.isArray(c) || c.length < 1) {
      errors.push('produces.categories: at least one category');
    } else {
      c.forEach((k, i) => {
        if (!isString(k) || !CATEGORY_RE.test(k)) errors.push(`produces.categories[${i}]: not a category key`);
      });
      if (new Set(c).size !== c.length) errors.push('produces.categories: duplicates');
    }
  }

  const hasAdapter = m.adapter !== undefined;
  const hasPlugin = m.plugin !== undefined;
  if (hasAdapter === hasPlugin) errors.push('adapter or plugin: exactly one of them');
  str(errors, 'adapter', m.adapter, { pattern: ADAPTER_RE });
  str(errors, 'plugin', m.plugin, { pattern: PLUGIN_RE });
  if (m.config !== undefined && !isObject(m.config)) errors.push('config: must be an object');
  str(errors, 'path', m.path);
  return errors.length ? { ok: false, errors } : { ok: true };
}

module.exports = {
  validateItem,
  validateManifest,
  ITEM_FIELDS,
  MANIFEST_FIELDS,
  KINDS,
  SEVERITIES,
};
