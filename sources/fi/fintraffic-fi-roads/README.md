# fintraffic-fi-roads – Road works and traffic announcements (Fintraffic)

Road works, closed roads, accidents and other traffic announcements on Finland's roads, from
**Fintraffic's Road Traffic Management Centre** (Tieliikennekeskus), published through the open
**Digitraffic** road API. Fintraffic is the state-owned traffic management company; Digitraffic is
its official open-data service.

- Site: https://www.digitraffic.fi/en/road-traffic/ (API docs: https://tie.digitraffic.fi/swagger/)
- Map for people: https://liikennetilanne.fintraffic.fi/ – every item links there.
- Format: GeoJSON `FeatureCollection` (`/api/traffic-message/v2/…`). Adapter: `geojson`.
- CityVibe: each situation becomes an `incident`: road works → `road_block`, traffic announcements
  → `other`, accident reports and announcements with the feature *Onnettomuus* → `accident`,
  *Tie on suljettu liikenteeltä* (road closed) → `road_block`.

## Feeds

| Feed | URL | Content |
| :--- | :--- | :--- |
| roadworks | `https://tie.digitraffic.fi/api/traffic-message/v2/roadworks` | Road works in force (~290 situations) |
| traffic-announcements | `https://tie.digitraffic.fi/api/traffic-message/v2/traffic-announcements` | Accidents, closures, ferries, changed arrangements (~10) |

Without `from`/`to` the API returns the situations in force from one hour ago. `robots.txt` allows
all. The API needs `Accept-Encoding: gzip` (HTTP 406 without it); the core's and the SDK's fetch
send it. Responses are cached about a minute, so the source runs every 10 minutes.

## Why GeoJSON and not DATEX II

Digitraffic also publishes these feeds as DATEX II 2.2.3, 3.5 and 3.7
(`…/roadworks/datex2-2.2.3.xml` and others; 2.2.3 is to be removed after 2027-04-13). Checked on
2026-12-18: in all three the place is **only an AlertC location code** (location table 17,
version 1.11.45, plus offsets) – no `latitude`/`longitude` at all, so the `datex2` adapter returns
nothing (288 of 288 situations without coordinates). Resolving AlertC codes would mean reading
the location table and the road geometry ourselves – fragile. The GeoJSON form of the same
situations (same `situationId`, `version`, times) carries Fintraffic's own WGS84 geometry of the
affected road section, so this source uses it.

## Licence

**CC BY 4.0** (https://www.digitraffic.fi/en/terms-of-service/): use, change and re-use, also
commercially, with attribution. Attribution as Fintraffic asks: "Fintraffic / digitraffic.fi,
CC BY 4.0", and each item links to Fintraffic's map. `publicApi: false` for now: CityVibe's public
API and MCP do not pass the records on until we have checked that they carry the attribution and
licence notice the terms ask for (the licence itself allows it).

No `Digitraffic-User` header is sent: it is optional (it raises the request limit, 60/min per IP
without it) and the core's fetch has no per-source headers. Two requests every 10 minutes are far
below the limit.

## Mapping

- `id` = `situationId` (e.g. `GUID50475012`), stable across versions; `version` = `version`.
- `title` = the announcement's title (`Tie 110, Salo. Tietyö.`); `text` = the place in words
  (`Tie 110 välillä Helsinki - Salo … Tarkempi paikka: …`) and what drivers meet there
  (`Nopeusrajoitus 50 km/h, Ajokaista suljettu liikenteeltä`).
- `startAt`/`endAt` = `timeAndDuration`; `authority` = `sender` – usually a Fintraffic traffic centre
  (`Fintraffic Tieliikennekeskus Helsinki`), sometimes the city that runs the works (`Tampereen kaupunki`).
- Geometry: a `Point` stays a point; a road section (`LineString`/`MultiLineString`) becomes a
  `MultiPoint` of up to 25 points along it, starting at the section's start, where the pin goes.
- Language: Finnish only – the API has no Swedish or English text for these.

## What is left out

- Situations that start later (`startedOnly`), e.g. tomorrow's road works – they come in the run
  when they start.
- Ended situations (end before now) and announcements of type `ended`, `retracted` and
  `unconfirmed observation`.
- Situations without geometry or with an area (polygon) – none seen on 2026-12-18.
- When a situation disappears from the feed, the core ends its post (normal source behaviour).

## Known quirks

- Titles end with a dot and a space (`… Tietyö. `); the adapter trims trailing spaces.
- Road works with several phases (`roadWorkPhases`) have one overall time span in
  `timeAndDuration`; the item uses that span and the whole geometry, not the single phases.
- The roadworks response is about 3.4 MB (most of it road geometry); the core's 5 MB limit
  applies. If it grows past that, split the feed by bounding box (`xMin`, `xMax`, `yMin`, `yMax`).
- Some announcements have no end time (open-ended); they stay until they leave the feed.

## Fixtures

`fixtures/` holds the real responses of 2026-12-18 (roadworks 10:59:51Z, announcements
11:09:01Z). Roadworks is cut to 77 of its 288 features to keep the repository small (all points,
all later starts, all multi-phase works, a spread of road sections; the kept features are
unchanged). The test runs them with a fixed now of `2026-12-18T13:10:00+02:00`: 87 features → 78
items (9 not started yet). The full live feed gave 289 items that day.
