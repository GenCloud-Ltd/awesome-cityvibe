# Romania – official road traffic information (researched 2026-12-18, not built)

Goal: road works, closures and restrictions on Romania's national roads from the authority, as a
source like [`api-bg-roadworks`](../sources/bg/api-bg-roadworks). Result: **no source can be built
safely today.** What was checked and the concrete blocker of each, so the next attempt starts here.

| Publisher / channel | Format | Blocker |
| :--- | :--- | :--- |
| CNAIR – `https://andnet.ro/cnadnr/` | HTML site | Nothing machine-readable, no Infotrafic / DATEX / open-data link. |
| CESTRIN – `https://www.cestrin.ro/restrictii/` | Monthly Excel export saved as `.htm` (windows-1252, ~400 rows) | No coordinates (road + km only), no record ids, no per-record dates (valid "for the month"), no licence text. Would need an HTML scraper plus km-to-geometry referencing. |
| Poliția Română – `https://politiaromana.ro/ro/info-trafic` | Free-text news articles | No feed (the site's RSS carries general news only), no structure, no coordinates, no re-use licence. |
| National Access Point – `https://pna.cestrin.ro/` (operated by CESTRIN, listed by the EC for MMTIS/RTTI/SRTI/SSTP) | Public ArcGIS-style FeatureServer, GeoJSON: `/file-geojson/rest/services/lucrari_drumuri/featureserver/0/query?…&f=geojson` (works, polylines WGS84), `/file-geojson/rest/services/restrictii_r2/featureserver/0/query?…` (restrictions) | See below. |
| data.gov.ro | CKAN | No road restriction / closure data set. |

## The National Access Point in detail

The only real machine-readable channel, and the right one once the blockers are gone:

- `lucrari_drumuri`: 21 polylines, stable `id`, `indicativ` (road, e.g. `DN71`), `dela` / `panala`
  (km+m), `localitate1/2`, `tiplucrare` (type of work), `variante` (detour text). **Every record was
  last edited on 2020-07-31** (`EditDate`), and `datainc` / `datasf` / `datafin` are empty – no way
  to tell current from ended works.
- `restrictii_r2`: 133 polylines, road, km range, county, cause, restricted characteristic (speed,
  mass, width), **no dates**; closures in CESTRIN's December 2026 list (e.g. A10, DN1C) are missing.
- Metadata: format "Other" (not DATEX II), licence "Not relevant", last modified 2021-12-22.
- **TLS certificate of `pna.cestrin.ro` expired on 2026-09-09** – a source must not skip
  certificate checks, so every run would fail.
- Terms (`/ro/termeni-si-conditii/`): access only through the portal or its API, and content may
  not be used without the permission of CESTRIN or the content owner unless the law allows it.
  The FAQ mentions accounts (name, organisation, CUI) for some services.
- `robots.txt`: none (404).

## What would unblock it

1. CESTRIN renews the certificate and keeps the FeatureServer data current (edit dates, start /
   end dates per record).
2. Written re-use permission or a licence from CESTRIN (`office@cestrin.ro`), including whether
   CityVibe may pass the records on (`publicApi`).
3. Then: a generic GeoJSON adapter (`adapters/geojson.js`, already on the roadmap) with config for
   the id, title and date properties; polylines become `MultiPoint` (Item v1 has no lines), records
   without a current date window are skipped, `region: ro`, `official: true`, `timeZone:
   Europe/Bucharest`, attribution "CNAIR / CESTRIN", `publicApi: false` until the permission says
   otherwise.
