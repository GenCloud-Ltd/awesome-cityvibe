# CityVibe data-source standard, v1

This document is the contract between a data source in this repository and the CityVibe core.
JSON Schemas: [`schema/manifest.v1.json`](schema/manifest.v1.json),
[`schema/item.v1.json`](schema/item.v1.json) (draft 2020-12). The package's `validateManifest` and
`validateItem` implement the same rules in plain JavaScript.

## 1. Layout

```
sources/<region>/<id>/
  source.yaml          manifest v1
  README.md            what it is, feeds, licence note, known quirks
  fixtures/            real recorded responses + fixtures.yaml (URL → file, fixed "now")
  expected.json        the items the fixtures must give
  plugin.js            only for a code plugin (phase 2)
```

`<region>` is the country part of `region` (`bg` for `bg` and `bg-sofia`); the folder name equals `id`.

## 2. Manifest v1 (`source.yaml`)

```yaml
id: api-bg-roadworks            # unique, kebab-case, 3–64 characters
version: 1.0.0                  # semver, bumped on every change of the source
name: { en: Road works and closures (АПИ), bg: Ремонти и затворени пътища (АПИ) }   # en required, ≤ 120
description: { en: …, bg: … }   # en required, ≤ 500
region: bg                      # ISO 3166-1 alpha-2, lower case (or narrowed: bg-sofia)
maintainer: github-handle       # answers for the source
official: true                  # the publisher is the authority itself
status: active                  # optional: active (default) | unmaintained | deprecated
timeZone: Europe/Sofia          # optional IANA zone of the publisher
homepage: https://…             # optional, the data set's page for people
licence:
  name: …                       # SPDX id or a short name
  url: https://…
  attribution: Агенция „Пътна инфраструктура“   # shown next to every record
  publicApi: false              # may CityVibe's public API and MCP pass the records on
hosts: [datasheet.api.bg]       # the only hosts the source may read (exact names)
schedule: { everyMinutes: 15 }  # minimum 5
produces: { kind: incident, categories: [road_block] }
adapter: datex2                 # datex2 | geojson | json, or `plugin: plugin.js` (code plugin, phase 2) – exactly one
config: { … }                   # the adapter's settings
```

- `kind` is `incident`, `event` or `signal`; `categories` are CityVibe category keys of that kind
  (the server's `GET /catalog`). An unknown key becomes `other` in the core. New categories are added
  to CityVibe together with the first source that needs them – ask in the pull request.
- `schedule.everyMinutes` should not be more often than the publisher updates.
- `catalog.json` adds `path` (the folder) to each manifest; never write `path` in `source.yaml`.

## 3. Item v1

```ts
interface ItemV1 {
  id: string;                    // stable within the source
  version?: string;              // changes when the record changes
  kind: 'incident' | 'event' | 'signal';
  category: string;              // a CityVibe category key of that kind
  title: string;                 // ≤ 120 characters
  text?: string;                 // ≤ 2000
  lang?: string;                 // BCP 47, e.g. bg
  geometry?: { type: 'Point'; coordinates: [number, number] }        // [lng, lat]
           | { type: 'MultiPoint'; coordinates: [number, number][] }; // 1–100 positions
  address?: string;              // when there is no geometry: the core geocodes it
  startAt?: string; endAt?: string; // ISO 8601 date-time with an offset
  url?: string;                  // the record on the publisher's site
  severity?: 'low' | 'medium' | 'high';
  authority?: string;            // who is responsible, e.g. "ОПУ Смолян"
}
```

- Every item has `geometry` or `address`. No other fields are allowed.
- Lengths count Unicode code points.
- A run returns **the full current set** of the source's records. A record that disappears from the
  set is resolved by the core, and so is one whose `endAt` has passed. Do not return ended records.
- `id` must stay the same for the same record across runs; `version` must change when its content
  changes (the core updates the post then).

What the core does with each item: check (Item v1) → normalise (trim, length caps, unknown category
→ `other`) → geocode (address only) → dedupe (per install and item id) → moderate (official → shown
at once, others → queue) → expire (`endAt`, or gone from the feed → resolved).

## 4. Running a source: `runSource` and `ctx`

```js
const items = await runSource(manifest, ctx, configOverrides);
```

`ctx` is provided by the caller:

| Field | |
| :--- | :--- |
| `fetch(url, opts?)` | `→ Promise<{ status, headers, text }>`. The **only** way to read the network. The caller enforces the host allowlist, a 20 s time limit and a 5 MB size limit, sends the user agent `CityVibe-sources/1 (+https://cityvibe.now/sources)`, and decodes the body as UTF-8 unless a byte order mark says otherwise (`SDK.decodeText`; declared XML encodings are ignored on purpose). `headers` names are lower case. |
| `now` | `Date` – the run's "now". Use it, never `new Date()`, so runs are reproducible. |
| `timeZone` | IANA zone. `manifest.timeZone` wins over it; UTC when neither is set. |
| `log(msg)` | Optional; short lines for the admin's run summary. |

`runSource` refuses code plugins ("code plugins run in the sandbox runner (phase 2)"), validates the
manifest and the merged config (`{ ...manifest.config, ...configOverrides }`, shallow), wraps
`ctx.fetch` so that hosts outside `manifest.hosts` are refused, and calls the adapter.
`SDK.createHttpFetch({ hosts })` is a reference `ctx.fetch` with all the limits above.

A run is **all or nothing**: when a feed cannot be read, the run throws, so the core never resolves
records just because one file was briefly missing.

## 5. Adapters

An adapter is a module in `adapters/` registered in `adapters/index.js`:

```js
module.exports = defineAdapter({
  name: 'datex2',
  description: '…',
  validateConfig(config, manifest) { return [/* error strings */]; },
  urls(config) { return [/* URL templates it reads – tools check them against hosts */]; },
  async run({ manifest, config, ctx }) { return [/* ItemV1 */]; },
});
```

Adapters are generic: nothing publisher-specific in code, everything in `config`. They never call
global `fetch`, never read files or the environment, and keep no state between runs.

### `datex2` – DATEX II 2.x SituationPublication

```yaml
config:
  feeds:                                  # read in order; all must succeed
    - url: https://host/files/{yyyyMMdd}_roadworks_r01.xml   # {…} = date pattern (yyyy MM dd HH mm ss) in the time zone, {yyyyMMdd+7} = 7 days on
      category: road_block                # in produces.categories (or config.category for all)
      link: https://host/?c=r01           # optional item url (or config.link for all)
  fallbackDays: 1                         # 0–7: a dated URL that is 404/410 is tried for earlier days
  lang: bg                                # comment values in this language; also the item's lang
  commentRoles: [title, text, authority]  # how to read the comment values in order (title | text | authority | skip); default [text]
  kind: incident                          # optional, must equal produces.kind
  defaultTitle: Road works                # optional; else the text, else the record type
```

One item per `situation`: `id` = `situation@id` (de-duplicated across the feeds of a run, the first
wins), `version` = `situation@version` + the record versions (`2.1`); start = earliest
`overallStartTime`, end = latest `overallEndTime` (none when a record is open-ended); every
coordinate under `groupOfLocations` (`pointCoordinates`, `locationForDisplay`; several points in
one `Point` are accepted) → `Point` or `MultiPoint`; `overallSeverity` highest/high → high,
medium → medium, low/lowest → low. Skipped: ended, suspended, `informationStatus` test, no
coordinates. Offsets like `+0200` are parsed.

DATEX II feeds whose places are only AlertC location codes (no `latitude`/`longitude`) give no
items: the adapter does not resolve location tables. Use the publisher's GeoJSON form instead when
it has one (see `geojson`).

### `geojson` – GeoJSON FeatureCollection

```yaml
config:
  feeds:                                  # read in order; all must succeed
    - url: https://host/api/roadworks     # {…} = date pattern, as in datex2
      category: road_block                # in produces.categories (or config.category for all)
      link: https://host/map              # optional item url (or config.link for all)
  properties:                             # dot paths into feature.properties
    id: situationId                       # required; falls back to feature.id
    version: version
    title: announcements.0.title          # required; a path or a list of paths (joined with a space)
    text: [announcements.0.location.description, announcements.0.features.*]   # path or list (lines)
    startAt: announcements.0.timeAndDuration.startTime
    endAt: announcements.0.timeAndDuration.endTime
    authority: announcements.0.sender
    url: properties.link                  # optional own link of the record (http/https only)
  categories:                             # optional; the first rule that matches sets the category
    - { path: trafficAnnouncementType, values: [accident report], category: accident }
  skip:                                   # optional; a feature matching any rule is left out
    - { path: trafficAnnouncementType, values: [ended, retracted] }
  startedOnly: true                       # optional; leave out records whose start is still ahead
  maxPoints: 25                           # 1–100 (default 25) points kept of a line
  lang: fi                                # the item's lang
  kind: incident                          # optional, must equal produces.kind
```

Paths: `a.b`, `a.0.b` (array index), `a.*.b` (every element). A value that is an object becomes
its scalar values joined (`{name: Speed limit, quantity: 50, unit: km/h}` → `Speed limit 50 km/h`);
several values of one path are joined with `, `. Rules compare the text of each value at `path`
with `values`.

One item per feature: `id` from `properties.id` (de-duplicated across feeds, the first wins).
Geometry: `Point`, `MultiPoint`, `LineString`, `MultiLineString` and a `GeometryCollection` of them
→ `Point` or `MultiPoint` `[lng, lat]`; a line keeps its first and last point and evenly spaced
points between, up to `maxPoints`, so the pin (the first position) is the start of the first line.
Duplicates and 0,0 are dropped. Skipped: ended (`endAt` before now), not started (with
`startedOnly`), skip rules, polygons and other geometry types, no coordinates, no id, no title.

### `json` – a JSON API (list of records, with paging)

Made for event APIs; works for any list of records with a place.

```yaml
config:
  feeds:                                  # read in order; all pages of all feeds must succeed
    - url: https://host/events?start=now&end={yyyy-MM-dd+7}   # date pattern, optional ±days
      category: other
  items: data                             # dot path to the list (omit: the answer is the list)
  next: meta.next                         # paging by a next-page URL in the answer, or …
  pageParam: page                         # … by a page-number query parameter
  pageCount: total_pages                  #     (optional) the number of pages in the answer
  maxPages: 10                            # 1–50 (default 10); more pages fail the run
  sessions: date_list                     # optional: a list of dates/venues inside each record
  properties:
    id: id                                # required; or a list of paths joined with "|" (first required)
    version: last_modified_time
    title: name.fi|name.en                # required; "a|b" = the first path that has a value
    text: [short_description.fi, offers.0.price.fi]   # path or list (lines)
    startAt: start_time                   # or [date, time] – two fields joined with a space
    endAt: end_time
    position: location.position           # a GeoJSON Point or [lng, lat], or …
    lat: place_lat                        # … lat + lng (numbers or numeric texts), or …
    lng: place_lon
    latlng: grup_adreca.localitzacio      # … one "lat,lng" text
    address: [location.name.fi, location.street_address.fi]   # joined with ", "
    url: info_url.fi                      # the record's own link (http/https)
    authority: provider.fi
  linkTemplate: https://host/events/{id}  # optional: the record's page when it has no own url
  html: true                              # take markup out of title, text and address
  bbox: [19.0, 59.5, 31.6, 70.1]          # optional: positions outside count as missing
  defaultHours: 24                        # a record without an end is over this long after its start
  withinDays: 60                          # optional: leave out records starting later
  maxDays: 183                            # optional: leave out records lasting longer (standing offers)
  categories:                             # as in geojson; split: "," cuts "a,b" label lists
    - { path: 'keywords.*.@id', split: /, values: ['yso:p11185'], category: concert }
  skip:
    - { path: event_status, values: [EventCancelled] }
  lang: fi
  kind: event
  link: https://host/                     # the last fallback link
```

Paths as in `geojson`, plus alternatives `a|b`. With `sessions`, paths starting with `session.`
read the session, the others the record.

Dates: ISO 8601, `2026/12/20 19:30`, `2026.12.20`, `20261220` and epoch seconds/milliseconds; a
value without an offset is read in the source's time zone; a date alone is the start of that day,
and as `endAt` its last second.

Place: `position` / `lat`+`lng` / `latlng`; 0,0, out-of-range and out-of-`bbox` positions count as
missing. A record without a position but with an `address` becomes an address-only item (the core
geocodes it); with neither it is left out. Coordinates are never made up.

One item per record. A record with `sessions` gives **one item per venue**: its next session that is
not over (id `<record id>@<lng,lat>`), so a weekly class is one pin that moves on from date to date
instead of dozens on the same spot. Duplicate ids are dropped (the first wins).

Skipped: ended (`endAt`, or `defaultHours` after a start without an end, before now), too long
(`maxDays`), too far ahead (`withinDays`), skip rules, no position or address, no id, no title.
A failed page (HTTP error, not JSON, no list at `items`) fails the run.

## 6. Code plugins (phase 2)

When no adapter fits, a source may ship `plugin.js`:

```js
const { defineSource } = require('awesome-cityvibe').SDK;
module.exports = defineSource({
  async run(ctx, config) { return [/* ItemV1 */]; },
});
```

Rules:
- Runs **only in the sandbox runner** (phase 2), never in the API process; `runSource` refuses it.
- No database, no file system, no environment, no child processes, no timers beyond the run.
- Network only through `ctx.fetch`, only the manifest's `hosts`.
- Plain CommonJS, no dependencies beyond this package.
- **Every change is reviewed by a person** before it is merged; a plugin that obscures what it does
  is rejected.

## 7. Versioning

- Each source has its own semver `version`. Bump it on every change of `source.yaml`, the plugin
  or anything that changes the items (patch: fixes; minor: new fields or feeds; major: different
  ids or meaning). An installed source with a new version waits for an admin's **Update**.
- The package (`package.json`) follows semver too. The standard is `v1`; a breaking change of the
  manifest or Item becomes `v2` with new schemas, and the core supports both while sources move.
- Only release tags (`vX.Y.Z`) reach CityVibe.

## 8. Licence and attribution

- Every source states the data's licence: `licence.name` (SPDX id where there is one), `licence.url`
  where it is stated, and `licence.attribution` – CityVibe shows it with every record and links back.
- No licence on the site? Say so in the source's README and explain the legal basis (e.g. an EU
  open-data obligation). Keep `publicApi: false` unless the licence clearly allows passing the data
  on.
- Respect `robots.txt` and the publisher's terms. No scraping behind logins, no API keys in this
  repository, no personal data.
- The code (manifest, plugin, fixtures as test material) is contributed under Apache-2.0.

## 9. When a source breaks

- The maintainer fixes their source. CityVibe opens an issue (mentioning the maintainer) when a
  source keeps failing.
- **14 days broken without an answer → the source is stopped** and marked `status: unmaintained`.
  Anyone may then take it over with a fix (and becomes its maintainer).
- A source whose publisher stops the data is marked `deprecated` and later removed.

## 10. Moderation

- `official: true` – the publisher is the authority itself (a ministry, agency, municipality,
  utility). Its records are published directly. A reviewer checks the claim (the host belongs to
  the authority).
- Everything else goes through the moderation queue: hidden until a CityVibe admin approves.
- Admins can stop any install at any time.
