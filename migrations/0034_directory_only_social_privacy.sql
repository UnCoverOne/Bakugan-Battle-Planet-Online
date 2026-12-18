-- Social visibility is discovery-only. Keep restrictions on banned accounts
-- and recipients who have disabled invitations, but never revoke invitations
-- merely because either participant is hidden from the player directory.
DROP TRIGGER lobby_invitation_hidden;
DROP VIEW lobby_invitation_accounts;
CREATE VIEW lobby_invitation_accounts AS
SELECT u.id, COALESCE(p.allow_lobby_invites,1) AS accepts_invites
FROM users u LEFT JOIN social_preferences p ON p.user_id=u.id
WHERE NOT EXISTS (SELECT 1 FROM account_bans b WHERE b.user_id=u.id);
-- Previously cancelled rows remain terminal; their cancellation cause cannot
-- be reliably distinguished from a deliberate cancellation or lobby departure.
