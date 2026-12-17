'use strict';

// SDK for adapters, code plugins and their tests.

const define = require('./define');
const validate = require('./validate');
const text = require('./text');
const time = require('./time');
const http = require('./http');

const LIMITS = Object.freeze({
  titleMax: 120,
  textMax: 2000,
  addressMax: 300,
  authorityMax: 200,
  multiPointMax: 100,
  scheduleMinMinutes: 5,
  fetchTimeoutMs: http.DEFAULT_TIMEOUT_MS,
  fetchMaxBytes: http.DEFAULT_MAX_BYTES,
});

module.exports = {
  defineAdapter: define.defineAdapter,
  defineSource: define.defineSource,
  validateItem: validate.validateItem,
  validateManifest: validate.validateManifest,
  // text
  toArray: text.toArray,
  cleanText: text.cleanText,
  truncate: text.truncate,
  charLength: text.charLength,
  decodeText: text.decodeText,
  stripBom: text.stripBom,
  // time
  parseDateTime: time.parseDateTime,
  toIso: time.toIso,
  formatInZone: time.formatInZone,
  expandDateTemplate: time.expandDateTemplate,
  // ctx.fetch
  USER_AGENT: http.USER_AGENT,
  hostOf: http.hostOf,
  hostAllowed: http.hostAllowed,
  guardFetch: http.guardFetch,
  createHttpFetch: http.createHttpFetch,
  HostNotAllowedError: http.HostNotAllowedError,
  LIMITS,
  /** Test harness (reads files; for repository tests and tools). */
  get testing() {
    return require('./testing');
  },
};
