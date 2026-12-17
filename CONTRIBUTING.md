# Contributing

Thank you for adding data to CityVibe. Sources, adapters, SDK and docs are all welcome.

## Pull requests

- One source (or one adapter change) per pull request.
- Follow [STANDARD.md](STANDARD.md); for a new source the checklist in [AGENTS.md](AGENTS.md) applies
  to people too, including the PR text.
- Before you open it: `npm run validate`, `npm test`, `npm run catalog` (commit `catalog.json`).
- Changed a source? Bump its `version` in `source.yaml`.
- Changed an adapter? Add tests in `test/`, keep it generic (no publisher names in code), keep
  `index.d.ts`, the schemas and `STANDARD.md` in step.
- Plain English commit messages that say what and why.

## Review

- Every pull request is reviewed by a maintainer before merging.
- A reviewer checks: the licence and attribution, `robots.txt`, that `hosts` are minimal, that
  `official: true` is justified (the host belongs to the authority), the fixtures and
  `expected.json` (sensible items), and the schedule.
- **Code plugins** get a line-by-line human review on every change and run only in the sandbox
  runner. A plugin that is obfuscated, downloads code, or reads anything outside `ctx.fetch` is
  rejected.
- Merged sources reach CityVibe only with the next release tag, and an admin installs them there.

## Licence

This repository is Apache-2.0. **Every contribution – manifests, adapters, plugins, fixtures as test
material, docs – is made under Apache-2.0** (see section 5 of the [LICENSE](LICENSE)). Only submit
what you have the right to submit. The data a source reads stays under its publisher's terms, which
the source's `licence` states.

## Maintainers

- Repository: [GenCloud Ltd.](https://github.com/GenCloud-Ltd) (GitHub organisation `GenCloud-Ltd`) – reviews,
  releases, the standard.
- Each source: the GitHub handle in its `maintainer` field. The maintainer answers issues about the
  source; 14 days broken without an answer → the source is stopped and marked `unmaintained`, and
  anyone may take it over.

## Reporting a problem

Open an issue with the source id, what you expected and what the map showed. Security problems:
contact the maintainers privately through GitHub's security advisories, not a public issue.
