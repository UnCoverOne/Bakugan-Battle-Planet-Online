# Account Access Menu

A single native modal opens directly to Log In or Create Account. Login, signup, reset and recovery-code acknowledgement share the Midnight/Pyrus treatment; desktop is content-height, up to 480px wide, and mobile is full-screen at 850px. Password visibility buttons sit inside their fields, independently, and reset when switching views. Close, desktop backdrop or Escape dismiss ordinary forms without touching guest data; there is no Continue as Guest action. During requests and one-time recovery-code acknowledgement, dismissal is blocked.

Signup preserves the existing optional local import and guest copy. Only eligible progress is advertised; active match/lobby transitions remain locked. The existing session and cloud-data isolation flows remain authoritative. Recovery accepts pasted lowercase/ungrouped codes, with canonical server normalization. Registration code handoff is bound to the server-confirmed account ID and held in memory plus session storage when available. It is cleared on acknowledgement. The old unbound handoff is not displayed on subsequent login; an existing signed-in account can deliberately replace its recovery code via Settings. No password or recovery code is saved as a normal form draft.

Guest prompts use the shared design system and have a dismiss icon. Closing account access clears pending contextual intent; generic Profile/Settings access clears stale intents. Existing account gateway page and account-only feature redirects remain, as do the existing server account, session, password hashing and cloud persistence mechanisms. No database migration is needed.

## Verification

Run the account-access redesign tests, existing guest-first and account-sync tests, palette and lint checks, full build and responsive browser specs. On a preview test actual registration with and without local data, recovery, rate limiting, account reload, guest isolation, lobby locks and cancelled publish/favourite actions. Browser and cloud integration verification is distinct from static source contracts.
