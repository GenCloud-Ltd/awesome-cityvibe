# api-bg-roadworks – Road works and closures (АПИ)

Closed roads, closed roadways and short-term road construction on Bulgaria's national road network,
from the **Road Infrastructure Agency** (Агенция „Пътна инфраструктура“, АПИ). Official source:
the agency publishes it as the national access point for safety-related traffic information under
EU Delegated Regulation 886/2013.

- Site: https://datasheet.api.bg/ (map and lists: `?lang=bg&g=roadworks&c=r01` …)
- Format: DATEX II 2.3 `SituationPublication`, one XML file per feed and day, refreshed about
  every 15 minutes. Adapter: `datex2`.
- CityVibe: every situation becomes an `incident / road_block` with the agency's title, description
  and responsible regional road administration (ОПУ) as `authority`.

## Feeds

| Feed | URL | Content |
| :--- | :--- | :--- |
| r01 | `https://datasheet.api.bg/files/{yyyyMMdd}_roadworks_r01.xml` | Closed roads |
| r02 | `https://datasheet.api.bg/files/{yyyyMMdd}_roadworks_r02.xml` | Closed roadways |
| r03 | `https://datasheet.api.bg/files/{yyyyMMdd}_roadworks_r03.xml` | Short-term road construction |

`{yyyyMMdd}` is today's date in Europe/Sofia. `robots.txt` allows all.

## Licence

The site states no licence text. The data is published by a public authority as an EU
open-data obligation of the national access point (DR 886/2013), so CityVibe shows it with the
attribution "Агенция „Пътна инфраструктура“" and a link back. `publicApi: false` – CityVibe's public
API and MCP do not pass the records on until the agency confirms re-use terms.

## Known quirks

- The XML declares `encoding="UTF-16"` but the bytes are UTF-8 without a byte order mark. Callers
  decode as UTF-8 unless a BOM says otherwise (`SDK.decodeText`).
- Time offsets have no colon (`+0200`); the adapter parses them.
- `groupOfLocations` of type `Point` carries **three** `pointByCoordinates` (start, middle, end of the
  section) – not valid DATEX II, but real. They become a `MultiPoint`.
- Comment values come in a fixed order – title, description, responsible ОПУ – followed by two
  empty `lang="en"` values; `commentRoles: [title, text, authority]` reads them.
- r03 repeats many situations of r01 and r02 (same `situation@id`). Items are de-duplicated by id
  across the feeds; the first feed wins, so a closure keeps its r01/r02 link.
- Situations whose `overallEndTime` is already past stay in the files for a while; they are skipped.
- A new day's file can be missing just after midnight: `fallbackDays: 1` reads yesterday's file then.
- Titles sometimes start or end with stray punctuation (`: Движение …`, `… Царево,`); the adapter
  trims it.

## Fixtures

`fixtures/` holds the real r01, r02 and r03 files of 2026-12-17 (published 15:16 local time). The test
runs them with a fixed now of `2026-12-17T14:00:00+02:00`: 64 situations → 41 items (3 ended, 20
duplicates of r01/r02 in r03).
