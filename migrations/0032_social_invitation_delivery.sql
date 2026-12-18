-- Outgoing invitation lists are indexed by their authenticated sender.
-- Additive: existing invitation records and all admission triggers are preserved.
CREATE INDEX IF NOT EXISTS lobby_invitations_sender_pending_idx
  ON lobby_invitations(inviter_user_id,status,expires_at DESC)
  WHERE managed_lobby_id IS NOT NULL;
