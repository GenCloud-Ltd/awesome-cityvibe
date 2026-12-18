# linkedevents-fi-espoo – Events in Espoo (City of Espoo, Linked Events)

Concerts, theatre, exhibitions, sport, children's and other events in Espoo from the City of
Espoo's own **Linked Events** instance (the 6Aika event API; an older fork with Espoo's additions
such as hobby categories).

- API: https://api.espoo.fi/events/v1/ (the browsable root page states the licence; no separate
  OpenAPI). `meta.next` and every `@id` point to `espooevents.prod.espoon-voltti.fi`, the same
  service – both hosts are listed.
- Dataset: https://avoindata.suomi.fi/data/fi/dataset/espoon-tapahtumarajapinta (CC BY 4.0, hourly).
  Its resource says ETRS-GK25 and `data_source=espoo`; the API actually returns WGS84 and
  `espooevents` – neither is used as a filter here.
- Format: JSON (`{meta: {count, next}, data: [ … ]}`). Adapter: `json`. No key for reading.

## Feed

`/event/?start=now&end={today+7}&super_event_type=none&include=location&page_size=100&sort=start_time`
– the same query as the Helsinki source (195 events, 2 pages on 2026-12-18). Hourly.

## Mapping

Same as `linkedevents-fi-helsinki` (id, version, title, text, times, place, YSO categories,
cancelled/postponed and records longer than 183 days left out), except:

- `url` = `info_url` (the organiser's page; 45–70 % of records have one), else Espoo's event page
  https://www.espoo.fi/fi/tapahtumat-espoossa. The API documents no public page per event.
- The place `espooevents:espoo` ("Espoo / Espoon kaupunki") is the city's centre point, not a
  venue – those records are left out. A venue without a position (e.g. `espoo:8`) is geocoded by
  the core from its name and street.
- Helsinki's API also holds copies of Espoo's events (`espoo_le`); the Helsinki source leaves them
  out, so the two can be used together.

## Licence

**CC BY 4.0** (the API's root page and the avoindata dataset; source "Espoon kaupungin
toimialat"). CityVibe shows "City of Espoo (Espoon kaupungin toimialat), Linked Events, CC BY 4.0".
Images are not carried. `publicApi: false` until the public API passes the attribution on.

## Fixtures

Both pages as returned on 2026-12-18, 30 events kept on each and only the fields the source reads.
60 records → 33 items (16 longer than 183 days, 10 by skip rules, 1 already over).
