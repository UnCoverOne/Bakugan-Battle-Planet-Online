CREATE VIEW lobby_invitation_accounts AS
SELECT u.id, COALESCE(p.allow_lobby_invites,1) AS accepts_invites
FROM users u LEFT JOIN social_preferences p ON p.user_id=u.id
WHERE NOT EXISTS (SELECT 1 FROM social_hidden_accounts h WHERE h.user_id=u.id)
  AND NOT EXISTS (SELECT 1 FROM account_bans b WHERE b.user_id=u.id);
UPDATE lobby_invitations SET status='cancelled',responded_at=CAST(strftime('%s','now') AS INTEGER)*1000
WHERE status='pending' AND (managed_lobby_id IS NULL OR inviter_membership_id IS NULL
  OR NOT EXISTS (SELECT 1 FROM lobby_invitation_accounts WHERE id=inviter_user_id)
  OR NOT EXISTS (SELECT 1 FROM lobby_invitation_accounts WHERE id=recipient_user_id AND accepts_invites=1));
DROP INDEX lobby_invitations_pending_pair_idx;
CREATE UNIQUE INDEX lobby_invitations_pending_membership_pair_idx
  ON lobby_invitations(managed_lobby_id,inviter_membership_id,recipient_user_id) WHERE status='pending';
CREATE TRIGGER lobby_invitation_policy_guard BEFORE INSERT ON lobby_invitations WHEN NEW.status='pending'
BEGIN
  SELECT CASE WHEN NEW.managed_lobby_id IS NULL OR NEW.inviter_membership_id IS NULL
    OR NOT EXISTS (SELECT 1 FROM lobby_invitation_accounts WHERE id=NEW.inviter_user_id)
    OR NOT EXISTS (SELECT 1 FROM lobby_invitation_accounts WHERE id=NEW.recipient_user_id AND accepts_invites=1)
    THEN RAISE(ABORT,'LOBBY_INVITE_POLICY') END;
END;
CREATE TRIGGER lobby_invitation_hidden AFTER INSERT ON social_hidden_accounts BEGIN
  UPDATE lobby_invitations SET status='cancelled',responded_at=NEW.updated_at
  WHERE status='pending' AND (inviter_user_id=NEW.user_id OR recipient_user_id=NEW.user_id);
END;
CREATE TRIGGER lobby_invitation_banned AFTER INSERT ON account_bans BEGIN
  UPDATE lobby_invitations SET status='cancelled',responded_at=NEW.banned_at
  WHERE status='pending' AND (inviter_user_id=NEW.user_id OR recipient_user_id=NEW.user_id);
END;
CREATE TRIGGER lobby_invitation_preferences_insert AFTER INSERT ON social_preferences WHEN NEW.allow_lobby_invites=0 BEGIN
  UPDATE lobby_invitations SET status='cancelled',responded_at=NEW.updated_at WHERE status='pending' AND recipient_user_id=NEW.user_id;
END;
CREATE TRIGGER lobby_invitation_preferences_update AFTER UPDATE OF allow_lobby_invites ON social_preferences
WHEN NEW.allow_lobby_invites=0 AND OLD.allow_lobby_invites<>0 BEGIN
  UPDATE lobby_invitations SET status='cancelled',responded_at=NEW.updated_at WHERE status='pending' AND recipient_user_id=NEW.user_id;
END;
