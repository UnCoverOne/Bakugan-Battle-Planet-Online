# Regression test suite

The blocking **Continuous Integration** workflow runs one lint pass, one production build
(inside `npm test`), the bundle budget, the current Node regression suite,
and the Cloudflare security-header unit smoke test. This replaces overlapping
workflows and multiple full-suite rebuilds. Content validation remains path-filtered.

## Commands

- `npm test` — blocking Node tests with production build and security checks
- `npm run test:core` — runnable Node tests without rebuilding
- `npm run test:extended` — **all** root-level TypeScript tests, including known failures
- `npm run test:quarantine` — only known failing legacy tests
- `npm run test:visual` — Playwright browser checks
- `npm run test:rules` and `npm run test:engine` — focused developer subsets

The Node runner discovers `tests/*.test.ts` automatically. Both continuous
integration and extended checks use the same browser workflow. Each viewport
runs the full Playwright directory against its own local database, with no
retries. Viewport-specific tests skip only incompatible layouts. The extended
workflow also runs the quarantined Node tests manually and each Saturday at
04:00 UTC.

## Browser verification

Use a disposable local checkout. The administrator scenarios modify fixture
data. Never point them at a deployed service. Install dependencies with
`npm ci`, then reproduce the Chromium installation and local database setup
from [the shared workflow](../.github/workflows/browser-regressions.yml).
The compatibility date override applies only to the local checkout.

Run `npm run test:visual -- --project=mobile --workers=2 --retries=0`.
Use tablet, laptop or ultrawide for the other layouts. Recreate the local
fixture between projects. To use an existing local Chromium executable,
set `CHROMIUM_PATH`. By default Playwright uses its pinned Chromium.

## Quarantine

See [`tests/quarantine.json`](../tests/quarantine.json) for currently excluded
files and individual reasons. They are **not** considered obsolete simply because
they fail. Re-enable each after repairing its fixture or confirming a stronger
current test. Do not delete genuine rules failures to get a passing suite.

The legacy audit snapshot had 154 test files (150 Node, four Playwright) and an
886-case default suite, red due to a nondeterministic Sync fixture. The expanded
inventory exposed 47 failures across 1,188 cases, many from outdated test contracts
but others requiring real gameplay investigation. This is why the quarantine
exists instead of treating all 1,188 as a healthy baseline.
