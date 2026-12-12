-- Immutable, participant-scoped terminal summaries. No live membership required.
CREATE TABLE lobby_terminal_results(
  series_id TEXT NOT NULL, membership_id TEXT NOT NULL, identity_key TEXT NOT NULL,
  player_id TEXT NOT NULL, result_json TEXT NOT NULL CHECK(json_valid(result_json)),
  PRIMARY KEY(series_id,membership_id)
);
CREATE INDEX lobby_terminal_result_identity ON lobby_terminal_results(identity_key,series_id);

DROP TRIGGER lobby_series_complete_guard;
CREATE TRIGGER lobby_series_complete_guard BEFORE UPDATE OF status ON lobby_series_bindings
WHEN OLD.status='active' AND NEW.status='completed'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM lobby_sessions l JOIN matches g ON g.code=NEW.match_code
    WHERE l.id=NEW.lobby_id AND l.current_series_id=NEW.id
      AND json_extract(g.state_json,'$.id')=NEW.id
      AND json_extract(g.state_json,'$.version')=NEW.final_version
      AND json_extract(g.state_json,'$.phase')='result'
      AND (json_type(g.state_json,'$.seriesEnd')='object' OR EXISTS (
        SELECT 1 FROM json_each(g.state_json,'$.series') score
        WHERE score.key=json_extract(g.state_json,'$.winner')
          AND score.value>=CASE json_extract(g.state_json,'$.format') WHEN 'bo3' THEN 2 WHEN 'bo1' THEN 1 ELSE 2147483647 END))
  ) THEN RAISE(ABORT,'LOBBY_SERIES_NOT_COMPLETE') END;
END;

CREATE TRIGGER lobby_terminal_online AFTER UPDATE OF status ON lobby_series_bindings
WHEN OLD.status='active' AND NEW.status='completed'
BEGIN
  INSERT OR IGNORE INTO lobby_terminal_results
  SELECT b.id,s.membership_id,m.identity_key,s.player_id,json_object('id',json_extract(g.state_json,'$.id'),'format',json_extract(g.state_json,'$.format'),'mode',l.mode,'rulesFormat',json_extract(g.state_json,'$.lobbyRulesFormat'),'meta',json_extract(g.state_json,'$.lobbyMeta'),'series',json_extract(g.state_json,'$.series'),'winner',json_extract(g.state_json,'$.winner'),'reason',json_extract(g.state_json,'$.resultReason'),'seriesEnd',json_extract(g.state_json,'$.seriesEnd'),'games',json_extract(g.state_json,'$.completedGames'),'settlement',json_extract(g.state_json,'$.ranked.settlement'),'rounds',(SELECT COUNT(*) FROM json_each(g.state_json,'$.log') WHERE json_extract(value,'$.message') GLOB 'Turn [0-9]* began.*'),'players',json((SELECT json_group_array(json_object('id',json_extract(p.value,'$.id'),'name',json_extract(p.value,'$.name'),'faction',json_extract(p.value,'$.faction'),'userId',(SELECT a.user_id FROM match_seat_accounts a WHERE a.code=b.match_code AND a.player_id=json_extract(p.value,'$.id')))) FROM json_each(g.state_json,'$.players') p)))
  FROM lobby_series_bindings b JOIN matches g ON g.code=b.match_code JOIN lobby_sessions l ON l.id=b.lobby_id
  JOIN lobby_series_seats s ON s.series_id=b.id JOIN lobby_memberships m ON m.id=s.membership_id WHERE b.id=NEW.id;
END;

CREATE TRIGGER lobby_terminal_training AFTER UPDATE OF status ON lobby_training_series
WHEN OLD.status='active' AND NEW.status IN ('completed','abandoned')
BEGIN
  INSERT OR IGNORE INTO lobby_terminal_results VALUES(NEW.id,NEW.membership_id,NEW.identity_key,NEW.membership_id,
  json_object('id',json_extract(NEW.state_json,'$.id'),'format',json_extract(NEW.state_json,'$.format'),'mode','training','rulesFormat',json_extract(NEW.state_json,'$.lobbyRulesFormat'),'meta',json_extract(NEW.state_json,'$.lobbyMeta'),'series',json_extract(NEW.state_json,'$.series'),'winner',json_extract(NEW.state_json,'$.winner'),'reason',json_extract(NEW.state_json,'$.resultReason'),'seriesEnd',CASE WHEN NEW.status='abandoned' THEN json_object('outcome','abandoned','reason','Training series abandoned') ELSE json_extract(NEW.state_json,'$.seriesEnd') END,'games',json_extract(NEW.state_json,'$.completedGames'),'settlement',json_extract(NEW.state_json,'$.ranked.settlement'),'rounds',(SELECT COUNT(*) FROM json_each(NEW.state_json,'$.log') WHERE json_extract(value,'$.message') GLOB 'Turn [0-9]* began.*'),'players',json((SELECT json_group_array(json_object('id',json_extract(p.value,'$.id'),'name',json_extract(p.value,'$.name'),'faction',json_extract(p.value,'$.faction'))) FROM json_each(NEW.state_json,'$.players') p))));
END;

-- Resolve a Training series before the membership departure can close its lobby.
DROP TRIGGER lobby_training_departed;
CREATE TRIGGER lobby_training_departed BEFORE UPDATE OF left_at ON lobby_memberships
WHEN OLD.left_at IS NULL AND NEW.left_at IS NOT NULL
BEGIN
  UPDATE lobby_training_series SET status='abandoned',ended_at=NEW.left_at
    WHERE membership_id=NEW.id AND status='active';
END;
CREATE TRIGGER lobby_no_close_active_series BEFORE UPDATE OF closed_at ON lobby_sessions
WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL AND NEW.current_series_id IS NOT NULL
BEGIN SELECT RAISE(ABORT,'LOBBY_ACTIVE_SERIES'); END;

-- Backfill retained completed online snapshots and completed/abandoned Training.
INSERT OR IGNORE INTO lobby_terminal_results
SELECT b.id,s.membership_id,m.identity_key,s.player_id,json_object('id',json_extract(g.state_json,'$.id'),'format',json_extract(g.state_json,'$.format'),'mode',l.mode,'rulesFormat',json_extract(g.state_json,'$.lobbyRulesFormat'),'meta',json_extract(g.state_json,'$.lobbyMeta'),'series',json_extract(g.state_json,'$.series'),'winner',json_extract(g.state_json,'$.winner'),'reason',json_extract(g.state_json,'$.resultReason'),'seriesEnd',json_extract(g.state_json,'$.seriesEnd'),'games',json_extract(g.state_json,'$.completedGames'),'settlement',json_extract(g.state_json,'$.ranked.settlement'),'rounds',(SELECT COUNT(*) FROM json_each(g.state_json,'$.log') WHERE json_extract(value,'$.message') GLOB 'Turn [0-9]* began.*'),'players',json((SELECT json_group_array(json_object('id',json_extract(p.value,'$.id'),'name',json_extract(p.value,'$.name'),'faction',json_extract(p.value,'$.faction'),'userId',(SELECT a.user_id FROM match_seat_accounts a WHERE a.code=b.match_code AND a.player_id=json_extract(p.value,'$.id')))) FROM json_each(g.state_json,'$.players') p)))
FROM lobby_series_bindings b JOIN matches g ON g.code=b.match_code JOIN lobby_sessions l ON l.id=b.lobby_id
JOIN lobby_series_seats s ON s.series_id=b.id JOIN lobby_memberships m ON m.id=s.membership_id WHERE b.status='completed';
INSERT OR IGNORE INTO lobby_terminal_results
SELECT t.id,t.membership_id,t.identity_key,t.membership_id,json_object('id',json_extract(t.state_json,'$.id'),'format',json_extract(t.state_json,'$.format'),'mode','training','rulesFormat',json_extract(t.state_json,'$.lobbyRulesFormat'),'meta',json_extract(t.state_json,'$.lobbyMeta'),'series',json_extract(t.state_json,'$.series'),'winner',json_extract(t.state_json,'$.winner'),'reason',json_extract(t.state_json,'$.resultReason'),'seriesEnd',CASE WHEN t.status='abandoned' THEN json_object('outcome','abandoned','reason','Training series abandoned') ELSE json_extract(t.state_json,'$.seriesEnd') END,'games',json_extract(t.state_json,'$.completedGames'),'settlement',json_extract(t.state_json,'$.ranked.settlement'),'rounds',(SELECT COUNT(*) FROM json_each(t.state_json,'$.log') WHERE json_extract(value,'$.message') GLOB 'Turn [0-9]* began.*'),'players',json((SELECT json_group_array(json_object('id',json_extract(p.value,'$.id'),'name',json_extract(p.value,'$.name'),'faction',json_extract(p.value,'$.faction'))) FROM json_each(t.state_json,'$.players') p)))
FROM lobby_training_series t WHERE t.status IN ('completed','abandoned');

-- Account deletion also removes that account's participant result access.
CREATE TRIGGER lobby_terminal_result_account_deleted AFTER DELETE ON users
BEGIN DELETE FROM lobby_terminal_results WHERE identity_key='account:'||OLD.id; END;
