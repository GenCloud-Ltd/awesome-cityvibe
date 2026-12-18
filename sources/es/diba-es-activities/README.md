# diba-es-activities – Activities in the province of Barcelona (Diputació de Barcelona)

Concerts, shows, fairs, popular festivals, food and wine, sport and family activities in the
province of Barcelona, from the tourism agenda (**Turisme: agenda d'activitats**) that the
**Diputació de Barcelona** (the provincial government) publishes as open data. The records are
entered by its tourism office (Gerència de Serveis de Turisme) and shown on
barcelonaesmoltmes.cat.

- Dataset: https://dadesobertes.diba.cat/datasets/turisme-agenda-dactivitats
- API docs: https://dadesobertes.diba.cat/dades-obertes/documentacio-tecnica/api/metodes
- Every item links to its page on https://www.barcelonaesmoltmes.cat/ (`acte_url`).
- Format: JSON (`{…, "elements": [ … ]}`). Adapter: `json`.

## Feed

`https://do.diba.cat/api/dataset/actesturisme_ca/camp-data_fi-greaterequal/date:now/format/json`

- Filters are path segments: `camp-data_fi-greaterequal/date:now` = activities whose last day is
  today or later (316 records on 2026-12-18; the whole dataset has ~970, most of them over).
- One page holds up to 1000 records (`pag-ini/pag-fi` would page further), so one request.
- No key: public datasets need none (tokens are only for private data). No documented rate limit;
  `robots.txt` allows `/api/` with `Crawl-delay: 10`. The API caches answers for 12 h and the
  dataset is updated daily, so the source runs every 6 hours.
- Languages: `actesturisme_ca` (Catalan, the original), also `_es`, `_en`, `_fr`, `_de`, `_ru`.

## Mapping

- `id` = `acte_id` (`agendaturisme464966605`), unique and stable.
- `title` = `titol`; `text` = `descripcio` (plain text).
- `startAt`/`endAt` = `data_inici`/`data_fi`. The data is **date only** (always 00:00:00 to
  23:59:59), read in Europe/Madrid. No times, no recurrence.
- Place: `grup_adreca.localitzacio` (`"41.4069600,2.1866000"`, WGS84 lat,lng); 2 of ~970 have none.
  Some (8 of ~970) sit on the municipality's centre, so they are approximate – the publisher's own
  position, not changed. `address` = venue name + street (`grup_adreca.adreca_nom`, `adreca`); a
  record without coordinates is geocoded by the core from it.
- `authority` = `acte_organitzadors`. Phone and e-mail fields are **not** read (they can be a
  person's).
- Category from the `categoria` slugs (the first rule that matches): `concert` → concert,
  `espectacle` → theatre, `esport`/`nautic`/`cicloturisme`/`senderisme` → sport, `fires`/
  `festes_populars`/`carnaval`/`pessebres_vivents`… → festival, `gastronomia`/`enoturisme`… → food,
  `museus_i_monuments`/`artes`/`modernisme` → exhibition, `infantil`/`en_familia`/`familiar` → kids,
  else other. Slugs also hold places (comarques, towns) – those are ignored.
- Left out: records flagged `000no_mostrar` by the publisher ("do not show"), and **standing offers
  longer than 92 days** (guided visits valid for 2–6 years; 92 of 316 on 2026-12-18) – they are not
  events on a map.
- No price (`preu` is empty in all records) and no images (`imatge` is empty).

## Licence

**CC BY 4.0** (the dataset's `llicencia` field and the dataset page, "Reconeixement"). The
Diputació's general re-use conditions
(https://transparencia.diba.cat/sites/transparencia.diba.cat/files/public/imce/comuns/2024_condicions_reutilitzacio_0.pdf)
allow commercial re-use and ask to cite the Diputació de Barcelona as the source, not to change the
meaning, and to state the date of the last update. CityVibe shows "Diputació de Barcelona –
Turisme, agenda d'activitats (CC BY 4.0)" with each item and links to the record's page; the
records are re-read every 6 hours. `publicApi: false` until the public API passes the attribution
and update date on with each record.

## Fixtures

`fixtures/20261218_actesturisme_ca.json`: 60 of the 316 records the feed returned on 2026-12-18,
with `telefon_contacte` and `email` emptied. Run: `npm run test-source -- sources/es/diba-es-activities`.
