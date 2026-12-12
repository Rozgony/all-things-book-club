-- ============================================================
-- TOPIC TYPES
-- topics now come in three kinds, distinguished by `type`:
--   PERSONAL   - a user's own idea. Belongs to no chapter or meeting and is
--                encrypted with that user's userKey, so only they can read it.
--   WHEEL      - a topic submitted to a meeting; shown on the spin wheel.
--                Encrypted with the chapter key.
--   DISCUSSION - a topic added during a meeting; not shown on the wheel.
--                Encrypted with the chapter key.
-- owner_id is the user who created the topic. It stays plaintext because the
-- server needs it for permission checks. It is NULL on topics created before
-- this migration (whose author was never recorded) and on shared topics whose
-- author's account was later deleted: those topics are kept, not deleted.
-- ============================================================

CREATE TYPE topic_type AS ENUM ('PERSONAL', 'WHEEL', 'DISCUSSION');

ALTER TABLE topics
    ADD COLUMN type     topic_type NOT NULL DEFAULT 'WHEEL',
    ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    ALTER COLUMN chapter_id DROP NOT NULL;

ALTER TABLE topics ADD CONSTRAINT topics_scope_check CHECK (
    (type = 'PERSONAL' AND owner_id IS NOT NULL AND chapter_id IS NULL AND meeting_id IS NULL)
    OR
    (type <> 'PERSONAL' AND chapter_id IS NOT NULL AND meeting_id IS NOT NULL)
);

-- A PERSONAL topic is encrypted with its owner's userKey, so once the owner is
-- gone nobody can ever read it. Delete them with the account. This runs before
-- the foreign key's SET NULL, which would otherwise violate the check above.
CREATE FUNCTION delete_personal_topics() RETURNS trigger AS $$
BEGIN
    DELETE FROM topics WHERE owner_id = OLD.id AND type = 'PERSONAL';
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_delete_personal_topics
    BEFORE DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION delete_personal_topics();

CREATE INDEX ON topics(owner_id);
CREATE INDEX ON topics(type);

-- ============================================================
-- PERSONAL THEMES
-- The list of tags a user applies to their PERSONAL topics, encrypted with
-- their userKey. Kept in its own blob (not the profile blob) so saving the
-- profile and editing the theme list can't overwrite each other, the same
-- way meetings keep their location in a separate blob.
-- ============================================================

ALTER TABLE users
    ADD COLUMN themes_encrypted_blob BYTEA,     -- encrypted {themes: [{id, name}]}
    ADD COLUMN themes_nonce          BYTEA;

-- ============================================================
-- DISCUSSION NOTES REMOVED
-- The single per-meeting notes blob is replaced by DISCUSSION topics.
-- Existing notes are intentionally dropped, not migrated.
-- ============================================================

ALTER TABLE meetings
    DROP COLUMN encrypted_blob,
    DROP COLUMN nonce;
