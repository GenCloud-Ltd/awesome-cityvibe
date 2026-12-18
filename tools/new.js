#!/usr/bin/env node
'use strict';

// npm run new -- <region>/<id>     e.g. npm run new -- bg/sofia-water-outages
// Creates sources/<region>/<id>/ with a source.yaml to fill in, fixtures/ and a README.md.
// `npm run validate` fails until every TODO is replaced.

const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./lib');

const arg = process.argv[2] || '';
const m = /^([a-z]{2})\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(arg);
if (!m) {
  console.error('usage: npm run new -- <region>/<id>   (region: ISO 3166-1 alpha-2, id: kebab-case)');
  process.exit(1);
}
const [, region, id] = m;
const dir = path.join(ROOT, 'sources', region, id);
if (fs.existsSync(dir)) {
  console.error(`${path.relative(ROOT, dir)} already exists`);
  process.exit(1);
}
fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });

fs.writeFileSync(
  path.join(dir, 'source.yaml'),
  `# See STANDARD.md for every field. Replace each TODO.
id: ${id}
version: 0.1.0
name:
  en: TODO name in English
description:
  en: TODO one or two sentences – what the records are and who publishes them.
region: ${region}
maintainer: TODO-your-github-handle
official: false               # true only when the publisher is the authority itself
# timeZone: Europe/Sofia      # IANA zone of the publisher (dated URLs, local times)
licence:
  name: TODO                  # SPDX id (CC-BY-4.0, ODbL-1.0, …) or a short name
  url: https://TODO
  attribution: TODO           # shown next to every record
  publicApi: false            # true only if the licence lets CityVibe pass records on
hosts: [TODO.example]         # every host the source reads, nothing else
schedule: { everyMinutes: 15 } # minimum 5; not more often than the publisher updates
produces: { kind: incident, categories: [TODO] }
adapter: TODO                 # a built-in adapter (adapters/), e.g. datex2, geojson or json
config: {}
`,
);

fs.writeFileSync(
  path.join(dir, 'fixtures', 'fixtures.yaml'),
  `# Real responses recorded from the publisher. Every URL not listed answers 404.
now: "TODO 2026-01-01T12:00:00+00:00"
responses:
  # https://TODO.example/feed.xml: feed.xml
`,
);

fs.writeFileSync(
  path.join(dir, 'README.md'),
  `# ${id}

TODO: what the source is, who publishes it, the feeds it reads.

## Licence

TODO: the licence, where it is stated, the attribution text, why \`publicApi\` is true or false.

## Known quirks

TODO: anything unusual about the data and how the config handles it.
`,
);

console.log(`created ${path.relative(ROOT, dir)}/ – fill in source.yaml, record fixtures, then:
  npm run test-source -- sources/${region}/${id} --update
  npm run validate`);
