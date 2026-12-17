#!/usr/bin/env node
'use strict';

// npm run validate – every source: manifest, config, hosts, licence, fixtures → expected.json;
// catalog.json up to date. Exit code 1 on any error.

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const testing = require('../sdk/testing');
const { ROOT, buildCatalog, checkSource, packageVersion } = require('./lib');

async function main() {
  let failed = 0;
  const ids = new Map();
  const dirs = testing.listSources(ROOT);
  if (dirs.length === 0) console.log('no sources found');

  for (const dir of dirs) {
    const r = await checkSource(dir);
    if (ids.has(r.id)) r.errors.push(`id "${r.id}" is also used by ${ids.get(r.id)}`);
    ids.set(r.id, r.path);
    const count = r.items ? `, ${r.items.length} items from fixtures` : '';
    if (r.errors.length) {
      failed++;
      console.log(`✗ ${r.path}${count}`);
      for (const e of r.errors) console.log(`    error: ${e}`);
    } else {
      console.log(`✓ ${r.path}${count}`);
    }
    for (const w of r.warnings) console.log(`    warning: ${w}`);
  }

  // catalog.json must match the sources (generatedAt aside) and the package version.
  const file = path.join(ROOT, 'catalog.json');
  const fresh = buildCatalog({ generatedAt: '' });
  let current;
  try {
    current = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    current = null;
  }
  if (!current || !isDeepStrictEqual({ ...current, generatedAt: '' }, fresh)) {
    failed++;
    console.log('✗ catalog.json is out of date – run: npm run catalog');
  } else if (current.version !== packageVersion()) {
    failed++;
    console.log('✗ catalog.json version differs from package.json');
  } else {
    console.log(`✓ catalog.json (${current.sources.length} sources)`);
  }

  if (failed) {
    console.log(`\n${failed} problem(s)`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
