# Building a source – checklist for AI agents

You are adding or fixing a data source in `awesome-cityvibe`. Read [STANDARD.md](STANDARD.md) first.
Work through the list in order; put what you found in the pull request.

## 1. Scout (before writing anything)

- [ ] **Format**: what does the publisher offer? Prefer, in this order: a documented API or file
      in a standard format (DATEX II, GeoJSON, RSS/Atom, iCal, CAP, JSON-LD) → other structured
      data (JSON, CSV, XML) → HTML (last resort, needs a code plugin).
- [ ] **robots.txt** of every host you will read. Disallowed → stop and report.
- [ ] **Licence / terms**: where are they stated? Attribution text? May records be passed on
      (`publicApi`)? No licence found → say so and give the legal basis; keep `publicApi: false`.
- [ ] **Update frequency** of the data → `schedule.everyMinutes` (not more often; minimum 5).
- [ ] **Who publishes it**: the authority itself (`official: true`) or someone else.
- [ ] **Hosts**: list every host the run reads (also redirects). Nothing else.
- [ ] **Category**: which CityVibe kind and categories fit. Missing category → ask in the PR, don't
      invent one.
- [ ] Download 1–3 real responses for `fixtures/` (they become test material under Apache-2.0 – no
      personal data in them).

## 2. Build

- [ ] `npm run new -- <region>/<id>` and fill in `source.yaml`. `id` kebab-case, unique.
- [ ] **Use an adapter** (`adapters/`) with `config`. Write a code plugin only when no adapter fits
      and an adapter extension would not be generic; say why in the PR.
- [ ] Adapter missing a generic option? Extend the adapter (with tests) rather than special-casing.
- [ ] `fixtures/fixtures.yaml`: map each URL the run fetches (with the dates filled in for the fixed
      `now`) to its file; set a fixed `now` close to the recording time.
- [ ] `npm run test-source -- sources/<region>/<id> --update`, then **read `expected.json`**:
      titles make sense in the language, coordinates are in the region and `[lng, lat]`, times
      are right (offsets!), nothing ended is returned, ids are stable, no duplicates.
- [ ] Write the source's `README.md`: what it is, feeds, licence note, known quirks.

## 3. Check

- [ ] `npm run validate` – manifest, config, hosts, licence, fixtures → expected, catalog.
- [ ] `npm test`
- [ ] `npm run preview -- sources/<region>/<id>` once – a live run against the real site gives items.
      Don't run it in a loop.
- [ ] `npm run catalog` and commit `catalog.json`.
- [ ] Changed an existing source? Bump its `version`.

## 4. Pull request text

```
Source: <name> (<id>), <region>
Publisher: <who>, official: yes/no
Format / adapter: <format> → <adapter or plugin and why>
Hosts: <list>, robots.txt: <allows / link>
Licence: <name, url>, attribution: "<text>", publicApi: <true/false and why>
Schedule: every <n> min (publisher updates every <m>)
Fixtures: <date recorded>, <n> items from fixtures, <n> live items from preview
Quirks: <anything unusual and how the config handles it>
```

Commit messages: plain English, what and why. No tool or agent names, no co-author lines.

## Never

- Never call global `fetch`, read files or the environment in a source; only `ctx.fetch`.
- Never put API keys, tokens or personal data in the repository.
- Never add `push`, `pull_request` or `schedule` triggers to the GitHub workflows.
- Never weaken `validate.js` or the schemas to make a source pass.
