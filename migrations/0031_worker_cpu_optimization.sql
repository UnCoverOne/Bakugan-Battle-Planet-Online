CREATE TABLE IF NOT EXISTS user_data_entities (user_id TEXT NOT NULL, entity_type TEXT NOT NULL CHECK (entity_type IN ('profile', 'settings', 'preferences', 'collection', 'deck', 'draft')), entity_id TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, data_json TEXT, deleted_at TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, entity_type, entity_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS user_data_entities_user_updated_idx ON user_data_entities(user_id, updated_at);
CREATE TABLE IF NOT EXISTS user_match_history (user_id TEXT NOT NULL, event_id TEXT NOT NULL, data_json TEXT NOT NULL, occurred_at TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, event_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS user_match_history_user_occurred_idx ON user_match_history(user_id, occurred_at DESC);
CREATE TABLE IF NOT EXISTS account_data_reset_versions (user_id TEXT PRIMARY KEY NOT NULL, version INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS user_match_history_reset_ids (user_id TEXT NOT NULL, event_id TEXT NOT NULL, reset_at INTEGER NOT NULL, PRIMARY KEY (user_id, event_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS ranked_ratings (user_id TEXT PRIMARY KEY NOT NULL, bp INTEGER NOT NULL DEFAULT 1000, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, last_achieved_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
-- Revision cursors avoid rereading unchanged archives and public directory data.
CREATE INDEX IF NOT EXISTS lobby_memberships_expiry_active_idx ON lobby_memberships(expires_at) WHERE left_at IS NULL;
CREATE TABLE account_history_revisions (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, revision INTEGER NOT NULL);
CREATE TABLE account_history_changes (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, event_id TEXT NOT NULL, revision INTEGER NOT NULL, deleted INTEGER NOT NULL, PRIMARY KEY(user_id,event_id));
CREATE INDEX account_history_changes_revision_idx ON account_history_changes(user_id,revision);
INSERT INTO account_history_revisions SELECT DISTINCT user_id,1 FROM user_match_history;
INSERT INTO account_history_changes SELECT user_id,event_id,1,0 FROM user_match_history;
CREATE TRIGGER history_changes_insert AFTER INSERT ON user_match_history BEGIN
 INSERT INTO account_history_revisions(user_id,revision) VALUES(NEW.user_id,1) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_history_changes(user_id,event_id,revision,deleted) SELECT NEW.user_id,NEW.event_id,revision,0 FROM account_history_revisions WHERE user_id=NEW.user_id
 ON CONFLICT(user_id,event_id) DO UPDATE SET revision=excluded.revision,deleted=excluded.deleted;
END;
CREATE TRIGGER history_changes_update AFTER UPDATE ON user_match_history BEGIN
 INSERT INTO account_history_revisions(user_id,revision) VALUES(NEW.user_id,1) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_history_changes(user_id,event_id,revision,deleted) SELECT NEW.user_id,NEW.event_id,revision,0 FROM account_history_revisions WHERE user_id=NEW.user_id
 ON CONFLICT(user_id,event_id) DO UPDATE SET revision=excluded.revision,deleted=excluded.deleted;
END;
CREATE TRIGGER history_changes_delete AFTER DELETE ON user_match_history WHEN EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id) BEGIN
 INSERT INTO account_history_revisions(user_id,revision) VALUES(OLD.user_id,1) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1;
 INSERT INTO account_history_changes(user_id,event_id,revision,deleted) SELECT OLD.user_id,OLD.event_id,revision,1 FROM account_history_revisions WHERE user_id=OLD.user_id
 ON CONFLICT(user_id,event_id) DO UPDATE SET revision=excluded.revision,deleted=excluded.deleted;
END;
CREATE TABLE public_directory_revision (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
INSERT INTO public_directory_revision VALUES(1,1);
CREATE TRIGGER directory_users_insert AFTER INSERT ON users BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_users_update AFTER UPDATE ON users BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_users_delete AFTER DELETE ON users BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_user_data_entities_insert AFTER INSERT ON user_data_entities WHEN NEW.entity_type IN ('profile','deck') BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_user_data_entities_update AFTER UPDATE ON user_data_entities WHEN NEW.entity_type IN ('profile','deck') BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_user_data_entities_delete AFTER DELETE ON user_data_entities WHEN OLD.entity_type IN ('profile','deck') BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_ranked_ratings_insert AFTER INSERT ON ranked_ratings BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_ranked_ratings_update AFTER UPDATE ON ranked_ratings BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_ranked_ratings_delete AFTER DELETE ON ranked_ratings BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_account_match_stats_insert AFTER INSERT ON account_match_stats BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_account_match_stats_update AFTER UPDATE ON account_match_stats BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_account_match_stats_delete AFTER DELETE ON account_match_stats BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_account_bans_insert AFTER INSERT ON account_bans BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_account_bans_update AFTER UPDATE ON account_bans BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_account_bans_delete AFTER DELETE ON account_bans BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_social_hidden_accounts_insert AFTER INSERT ON social_hidden_accounts BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_social_hidden_accounts_update AFTER UPDATE ON social_hidden_accounts BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_social_hidden_accounts_delete AFTER DELETE ON social_hidden_accounts BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_admin_resources_insert AFTER INSERT ON admin_resources BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_admin_resources_update AFTER UPDATE ON admin_resources BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_admin_resources_delete AFTER DELETE ON admin_resources BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_social_relationships_insert AFTER INSERT ON social_relationships BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_social_relationships_update AFTER UPDATE ON social_relationships BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER directory_social_relationships_delete AFTER DELETE ON social_relationships BEGIN UPDATE public_directory_revision SET revision=revision+1 WHERE id=1; END;
