# Terminal series results

The result route is a read-only, participant-authorized view of a terminal series.
It does not settle a match, create history records or close a lobby. Active
series retain the same lobby through game acknowledgements and subsequent
preparation; only terminal completion releases the active-series binding.

Deploy migration `0024_terminal_series_results.sql` before the application
code. It records terminal summaries transactionally, protects lobbies with an
active series, and backfills retained historical snapshots. It does not
reconstruct missing old games or retroactively modify old scores.

New terminal producers set `seriesEnd` explicitly. The result model accepts
arbitrary formats and game counts. The existing game engine still implements
BO1 and BO3; future format and cancellation policies must be implemented in
the engine, not inferred from the result view. New server-side forfeitures
preserve played-game scores; the old command interpretation remains only for
compatibility with historical replay journals.

Use `/play/result?seriesId=<id>` to reopen a terminal result under the
original participant identity. No active lobby is required. The server never
returns private deck contents or controller credentials in a result summary.

Targeted checks:
- `npm run test:engine` and `npm run test:lobby` (see package scripts for the current full suite)
- `npx tsx --test tests/series-result-model.test.ts tests/terminal-series-results-sql.test.ts`
- browser validation of game intermission, both participants entering the next game, final result, forfeits, training abandonment, reload, promotion reveal and narrow-screen layout.
