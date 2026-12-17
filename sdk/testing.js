'use strict';

// Test harness: run a source on recorded responses (fixtures) with a fake ctx.fetch.
//
// sources/<region>/<id>/fixtures/fixtures.yaml:
//   now: "2026-12-17T14:00:00+02:00"      # the fixed "now" of the run
//   timeZone: Europe/Sofia                # optional, when the manifest has none
//   responses:                            # URL → file in fixtures/ (or { file?, status?, headers? })
//     https://example.org/feed.xml: feed.xml
// Every URL not listed answers 404.

const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { decodeText } = require('./text');
const { runSource } = require('./run');

const MANIFEST_FILE = 'source.yaml';
const FIXTURES_DIR = 'fixtures';
const FIXTURES_FILE = 'fixtures.yaml';
const EXPECTED_FILE = 'expected.json';

/** Reads and parses source.yaml in `dir`. Adds nothing (no `path`). */
function loadManifest(dir) {
  const file = path.join(dir, MANIFEST_FILE);
  return YAML.parse(fs.readFileSync(file, 'utf8'), { prettyErrors: true });
}

/** All source folders under `root/sources` (folders that hold a source.yaml), sorted. */
function listSources(root) {
  const base = path.join(root, 'sources');
  const out = [];
  if (!fs.existsSync(base)) return out;
  for (const region of fs.readdirSync(base, { withFileTypes: true })) {
    if (!region.isDirectory()) continue;
    for (const src of fs.readdirSync(path.join(base, region.name), { withFileTypes: true })) {
      const dir = path.join(base, region.name, src.name);
      if (src.isDirectory() && fs.existsSync(path.join(dir, MANIFEST_FILE))) out.push(dir);
    }
  }
  return out.sort();
}

/** Repository-relative path with forward slashes, e.g. sources/bg/api-bg-roadworks. */
function relPath(root, dir) {
  return path.relative(root, dir).split(path.sep).join('/');
}

function hasFixtures(dir) {
  return fs.existsSync(path.join(dir, FIXTURES_DIR, FIXTURES_FILE));
}

/** Reads fixtures/fixtures.yaml → { now: Date, timeZone?, responses: { url: { file?, status, headers } } }. */
function loadFixtures(dir) {
  const fdir = path.join(dir, FIXTURES_DIR);
  const spec = YAML.parse(fs.readFileSync(path.join(fdir, FIXTURES_FILE), 'utf8')) || {};
  if (!spec.now) throw new Error(`${fdir}/${FIXTURES_FILE}: "now" is required (a fixed date-time)`);
  const now = new Date(spec.now);
  if (Number.isNaN(now.getTime())) throw new Error(`${fdir}/${FIXTURES_FILE}: "now" is not a date-time`);
  const responses = {};
  for (const [url, v] of Object.entries(spec.responses || {})) {
    const r = typeof v === 'string' ? { file: v } : { ...v };
    if (r.file) r.file = path.join(fdir, r.file);
    r.status = r.status || 200;
    responses[url] = r;
  }
  return { now, timeZone: spec.timeZone, responses };
}

/**
 * A fake ctx.fetch. `responses`: URL → { file?, text?, status?, headers? }.
 * Unlisted URLs answer 404. Every requested URL is pushed to `fetch.calls`.
 */
function fakeFetch(responses) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const r = responses[url];
    if (!r) return { status: 404, headers: {}, text: 'Not Found' };
    let text = r.text || '';
    if (r.file) text = decodeText(fs.readFileSync(r.file));
    return { status: r.status || 200, headers: r.headers || {}, text };
  };
  fetch.calls = calls;
  return fetch;
}

/** Runs the source in `dir` on its fixtures. Returns { items, logs, calls }. */
async function runOnFixtures(dir, { configOverrides, log } = {}) {
  const manifest = loadManifest(dir);
  const fx = loadFixtures(dir);
  const fetch = fakeFetch(fx.responses);
  const logs = [];
  const items = await runSource(
    manifest,
    {
      fetch,
      now: fx.now,
      timeZone: fx.timeZone || 'UTC',
      log: (m) => {
        logs.push(m);
        if (log) log(m);
      },
    },
    configOverrides,
  );
  return { items, logs, calls: fetch.calls };
}

function expectedPath(dir) {
  return path.join(dir, EXPECTED_FILE);
}

function readExpected(dir) {
  const file = expectedPath(dir);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}

function writeExpected(dir, items) {
  fs.writeFileSync(expectedPath(dir), `${JSON.stringify(items, null, 2)}\n`);
}

module.exports = {
  MANIFEST_FILE,
  loadManifest,
  listSources,
  relPath,
  hasFixtures,
  loadFixtures,
  fakeFetch,
  runOnFixtures,
  readExpected,
  writeExpected,
  expectedPath,
};
