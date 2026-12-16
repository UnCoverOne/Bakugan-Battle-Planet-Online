# Administrator achievements management

The protected management workspace is opened from the player achievement catalogue at /profile/achievements/manage. Back navigation preserves public catalogue query filters. A single category bar and compact search/filter/sort controls support a dense list; the gift control switches to a separate reward catalogue with one reward-type bar. Both use the shared Lucide v0.468.0 library and theme tokens.

Achievement identity, requirements and one reward are edited as a single draft and saved together. Reward selection does not persist until Save Changes. Unassigned reward availability changes are separately confirmed. Mandatory defaults and rewards owned by other achievements cannot be reassigned. Clearing or replacing a reward releases the old one by default. Existing stable achievement IDs and the audit log are retained. Configuration load failures do not expose editable defaults. A preflight refresh and optional revision comparison reject observed stale snapshots; this is not a transaction-level compare-and-swap.

Validation: run npm run check:palette, npm run build, the achievement administration/catalogue/persistence tests and the visual achievements suite. Check narrow widths, focus restoration, cancelled edits, reward availability, failure/retry, and administrator access.
