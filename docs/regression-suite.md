# Regression test suite

The blocking **Continuous Integration** workflow runs one lint pass, one production build
(inside `npm test`), the bundle budget, the current Node regression suite,
and the Cloudflare security-header unit smoke test. This replaces overlapping
workflows and multiple full-suite rebuilds. Content validation remains path-filtered.

## Commands

- `npm test` — blocking Node tests with production build and security checks
- `npm run test:core` — runnable Node tests without rebuilding
- `npm run test:extended` — alias for the complete Node suite
- `npm run test:visual` — Playwright browser checks
- `npm run test:rules` and `npm run test:engine` — focused developer subsets

The Node runner discovers `tests/*.test.ts` automatically. Both continuous
integration and extended checks use the same browser workflow. Each viewport
runs the full Playwright directory against its own local database, with no
retries. Viewport-specific tests skip only incompatible layouts. The extended
workflow also runs the complete Node suite manually and each Saturday at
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

## Coverage

All root-level Node test files run in CI. Synthetic cards use isolated draft
definitions in tests so production catalogue validation stays strict.
Replay recovery fixtures use in-game checkpoints because lobby snapshots
are excluded from gameplay recovery.

AV-233, SV-209a and SV-209b are pending scans. They use the standard missing
card image for full and thumbnail views. When both image sizes become available,
remove the corresponding ID from the pending set and update the placeholder test.
The asset regression checks both sizes for every supplied extension scan.
