#!/usr/bin/env node
'use strict';

// npm run preview -- sources/<region>/<id> [--json] [--limit N]
// Runs a source LIVE against the real site: a real fetch limited to the manifest's hosts,
// 20 s and 5 MB per request, the CityVibe user agent. Prints a short summary.
// Use it sparingly (it reads the publisher's site).

const testing = require('../sdk/testing');
const { runSource } = require('../sdk/run');
const { createHttpFetch } = require('../sdk/http');
const { resolveSourceDir, itemErrors } = require('./lib');
const { printItems } = require('./print');

async function main() {
  const args = process.argv.slice(2);
  const dir = resolveSourceDir(args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a)));
  const limitAt = args.indexOf('--limit');
  const limit = limitAt >= 0 ? Number(args[limitAt + 1]) : 10;
  const manifest = testing.loadManifest(dir);
  if (manifest.plugin) throw new Error('code plugins run in the sandbox runner (phase 2)');

  const http = createHttpFetch({ hosts: manifest.hosts });
  const fetch = async (url, opts) => {
    const started = Date.now();
    const res = await http(url, opts);
    console.log(`GET ${url} → ${res.status}, ${res.text.length} chars, ${Date.now() - started} ms`);
    return res;
  };
  const items = await runSource(manifest, {
    fetch,
    now: new Date(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    log: (m) => console.log(`log: ${m}`),
  });

  if (args.includes('--json')) console.log(JSON.stringify(items, null, 2));
  else printItems(items, { limit });
  const invalid = items.filter((it) => itemErrors(it, manifest).length).length;
  console.log(`\n${manifest.id}: ${items.length} live items, ${invalid} invalid`);
  if (invalid) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
