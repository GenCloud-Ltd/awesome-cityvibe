'use strict';

// ctx.fetch helpers. Adapters and plugins never call global fetch: they get ctx.fetch from the
// caller. createHttpFetch() is a reference ctx.fetch for callers (the CityVibe API, tools/preview.js).

const { decodeText } = require('./text');

const USER_AGENT = 'CityVibe-sources/1 (+https://cityvibe.now/sources)';
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

/** Lower-case host of a URL, or null when it is not an http(s) URL. */
function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** True when the URL is http(s) and its host is exactly one of `hosts`. */
function hostAllowed(url, hosts) {
  const h = hostOf(url);
  return h !== null && hosts.some((x) => x.toLowerCase() === h);
}

class HostNotAllowedError extends Error {
  constructor(url, hosts) {
    super(`host not allowed: ${url} (manifest hosts: ${hosts.join(', ')})`);
    this.name = 'HostNotAllowedError';
  }
}

/** Wraps a ctx.fetch so that it refuses every URL outside `hosts`. */
function guardFetch(fetch, hosts) {
  return (url, opts) => {
    if (!hostAllowed(url, hosts)) return Promise.reject(new HostNotAllowedError(url, hosts));
    return fetch(url, opts);
  };
}

async function readCapped(res, maxBytes) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`response too large: ${declared} bytes (limit ${maxBytes})`);
  }
  if (!res.body) return new Uint8Array(0);
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.byteLength;
    if (total > maxBytes) throw new Error(`response too large: over ${maxBytes} bytes`);
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/**
 * A real ctx.fetch: only `hosts` (checked on every redirect too), a time limit, a size limit,
 * the CityVibe user agent, body decoded with decodeText (UTF-8 unless a BOM says otherwise).
 * Options: { hosts, userAgent?, timeoutMs?, maxBytes?, maxRedirects?, fetchImpl? }.
 */
function createHttpFetch(options) {
  const {
    hosts,
    userAgent = USER_AGENT,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    maxRedirects = 5,
    fetchImpl = globalThis.fetch,
  } = options || {};
  if (!Array.isArray(hosts) || hosts.length === 0) throw new Error('createHttpFetch: hosts required');

  return async function httpFetch(url, opts = {}) {
    const signal = AbortSignal.timeout(timeoutMs);
    let current = url;
    for (let hop = 0; ; hop++) {
      if (!hostAllowed(current, hosts)) throw new HostNotAllowedError(current, hosts);
      const res = await fetchImpl(current, {
        method: opts.method || 'GET',
        headers: { 'user-agent': userAgent, accept: '*/*', ...(opts.headers || {}) },
        body: opts.body,
        redirect: 'manual',
        signal,
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        if (hop >= maxRedirects) throw new Error(`too many redirects: ${url}`);
        current = new URL(res.headers.get('location'), current).toString();
        continue;
      }
      const bytes = await readCapped(res, maxBytes);
      const headers = {};
      res.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      return { status: res.status, headers, text: decodeText(bytes), url: current };
    }
  };
}

module.exports = {
  USER_AGENT,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_BYTES,
  hostOf,
  hostAllowed,
  guardFetch,
  createHttpFetch,
  HostNotAllowedError,
};
