# Social notifications

Incoming direct messages, friend requests and open lobby invitations are emitted from confirmed inbox/snapshot changes. The initial account snapshot establishes a baseline without replaying older alerts. Notification cards are capped at three visible entries and 24 waiting entries; the underlying inbox always remains authoritative. Events are not surfaced during matches, testing or replays. Clicking opens Social at the target, never automatically accepts a request.

The notification audio bus is independent of UI and game sounds. Like the existing mixer, it respects autoplay unlock, page visibility and master mute. Multiple events arriving in one refresh share one cue; concurrent notification voices are replaced rather than overlapped.

## Selected production assets

The approved Pixabay source pages returned HTTP 403 from the implementation environment. Until the source MP3s can be supplied, the mixer uses original short procedural placeholder cues, not copies of these recordings.

- Message: Universfield, Soft Notification — https://pixabay.com/sound-effects/film-special-effects-soft-notification-131438/
- Invitation: Universfield, Soft Notification — https://pixabay.com/sound-effects/film-special-effects-soft-notification-146623/
- Friend request: Universfield, Success Notification — https://pixabay.com/sound-effects/film-special-effects-success-notification-132473/

Set the corresponding local URLs in notificationSounds.ts after adding the approved compressed audio assets to public/assets/audio/notifications. Samples are loaded into the existing Web Audio graph; missing or failed samples fall back to the procedural cue. No external URL is requested by the client.
