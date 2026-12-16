# Contributing

Use Node.js 22.13 or later in the 22.x line with npm, plus Python 3 for the local reader tests. Run `npm ci --ignore-scripts`, `npm test` and `npm run build`. Commit the rebuilt `desktop/` files and the `agent/` manifest and license alongside source changes; `npm run verify` checks them against the Git index. Run `npm run desktop` for integration changes, following the prerequisites in the README. A template for testing on GitHub Actions is in `docs/tests.yml`; a maintainer can enable it under `.github/workflows/`.

Use the public Hermes Desktop plugin interfaces only. Keep `pdf-review` as the stable identifier and preserve isolation across sessions, profiles, document versions and folder grants. Add tests for behavior changes. Do not commit any private projects, test logs, absolute user paths, or screenshots from a live session. Pull requests are licensed under Apache-2.0.
