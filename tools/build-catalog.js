#!/usr/bin/env node
'use strict';

// npm run catalog – writes catalog.json from every sources/<region>/<id>/source.yaml.
// Commit the result: the CityVibe API reads the catalog from the release.

const fs = require('node:fs');
const path = require('node:path');
const { validateManifest } = require('../sdk/validate');
const { ROOT, buildCatalog } = require('./lib');

const catalog = buildCatalog();
const bad = catalog.sources.filter((m) => !validateManifest(m).ok);
if (bad.length) {
  console.error(`invalid manifests: ${bad.map((m) => m.path).join(', ')} – run npm run validate`);
  process.exit(1);
}
fs.writeFileSync(path.join(ROOT, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`catalog.json: ${catalog.sources.length} source(s), version ${catalog.version}`);
