# Greece – official road traffic information (researched 2026-12-18, not built)

Goal: road works, closures and incidents in Greece from an official publisher, as a source like
[`api-bg-roadworks`](../sources/bg/api-bg-roadworks). Result: **no feed gives events with a real
location, a stable id and start / end times; nothing was built.** What was checked:

| Publisher / channel | Format | Status |
| :--- | :--- | :--- |
| National Access Point catalogue – `https://data.nap.gov.gr/` (CKAN, 57 data sets) | – | No road-works / closure / incident / DATEX II SituationPublication data set (searches for roadworks, closure, incident, situation, event, accident, έργα: none). `robots.txt` disallows `/api/` and asks for `Crawl-Delay: 10` – read the HTML pages only. `nap.gov.gr` says B2B data may be "free or under contract"; the terms page did not answer. |
| Hellastron (toll motorway operators) via the NAP – `https://hellastron.imet.gr/vms/latest.csv` | CSV (`;`, UTF-8 BOM), every 20 min, Creative Commons Attribution 4.0 (NAP data set page) | Live and open, but it is the **text on variable message signs**, not events. See below. |
| Egnatia Odos via the NAP – `https://nap.imet.gr/egnatia/sap/vms/Egnatia-DatexVms-*.xml` | DATEX II 2.3 VMS publication | **404** (catalogue entries last updated 2021). |
| CERTH-HIT Thessaloniki – `https://feed.opendata.imetb.gr/fcd/congestions.json` | JSON, ODbL | Congestion level per road link id, no coordinates, no events. |
| Hellenic Police – `https://www.astynomia.gr/kykloforia-stous-dromous/` | HTML | **403** to scripted clients (bot protection, robots.txt too); no known feed. |
| data.gov.gr | – | `robots.txt` disallows AI agents and scripted clients (`Disallow: /`) and `/api/` for everyone – not read. A person can check it by hand. |

## Hellastron VMS in detail

46 signs (Kentriki Odos E65, Kentriki Odos PATHE, Nea Odos Ionia, Nea Odos PATHE, Gefyra). Per row:
operator, file time `<yyyymmddhhmi>`, sign id / name, time the message went up, two phases of four
text lines (Greek, partly English), pictogram, then chainage, road, direction, `<lat>` `<lon>`.

On 2026-12-18 13:32 local time only **7 of 46** signs mentioned works or a closed lane, **5** of
them with coordinates. Most rows are safety slogans ("ΤΗΡΩ ΑΠΟΣΤΑΣΗ ΑΣΦΑΛΕΙΑΣ").

Why it is not a road-works source:
- the coordinates are **the sign's**, the works are elsewhere ("6 ΧΛΜ ΜΕΤΑ ΤΟΝ ΚΟΜΒΟ ΑΜΜΟΤΟΠΟΥ",
  "ΣΕ 13 ΧΙΛΙΟΜΕΤΡΑ") – a pin would be up to 13 km off;
- no event id, no end time; the type is only in free text (keyword matching on Greek capitals);
- all Kentriki Odos E65 signs have no coordinates; toll motorways only.

## What would unblock it

- A DATEX II SituationPublication (SRTI, DR 886/2013) on the NAP from the Ministry of
  Infrastructure or the motorway operators – the existing `datex2` adapter would read it with a
  config (2.x) or a small extension (3.x).
- Or Egnatia Odos bringing its DATEX II feeds back.
- If the team wants the VMS messages anyway: a CSV adapter that keeps only works / closure signs,
  places them at the sign as "sign message" (not as the works' location), id = operator + sign +
  message time, gone from the feed → resolved; attribution "Hellastron / NAP Greece", CC BY 4.0
  (`publicApi` could be true). This is a product decision, not built.
