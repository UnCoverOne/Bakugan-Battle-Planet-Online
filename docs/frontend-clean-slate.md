# Frontend architecture and account cutover

The root layout loads foundation.css for document defaults and design-system.css for shared tokens and controls. HomeScreen owns Home. Product routes own their CSS Modules. MatchRuntime loads the gameplay styles and components/gameplay owns presentation.

## Current entry points

- Home and PWA launch use `/`. Settings opens from the profile or match menu and supports `/?settings=1`.
- Use `/profile/records` and `/profile/records/[id]/replay`. Achievement filters use query parameters on `/profile/achievements`.
- Card editing starts in `/compendium`. The testing workspace is at `/admin/testing`.
- Deck import accepts BBP2. Only structured card events produce visual timeline entries. Detailed logs remain available during play.
- Current engine journals and server archives supply replay frames. Missing recordings retain the result. Command-only journals, obsolete hashes, old deck codes and obsolete links are unsupported.

## State and release boundaries

- The application provider selects live state from the gameplay store. A lobby claim prepares the snapshot normalizer, rechecks identity and installs the player, controller and state together. Lobby and match routes update presentation settings. Browser storage handles durable preferences separately.
- Engine 6 uses match and engine schema 3, replay schema 2 and local journal schema 5. Finish active series before switching versions. Older matches and recordings cannot be resumed or replayed. Keep their results and retain backups for rollback.
- Card metadata and rolling overrides replace catalogue entries. New reads use the current indexes. Existing matches retain their copies.
- Run `npm run audit:architecture` to check static cycles, application source types, UI imports from the domain layer and eager shell dependencies. Run `npm run lint` and `npx tsc --noEmit` separately. After building, `npm run bundle:budget` checks individual chunks and the gzip size of each selected entry with its static imports. These measurements exclude asynchronously loaded features, images and network requests.

## Deployment sequence

1. Back up D1 and rehearse migrations 0028 and 0029 on a copy. Count snapshot-only accounts using the query below. Check active Training sessions and preserve any needed old device journals before cutover.
2. Pause old writers during migration and deployment. Run `npm run cf:preflight` against the intended remote database with the existing lobby tables. Finish or resolve incompatible series and initializing bindings before proceeding. The publish script checks sessions before migrations and checks sessions and account coverage again afterward. Use the existing D1 migrations workflow. Migration 0028 copies only accounts without entity rows, preserves the source table and honors history reset markers. Invalid required snapshot fields stop migration. Resolve invalid data against the backup before retrying.
3. Repeat the query. Require zero rows counted. Verify representative profiles, deleted decks, drafts, saved games, collection and history before enabling traffic. Registration now writes the user and entities in one batch.
4. Keep source snapshots until verification and backup retention requirements are met. Explicit account resets and deletions still erase them. Restore the database backup and matching application together if rollback is required before reopening writes.

```sql
SELECT count(*) AS pending FROM user_data s
WHERE NOT EXISTS (SELECT 1 FROM user_data_entities e WHERE e.user_id=s.user_id);
```

Migration 0029 isolates full card overrides in card_override_archive for review. Only artwork, scan flags and sources can reach the live metadata validator.
