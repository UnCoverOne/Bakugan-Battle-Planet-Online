-- Allow the existing authenticated training membership to write notes.
DROP TRIGGER lobby_chat_user_guard;
CREATE TRIGGER lobby_chat_user_guard BEFORE INSERT ON lobby_chat_messages
WHEN NEW.kind='chat'
BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM lobby_memberships m JOIN lobby_sessions l ON l.id=m.lobby_id
    WHERE m.id=NEW.membership_id AND m.lobby_id=NEW.lobby_id AND m.left_at IS NULL
      AND m.expires_at>NEW.created_at AND l.closed_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM lobby_series_departures d WHERE d.series_id=l.current_series_id AND d.membership_id=m.id))
    THEN RAISE(ABORT,'LOBBY_CHAT_FORBIDDEN') END;
  SELECT CASE WHEN (SELECT COUNT(*) FROM lobby_chat_messages WHERE membership_id=NEW.membership_id
    AND kind='chat' AND created_at>NEW.created_at-60000)>=12 THEN RAISE(ABORT,'LOBBY_CHAT_RATE_LIMIT') END;
END;
