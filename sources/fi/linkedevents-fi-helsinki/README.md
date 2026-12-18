# linkedevents-fi-helsinki – Events in Helsinki and Vantaa (City of Helsinki, Linked Events)

Concerts, theatre, exhibitions, sport, children's and other events from the City of Helsinki's
**Linked Events** API – the event database behind tapahtumat.hel.fi, built in the 6Aika programme
(https://github.com/6aika/api-linked-events). Records come from the city's own services
(`helsinki`), the cultural centres (`kulke`), the city museum (`hkm`), ticket sellers and others.
Vantaa has no instance of its own: its events are in this one.

- API: https://api.hel.fi/linkedevents/v1/ – OpenAPI: https://api.hel.fi/linkedevents/api-docs/schema/
- Event pages for people: `https://tapahtumat.hel.fi/fi/events/{id}` (checked 2026-12-18: 200 for
  ids of every data source, 404 for an unknown id) – every item links there.
- Format: JSON (`{meta: {count, next}, data: [ … ]}`). Adapter: `json`. No key for reading.

## Feed

`/event/?start=now&end={today+7}&super_event_type=none&include=location&page_size=100&sort=start_time`

- `start=now&end=…`: events that are on at some point from now to 7 days ahead.
- `super_event_type=none`: single events and the dates of recurring ones; the "parent" of a
  recurring series and umbrella events are left out, so nothing is on the map twice.
- `include=location`: the venue with its position inline. `page_size=100` is the maximum; the run
  follows `meta.next` (531 events, 6 pages of ~0.9 MB on 2026-12-18; at most 15 pages or the run
  fails rather than return part of the set).
- The data changes hourly; the source runs every hour. No documented rate limit; the API host has
  no robots.txt of its own.

## Mapping

- `id` = `id` (`helsinki:agol3wj6cy`, `kulke:69124` – data source + its id, stable);
  `version` = `last_modified_time`.
- `title` = `name` (Finnish, else English, else Swedish); `text` = `short_description` (plain) and
  the price as written in `offers[0].price` ("10 €", "Vapaa pääsy" or a link).
- `startAt`/`endAt` = `start_time`/`end_time` (UTC with `Z`; some are a date only – read as that day
  in Europe/Helsinki).
- Place: `location.position` (GeoJSON point, WGS84). `address` = venue name, street, city. A venue
  without a position is geocoded by the core from that address.
- `authority` = `provider` (the organiser as named in the record).
- Category from YSO keywords: konsertit / elävä musiikki / musiikki → concert, teatteritaide /
  teatteritapahtumat / tanssi / esittävät taiteet / sirkustaide → theatre, näyttelyt /
  taidenäyttelyt → exhibition, urheilu / liikunta → sport, ruoka → food, luennot → conference,
  lapset / lapsiperheet → kids, else other.
- Left out:
  - `event_status` EventCancelled / EventPostponed (the list includes them), `deleted`;
  - the online place `helsinki:internet` – it carries a made-up city-centre position;
  - `data_source` `espoo_le` – Espoo's events copied into Helsinki's API; the
    `linkedevents-fi-espoo` source brings them from Espoo itself (no double pins);
  - records longer than 183 days: permanent displays and season-long courses (e.g. 2001–2050).
- Images are not carried (Item v1 has no image field). Many images are `event_only`: usable only
  next to that event, with the photographer named.

## Licence

**CC BY 4.0** ("Unless otherwise stated, the data is licensed using CC BY 4.0" – the API's
OpenAPI description; also the dataset on avoindata.fi / hri.fi). No exact attribution sentence is
given; CityVibe shows "City of Helsinki, Linked Events (api.hel.fi), CC BY 4.0" and links each
item to its page. `publicApi: false` until the public API passes the attribution on with each record.

## Fixtures

Pages 1 and 2 (of 6) as returned on 2026-12-18, 30 events kept on each and only the fields the
source reads; page 2's `meta.next` set to null. 60 records → 28 items (17 longer than 183 days,
15 by skip rules: online, cancelled/postponed, Espoo's copies).
