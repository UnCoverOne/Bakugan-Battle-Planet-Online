# Shared system states and active lobby identity

The root and workspace boundaries, application shell, gameplay recovery, and route-level loading and error states use the same presentation system. LoadingIndicator is decorative and supports both browser and application reduced-motion preferences. LoadingScreen supplies the accessible status label. StateLayout provides viewport, page, section, inline and drawer composition without decorative panels; SystemState and AccountRequired share it. Real content skeletons and inline network notifications are preserved where useful. RouteErrorState handles stale asset failures consistently. The global error boundary remains independent of application providers.

ConfirmationDialog uses a native modal, initial Cancel focus, Escape and backdrop cancellation, with focus restoration. ConfirmationProvider serializes confirmations and cancels pending requests when route or active identity changes. Operations retain their own authorization, pending-state and error handling.

Lobby identity is selected on the server from the authenticated account, or from the verified guest cookie when signed out. The inactive identity is neither recovered nor heartbeated. Changing identity cancels requests and clears the local chat/controller recovery scope; the inactive membership expires under the existing rules. Active-series expiry still requires settlement. An optional x-lobby-identity header rejects requests queued for a different identity; it is not an authorization credential. Each membership mutation and chat access still checks server-side ownership. No guest-to-account transfer or conflict-resolution workflow exists.

Authentication remains unavailable on the active gameplay route: return to the lobby before opening authentication. Existing safeguards around destructive account actions remain in force. No database migration is introduced by this change.

Validation: npm run audit:lobby; npm run check:palette; npm run test:core; npm run build; npm run test:visual. Exercise sign-in and sign-out with two different live memberships, delayed responses, controller reconnect and membership expiry against a real deployment before release.

## Runtime isolation finalisation

The active gameplay snapshot and undo state are memory-only. The server-authorized lobby claim is the recovery source, not a shared localStorage match. A runtime generation fence invalidates transport responses and pending gameplay commands. Tab-local controller credentials are keyed by identity, verified membership and series. Identity preflight flushes Training checkpoints before authentication transitions; sign-out recovery is explicitly allowed to discard unconfirmed progress. Confirmation scope also includes membership and active series.

Account changes in a different browser tab invalidate the old tab's runtime and present a Refresh action rather than silently switching unsaved account state. The notification contains no account identifier or credential. Account-data and history requests carry an expected account ID, which the server compares with the authenticated cookie before processing; result requests use the same active-identity fence as lobby recovery. An unconfirmed Training checkpoint in a different tab cannot be transferred after the cookie changes.

Regression coverage includes controller cache partitioning, checkpoint preflight completion/failure, account request fences and a browser test for a second tab's authentication-change notification. The repository retirement audit rejects restored shared gameplay state and browser-native confirmation calls.
