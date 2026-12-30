-- Rename the seasonal identifier for unstarted lobbies only. Active series
-- and replay snapshots retain their historical wire representation.
UPDATE lobby_sessions
SET configuration_json=json_set(configuration_json,'$.meta','battle-planet'), version=version+1
WHERE current_series_id IS NULL AND closed_at IS NULL
  AND json_extract(configuration_json,'$.meta')='battle-brawlers';
