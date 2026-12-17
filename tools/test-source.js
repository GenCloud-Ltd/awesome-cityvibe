#!/usr/bin/env node
'use strict';

// npm run test-source -- sources/<region>/<id> [--update] [--json]
// Runs a source on its fixtures and prints the items. --update rewrites expected.json
// (read it before committing: titles, coordinates, times).

const { isDeepStrictEqual } = require('node:util');
const testing = require('../sdk/testing');
const { resolveSourceDir, itemErrors } = require('./lib');
const { printItems } = require('./print');

async function main() {
  const args = process.argv.slice(2);
  const dir = resolveSourceDir(args.find((a) => !a.startsWith('--')));
  const manifest = testing.loadManifest(dir);
  const { items, logs } = await testing.runOnFixtures(dir);
  for (const l of logs) console.log(`log: ${l}`);

  if (args.includes('--json')) console.log(JSON.stringify(items, null, 2));
  else printItems(items);

  let invalid = 0;
  items.forEach((it) => {
    const errs = itemErrors(it, manifest);
    if (errs.length) {
      invalid++;
      console.log(`✗ ${it.id}: ${errs.join('; ')}`);
    }
  });
  console.log(`\n${items.length} items, ${invalid} invalid`);

  if (args.includes('--update')) {
    testing.writeExpected(dir, items);
    console.log(`wrote ${testing.expectedPath(dir)}`);
  } else {
    const expected = testing.readExpected(dir);
    if (expected === undefined) console.log('no expected.json yet – run again with --update');
    else if (isDeepStrictEqual(JSON.parse(JSON.stringify(items)), expected)) console.log('matches expected.json');
    else {
      console.log('DIFFERS from expected.json – check, then run again with --update');
      process.exitCode = 1;
    }
  }
  if (invalid) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
