# Worker CPU optimization

The December 2026 investigation identified repeated lobby recovery, schema discovery, and full account/social snapshots as avoidable work. Cloudflare D1 recorded 7,093 expiration sweeps (41.87% of measured SQL runtime), 2,794 lobby-table existence checks (639,830 rows read), and 878 complete-history queries in the inspected 24-hour window. These are SQL measurements, not Worker CPU attribution.

## Implementation

- Heartbeat commands build recovery once. Recovery performs one expiration pass scoped to the current lobby; minute maintenance still handles global expiration. Online-series departure coordination is preserved.
- Controller offers omit match-state JSON. Deck validation is reused per projection and in a bounded cache keyed by deck, lobby rules and catalogue generation.
- Account and social schema creation moves to migrations. The release preflight verifies required tables after migration. Rate limiting uses an atomic increment with RETURNING. Lobby authentication checks session validity and bans without loading unrelated account roles.
- Lobby navigation uses a current router reference without restarting membership polling. Account/social lifecycle dependencies use account IDs. Wake events and social invalidations coalesce; reconnect retries include jitter.
- Social directory profiles cache by database revision, with database triggers invalidating on relevant account, profile, deck, rating, ban, hidden-account, relationship and catalogue changes. Compact responses retain the same lists while omitting unchanged profile metadata. Concurrent presence reads share in-flight shard requests without a time-based stale cache.
- Chat retains its initial/older-page protocol and polling fallback. Subsequent reads start at the last sequence, retaining the anchor for gap detection. Account users also receive chat invalidation over the authenticated social WebSocket; notification failure cannot lose an accepted message.
- History uses per-account monotonic revisions and record tombstones. Inserts, updates, deletes, reset operations and transaction rollback are tracked by SQL triggers. Initial reads remain complete; unchanged refreshes return no records. Clients retain a separate acknowledged archive so pending local writes and account switches remain isolated.
- Public profiles load only profile/deck entities, read history once, and cache derived results against directory and history revisions. Account writes load submitted entities plus aggregate storage metadata, retaining full recovery on conflicts.
- Match publication reuses a serialized view per authorized player and skips already-published versions after duplicate/failed actions. Capability checks remain per socket, and publication failures remain retryable.

## Deployment and verification

Apply `0031_worker_cpu_optimization.sql` before promoting the new Worker. It is additive and backfills revision rows for existing histories. The normal `cf:publish` path applies migrations and runs the required schema checks. Rolling back application code does not require deleting the revision tables or triggers.

Behavioral tests exercise populated/fresh migrations, unchanged history, updates/deletions/resets, rollback, account isolation, atomic rate-limit thresholds, targeted sync and conflicts, banned/expired sessions, and compact social reconstruction. Existing lobby, chat, gameplay, history and profile tests remain part of the full regression inventory.

After deployment compare the same traffic windows and separate stateless Worker requests from Durable Object invocations. Inspect exceededCpu outcomes, per-route CPU P50/P95/P99, request count per active session, and D1 query counts. An immediate smoke check cannot establish a 24-hour failure rate. SQL elapsed time and local wall-clock timing must not be reported as CPU savings.

Release checks: all 1,661 core regression tests passed, TypeScript and lint passed, production build and Wrangler artifact validation passed, and all bundle/route budgets passed. All 31 migrations applied to a fresh local D1 database. The built Worker returned HTTP 200 for Home and the expected unauthenticated lobby response. Local smoke used a compatibility-date override because the installed workerd predates the production compatibility date; production configuration is unchanged.

Cloudflare's production deploy command was changed from direct `wrangler deploy` to `npm run cf:publish`, ensuring migrations and schema checks precede publication.
