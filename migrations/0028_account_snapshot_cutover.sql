-- Only accounts without any entity rows can have authoritative snapshots.
-- Never overwrite a current account, resurrect a reset record, or drop the source.
CREATE TABLE account_snapshot_cutover (
  user_id TEXT PRIMARY KEY NOT NULL,
  data_json TEXT NOT NULL CHECK (
    json_valid(data_json) AND json_type(data_json, '$.profile') IS 'object'
    AND json_type(data_json, '$.settings') IS 'object'
    AND json_type(data_json, '$.decks') IS 'array'
    AND json_type(data_json, '$.history') IS 'array'
  ),
  updated_at INTEGER NOT NULL
);
INSERT INTO account_snapshot_cutover
SELECT user_id, data_json, updated_at FROM user_data s
WHERE NOT EXISTS (SELECT 1 FROM user_data_entities e WHERE e.user_id = s.user_id);

CREATE TABLE IF NOT EXISTS user_match_history_reset_ids (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL, reset_at INTEGER NOT NULL, PRIMARY KEY(user_id, event_id)
);
INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT user_id, 'profile', 'main', 1, json_set(data_json -> 'profile', '$.signedIn', json('false')), NULL, updated_at FROM account_snapshot_cutover;

INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT user_id, 'settings', 'main', 1, data_json -> 'settings', NULL, updated_at FROM account_snapshot_cutover;

INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT user_id, 'collection', 'main', 1, coalesce(data_json ->> 'collection','{}'), NULL, updated_at FROM account_snapshot_cutover;

INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT user_id, 'draft', 'main', 1, data_json ->> 'builderDeck',
  CASE WHEN data_json ->> 'builderDeck' IS NULL THEN '1970-01-01T00:00:00.000Z' END, updated_at
FROM account_snapshot_cutover;

INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT user_id, 'preferences', 'main', 1, json_object(
  'selectedDeckId', data_json ->> 'selectedDeckId',
  'format', data_json ->> 'format',
  'matchMode', data_json ->> 'matchMode',
  'lifetimeStats', json(data_json -> 'lifetimeStats'),
  'activeTrainingMatch', json(CASE WHEN NOT coalesce(data_json ->> 'online',0) THEN data_json -> 'match' END),
  'activeTrainingPlayerId', CASE WHEN NOT coalesce(data_json ->> 'online',0) THEN data_json ->> 'playerId' END,
  'completedTrainingMatchIds', json(coalesce(data_json ->> 'completedTrainingMatchIds','[]')),
  'updatedAt', data_json ->> 'updatedAt'
), NULL, updated_at FROM account_snapshot_cutover;

INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT s.user_id, 'deck', d.value ->> 'id', 1, d.value, NULL, s.updated_at
FROM account_snapshot_cutover s, json_each(s.data_json,'$.decks') d;

INSERT INTO user_data_entities (user_id, entity_type, entity_id, revision, data_json, deleted_at, updated_at)
SELECT s.user_id, 'deck', d.value ->> 'id', 1, NULL, d.value ->> 'deletedAt', s.updated_at
FROM account_snapshot_cutover s, json_each(s.data_json,'$.deletedDecks') d;

INSERT INTO user_match_history (user_id,event_id,data_json,occurred_at,created_at)
SELECT s.user_id, h.value ->> 'id', h.value, h.value ->> 'at', s.updated_at
FROM account_snapshot_cutover s, json_each(s.data_json,'$.history') h
WHERE NOT EXISTS (SELECT 1 FROM user_match_history_reset_ids r
  WHERE r.user_id=s.user_id AND r.event_id=h.value ->> 'id')
ON CONFLICT(user_id,event_id) DO NOTHING;
DROP TABLE account_snapshot_cutover;
