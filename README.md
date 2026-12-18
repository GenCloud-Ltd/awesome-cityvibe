# awesome-cityvibe

Open data sources for [CityVibe](https://cityvibe.now) – the city map of incidents, events and
signals. This repository holds:

- **the standard** for a data source: manifest v1, Item v1, the adapter API ([STANDARD.md](STANDARD.md),
  JSON Schemas in [`schema/`](schema));
- **adapters** that turn common open-data formats into CityVibe items without code
  (today: DATEX II, GeoJSON; next: RSS, iCal, JSON-LD events, CAP);
- **sources** – one folder per publisher feed, `sources/<region>/<id>/source.yaml`;
- **the SDK and tools** to build, test and preview a source.

Everything here is Apache-2.0. The CityVibe server itself is not part of this repository.

## Sources

| Source | Region | Produces | Official | Status |
| :--- | :--- | :--- | :---: | :--- |
| [Road works and closures (АПИ)](sources/bg/api-bg-roadworks) – `api-bg-roadworks` | bg | incident / road_block | yes | active |
| [Road works and traffic announcements (Fintraffic)](sources/fi/fintraffic-fi-roads) – `fintraffic-fi-roads` | fi | incident / road_block, accident, other | yes | active |
| [Events in Helsinki and Vantaa (Linked Events)](sources/fi/linkedevents-fi-helsinki) – `linkedevents-fi-helsinki` | fi-helsinki | event | yes | active |
| [Events in Espoo (Linked Events)](sources/fi/linkedevents-fi-espoo) – `linkedevents-fi-espoo` | fi-espoo | event | yes | active |
| [Activities in the province of Barcelona (Diputació de Barcelona)](sources/es/diba-es-activities) – `diba-es-activities` | es-barcelona | event | yes | active |
| [Events in Kawasaki (City of Kawasaki)](sources/jp/kawasaki-jp-events) – `kawasaki-jp-events` | jp-kawasaki | event | yes | active |

Researched but not possible yet (the blocker and what would unblock it):
[Romania – official road traffic information](research/ro-road-traffic.md),
[Greece – official road traffic information](research/gr-road-traffic.md),
[event APIs – Taiwan, Seoul, publiq (Flanders), OpenAgenda, Amsterdam, Chile](research/event-apis.md).

*Official* means the publisher is the authority itself; its records reach the map directly. Other
sources go through a moderation queue first. The machine-readable list is
[`catalog.json`](catalog.json) (built by `npm run catalog`).

## How a source reaches CityVibe

1. A source is merged here after review (see [CONTRIBUTING.md](CONTRIBUTING.md)).
2. A maintainer tags a release (`vX.Y.Z`). **Only release tags reach CityVibe** – the server depends
   on the release tarball of this package and nothing is installed from any other address.
3. The CityVibe server moves to the new release in a normal deploy.
4. A CityVibe admin installs the source for everyone (Admin → Sources). Later, users will be able to
   switch catalog sources on for themselves.
5. When a release brings a new `version` of an installed source, that install waits until an admin
   reviews the change and presses **Update**.

The server runs a source on its schedule, reads only the hosts its manifest lists, checks every
item against Item v1, and shows the publisher's attribution next to every record.

## Add a source

```sh
npm install
npm run new -- bg/my-source          # scaffold sources/bg/my-source/
# fill in source.yaml, record real responses into fixtures/
npm run test-source -- sources/bg/my-source --update   # writes expected.json – read it
npm run validate && npm test
npm run preview -- sources/bg/my-source                # one live run against the real site
npm run catalog                                        # refresh catalog.json
```

Prefer an existing adapter over code. Code plugins are accepted but run only in a sandbox runner
(phase 2) after a human review. AI agents: follow [AGENTS.md](AGENTS.md).

## Using the package

```js
const { catalog, runSource, validateItem, SDK } = require('awesome-cityvibe');

const manifest = catalog.sources.find((s) => s.id === 'api-bg-roadworks');
const items = await runSource(manifest, {
  fetch: SDK.createHttpFetch({ hosts: manifest.hosts }),  // or your own ctx.fetch
  now: new Date(),
  timeZone: 'UTC',
});
```

Types are in [`index.d.ts`](index.d.ts). Node 20 or newer, CommonJS, no build step.

## Licence

[Apache-2.0](LICENSE) © GenCloud Ltd. and contributors. The **data** each source reads belongs to its
publisher and is used under the terms named in that source's `licence`.
