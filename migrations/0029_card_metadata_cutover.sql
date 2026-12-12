-- Keep complete originals outside the live admin resource namespace for review.
CREATE TABLE card_override_archive (
  resource_id TEXT PRIMARY KEY NOT NULL,
  data_json TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);
INSERT INTO card_override_archive
SELECT resource_id, data_json, enabled, updated_by, updated_at
FROM admin_resources AS a
WHERE resource_type = 'card' AND CASE
  WHEN NOT json_valid(data_json) THEN 1
  WHEN json_type(data_json) <> 'object' THEN 1
  ELSE EXISTS (SELECT 1 FROM json_each(a.data_json) WHERE key NOT IN ('art','source','hasProvidedScan'))
END;

-- Preserve JSON booleans. The application still validates paths, lengths and types.
UPDATE admin_resources
SET data_json = CASE
  WHEN NOT json_valid(data_json) THEN '{}'
  WHEN json_type(data_json) <> 'object' THEN '{}'
  ELSE json_patch('{}',json_object(
    'art',json(data_json -> 'art'),
    'source',json(data_json -> 'source'),
    'hasProvidedScan',json(data_json -> 'hasProvidedScan')
  ))
END
WHERE resource_type='card' AND resource_id IN (SELECT resource_id FROM card_override_archive);
