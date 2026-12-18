# Event APIs – nine publishers checked (researched 2026-12-18)

Goal: concerts, shows, exhibitions and other events from official or curated event APIs as `event`
sources. Each API was checked in its own documentation (endpoint, key, schema, freshness, place
precision, limits, re-use terms, `robots.txt`) with a real sample request where no key was needed.

| Publisher | Result |
| :--- | :--- |
| Diputació de Barcelona – tourism agenda | **Built:** [`diba-es-activities`](../sources/es/diba-es-activities) |
| City of Kawasaki – event API | **Built:** [`kawasaki-jp-events`](../sources/jp/kawasaki-jp-events) |
| City of Helsinki – Linked Events (6Aika; Vantaa included) | **Built:** [`linkedevents-fi-helsinki`](../sources/fi/linkedevents-fi-helsinki) |
| City of Espoo – Linked Events | **Built:** [`linkedevents-fi-espoo`](../sources/fi/linkedevents-fi-espoo) |
| Taiwan – Ministry of Culture | Blocked: `robots.txt` of the API host disallows everything |
| Seoul – cultural events | Blocked: key required, and the API is plain http only |
| publiq / UiTdatabank (Flanders, Brussels) | Blocked: paid production access and written consent for commercial use |
| OpenAgenda | Blocked here: needs a (free) key, and sources cannot hold keys yet |
| Amsterdam – events dataset | Blocked: a 2021–2022 snapshot, no named licence |
| Chile – Data Cultura atlas | Blocked: no coordinates; 7 upcoming dated editions |
| Turku, Tampere, Oulu – Linked Events | No live public instance (DNS / connection fail; repos idle since 2017–2024) |

## Taiwan – Ministry of Culture (文化部)

- data.gov.tw dataset 10044 is a radius search (`activityOpenDataJsonAction.do?method=doFindActivitiesNearBy&lat=&lon=&range=`,
  a large radius returns `[]`). The nationwide feed is dataset 6478:
  `https://cloud.culture.tw/frontsite/trans/SearchShowAction.do?method=doFindTypeJ&category=all`.
- JSON, no key, no paging. Records: `UID`, `title`, `showInfo[]` (each session: `time`, `endTime`,
  `locationName`, `location`, `latitude`/`longitude` as WGS84 strings, `price`), `sourceWebPromote`.
  The sample (40 events, 201 sessions) had coordinates on every session. The `json` adapter covers
  this shape (`sessions: showInfo`, one pin per venue with its next session).
- Licence: Open Government Data License, version 1.0 (https://data.gov.tw/license) – re-use, also
  commercial, with attribution.
- **Blocker:** `https://cloud.culture.tw/robots.txt` is `User-agent: *` / `Disallow: /` – it covers
  the API path. This standard says to respect `robots.txt`, so the source is not built although
  the data is published as open data. **Unblock:** the ministry's confirmation (dataset contact
  jch12@moc.gov.tw) that automated reading of the open-data endpoint is allowed, or a copy of the
  data on a host that allows it.

## Seoul – 서울시 문화행사 정보 (OA-15486)

- `http://openapi.seoul.go.kr:8088/{KEY}/json/culturalEventInfo/{start}/{end}/` – 1000 rows per
  request, ~19,900 rows (an archive, mostly past events), updated daily. KOGL Type 1 (re-use with
  attribution; pages must say they use 서울특별시 공공데이터).
- **Blockers:** (1) a personal key is required (free, from a Seoul city account on
  data.seoul.go.kr; the terms forbid sharing it); (2) the API is **http only** – https on port 8088
  fails – so the key would travel in clear text in the URL path, and CityVibe's fetch allows only
  https. Also no id field (the id would come from `cultcode` in `HMPG_ADDR`), times only as free
  text, and coordinates copied per venue that are sometimes wrong (one of five samples ~5 km off).
- **Unblock:** an https endpoint from the publisher, plus key support in CityVibe (below).

## publiq / UiTdatabank Search API v3 (Flanders and Brussels)

- `https://search.uitdatabank.be/events/` with header `x-client-id`. Rich data: localized texts,
  `subEvent` sessions, `location.geo`, `priceInfo`, `sameAs` (uitinvlaanderen.be page).
- **Blockers:** a free registration on platform.publiq.be gives **test** credentials only (test
  data). Production needs publiq to activate it under a paid plan (Basic €125/year per website or
  app; an app plus a web build is likely "Custom"), and the terms (publiq-platform
  gebruiksvoorwaarden, 16/09/2024) forbid commercial use without publiq's prior written consent
  (art. 7.2), ask to show "Bron: uitinvlaanderen.be" (art. 5.4) and give no open licence (art. 5.6).
- **Unblock:** the user registers, agrees the plan and gets written consent; then key support in
  CityVibe and a source with the production client id.

## OpenAgenda (API v2)

- `https://api.openagenda.com/v2/agendas/{uid}/events?relative[]=current&relative[]=upcoming&size=300&after[]=…`,
  header `key: oa_pk_…` (a free public key from an OpenAgenda account). Without a key: 403.
- Public agendas are published under Licence Ouverte 2.0 (platform terms); each event carries
  `rights` (licence and licensor) that must be shown with the update date. Candidate official
  agendas (all declared etalab-2.0): Bordeaux Métropole 83549053, Nantes Métropole 82470621,
  Métropole Européenne de Lille 89904399, Toulouse Métropole 50522407, Rennes Métropole 20500020.
- **Blocker:** sources cannot carry a key yet – the core's fetch has no per-source secrets and this
  repository must hold no keys. Without a key the source cannot run, so it is not added.
- **Unblock:** key support in CityVibe (a key in the server's environment, sent as a header the
  manifest names, never logged), the user's free `oa_pk_` key, and per-event `rights` checks
  (leave out events whose licence is not open).

## Amsterdam – Evenementen (api.data.amsterdam.nl)

- `https://api.data.amsterdam.nl/v1/evenementen/evenementen/?_format=geojson` (+ `Accept-Crs:
  EPSG:4326`). Works without a key today; an `X-Api-Key` becomes mandatory at a date not yet set.
- **Blockers:** the whole data set is **66 events, all over** (2021-09-24 … 2022-12-24; creator
  "bronhouder onbekend"), and the licence is only `"public"` – no named licence or attribution.

## Chile – Data Cultura, atlas de eventos culturales

- `https://datacultura.org/atlas/api/v1/eventos.json` – no key, CC BY 4.0, maintained (cut-off
  2026-12-18). A curated atlas of festival series and yearly editions.
- **Blockers:** **no coordinates** anywhere (only comuna codes, venue names in 80 of 319 editions,
  `espacio` links in none); only 7 upcoming dated editions nationwide; titles are excluded from the
  licence ("los títulos … son de sus organizadores"); withdrawn editions must be deleted by
  re-users. Pinning comuna centroids would invent places.

## Finland – other Linked Events cities

Turku (`linkedevents-api.turku.fi`: NXDOMAIN), Tampere (repo last pushed 2017; hosts refuse
connections) and Oulu (no instance found) have no live public Linked Events API. Vantaa's events
are in Helsinki's instance (the Helsinki source). The city calendars at tapahtumat.vantaa.fi /
kalenteri.turku.fi / tapahtumat.tampere.fi have no documented public API and were not read.
