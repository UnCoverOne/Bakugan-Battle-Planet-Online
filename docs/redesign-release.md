# Redesign release checklist

Use this checklist for the first release of `redesign/frontend-clean-slate`. Record the candidate commit, operator, target account, Worker, D1 database, previous Worker version, backup reference and test results in a private release record. Never include player data or secrets in the repository.

## Player notice

Finish active matches and series before maintenance. Older matches and recordings cannot be continued or replayed after the upgrade. Results remain available. Use newly exported BBP2 deck codes and open recordings through Profile → Match Records. Guest data remains specific to the browser. Signing into an existing account loads its cloud data.

## Candidate checks

- [ ] Run in Bash or WSL 2 with Node 22.13 or newer. Confirm the candidate SHA matches the tested revision. Review CI including browser jobs and run Extended Regression and Browser Checks manually for the candidate. A scheduled run on another revision does not qualify.
- [ ] From a clean checkout, run the following in order. Stop on failure.

```bash
npm ci
npm run audit:architecture
npm run lint
npx tsc --noEmit
node --import tsx --test tests/*cutover*.test.ts
npm test
npm run cf:dry-run
npm run bundle:budget
```

- [ ] Confirm only the known scans AV-233, SV-209a and SV-209b are pending. Investigate new missing assets.
- [ ] Check the Worker name, account, DB name and ID, MUSIC_BUCKET, IMAGES, ASSETS, MATCHES, SOCIAL_PRESENCE, scheduled triggers and required secrets. A dry run checks packaging, not access to remote resources.

## Choose one database path

**Empty database.** Follow [first installation](../SELF_HOSTING.md) to create the full schema before publishing. The initial preflight needs lobby tables. Do not apply individual Drizzle files.

**Existing deployment.** Rehearse on an isolated copy with separate bindings. Confirm the restore procedure and compare representative accounts before and after the rehearsal. Use the [cutover query and schema notes](frontend-clean-slate.md) for snapshot coverage. Review the migration ledger using the configured DB binding.

```bash
npx wrangler d1 migrations list DB --remote --config wrangler.jsonc
```

- [ ] Investigate missing lobby tables, unexpected migrations or ledger drift before continuing. Preserve source snapshots. Review 0028 account conversion and 0029 archived card overrides. Compare live artwork, scan flags and sources with expected values.
- [ ] Pause automatic deployments. Drain online and Training series, prevent new sessions and stop old writers including scheduled work. Take a final private D1 backup and record the matching Worker version. Keep public writes closed during verification.
- [ ] Run `npm run cf:preflight`. Stop on an error, initializing binding or incompatible session. Resolve the cause and rerun. Never bypass checks by deleting player records.

## Publish and verify

- [ ] Only in the approved release window run `npm run cf:deploy`. This builds and invokes `cf:publish`, which checks sessions, applies remote migrations, verifies collection storage, checks sessions and account coverage again, then deploys. Do not also trigger a second publisher.
- [ ] Require zero pending accounts in the cutover query. Verify a migrated profile, a deleted deck, a draft, collection, saved games, history and account sync in a second browser. Confirm guest data returns after logout.
- [ ] Test Home, Compendium, deck save and BBP2 import. Run Training and a two-browser Casual lobby through ready, reconnect, completion, result and replay. Verify Ranked deck privacy, social presence and administrator access with controlled accounts.
- [ ] Check Worker errors, failed writes and reconnects. Record the deployed version. Reopen traffic only after these checks pass. Monitor the first live matches and scheduled jobs.

## Stop and recovery

If a migration or verification fails, keep writes paused and inspect the migration ledger before retrying. A failed publish may already have changed D1. Before public writes resume, restore the verified database backup and matching Worker together if required. Verify bindings, account coverage against the pre-release baseline and login before reopening. After public writes resume, preserve new data and reconcile changes before any restore. A blind restore can discard player progress.
