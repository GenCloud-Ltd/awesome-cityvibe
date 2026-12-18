# kawasaki-jp-events – Events in Kawasaki (City of Kawasaki)

Events, classes, concerts, festivals, sport and family activities in Kawasaki, from
**川崎市のイベント情報のオープンデータ** – the open data API of the City of Kawasaki's event app
(かわさきイベントアプリ). Records are entered by city offices, ward offices, community centres and
local organisers.

- API reference: https://eventapp.city.kawasaki.jp/data/api/v1/reference.html
- Format: JSON (`{page, total_pages, total_numbers, event_data: [ … ]}`). Adapter: `json`.
- No key, no documented rate limit; `robots.txt` is absent (404).

## Feed

`https://eventapp.city.kawasaki.jp/data/api/v1/events?format=JSON&from={today}&to={today+60}&page=1`

- `from`/`to` return the events held within those days; 100 per page, `total_pages` says how many
  (278 events, 3 pages on 2026-12-18). The run reads every page or fails (never a partial set).
- Every 3 hours (records are edited during the day; no refresh interval is documented).

## Mapping

- **No event id in the API.** `id` = `created_date` + `organizer` + the record's link
  (`open_url`, else the first `rel_list` link), joined with `|` (hashed when long). On 2026-12-18
  this was unique except for one record the API returned twice (the duplicate is dropped). The
  title is not used: organisers change it (`【受付終了しました】` is added when booking closes).
- `version` = `upd_date`; `title` = `title`; `text` = `content` + `cost_ext` (the price, free text).
- **Dates:** `date_list[]` holds every date of the record (up to ~150, past ones too), each with
  `date`, `time_from`, `time_to` (JST, Asia/Tokyo). The adapter shows **one pin per venue with the
  next date that is not over**; when it passes, the next run moves the pin to the following date
  (same post, new `version`). A date without times is all-day.
- Place: `place_lat`/`place_lon` (decimal degrees). `0,0` (3 of 278) and points outside
  Kawasaki and its neighbours (box 138.9–140.1 E, 35.1–35.95 N) are not used; then `place_adr`
  is geocoded by the core, and a record with neither is left out.
- `address` = `place_adr` (address + venue name); `authority` = `organizer`.
- `url` = `open_url`, else the first `rel_list[].rel_url`, else the event app's home page.
- Category from `type1` (comma-separated labels): 音楽 → concert, 祭り → festival, スポーツ → sport,
  食 → food, 子ども・子育て / 小学生向け → kids, else other.
- Not read: `contact_list` and `entry_list` (organisers' phone, e-mail, fax – partly private
  persons). The API has no images (the reference says so) and no free/paid flag.

## Licence

**CC BY 2.1 JP** (Creative Commons 表示 2.1 日本), named on the API reference page, together with the
city's open data terms (川崎市オープンデータ利用規約,
http://www.city.kawasaki.jp/170/cmsfiles/contents/0000057/57493/kawasakiod_rules.pdf). Commercial
use and changes are allowed with credit. The data is changed (normalised), so the credit follows
the city's wording for changed works: "川崎市のイベント情報のオープンデータ（川崎市、CC BY 2.1 JP）を改変して利用",
with a link to the licence. `publicApi: false` until the public API passes the credit on with each
record.

## Fixtures

`fixtures/20261218_events_p{1,2,3}.json`: the three pages returned on 2026-12-18 (`from=2026-12-18`,
`to=2027-02-16`), with `contact_list` and `entry_list` emptied. 278 records → 269 items (6 with
every date over, 1 duplicate, 2 without any place).
