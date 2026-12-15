# Database Schema

Reference guide for the book club database. Updated when migrations are added.

## Enums

| Name | Values |
|------|--------|
| `meeting_frequency` | MINUTES, DAILY, WEEKLY, BIWEEKLY, MONTHLY, MONTHLY_WEEKDAY |
| `chapter_member_role` | ADMIN, MEMBER |
| `meeting_status` | SCHEDULED, ACTIVE, COMPLETED, CANCELLED |
| `topic_status` | PENDING, SELECTED, DISCUSSED |
| `topic_type` | PERSONAL, WHEEL, DISCUSSION |

---

## Tables

### `users`
Supabase Auth profiles. Only the user ID is known server-side; profile data is encrypted.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | Supabase Auth UID |
| `key_derivation_salt` | TEXT | - | Random salt for Argon2id key derivation |
| `encrypted_blob` | BYTEA | - | Encrypted profile (name, avatar, etc.) |
| `nonce` | BYTEA | - | AES-GCM nonce |
| `themes_encrypted_blob` | BYTEA | - | The user's personal topic themes, `{themes: [{id, name}]}`, encrypted with the `userKey`. A separate blob so saving the profile and editing themes can't overwrite each other |
| `themes_nonce` | BYTEA | - | AES-GCM nonce for `themes_encrypted_blob` |

---

### `chapters`
Book clubs. Name/description/createdAt are encrypted. `is_public` controls discoverability.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `creator_id` | TEXT | NOT NULL, FK → users(id) | - |
| `is_public` | BOOLEAN | NOT NULL, DEFAULT false | - |
| `encrypted_blob` | BYTEA | - | Encrypted name, description, createdAt |
| `nonce` | BYTEA | - | AES-GCM nonce |

**Indexes**: chapter_id (meeting, topics, themes, recurring_rules)

---

### `chapter_members`
Membership records. Each member has their own userKey-wrapped copy of the chapter's symmetric key. Name and joinedAt are encrypted.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `user_id` | TEXT | NOT NULL, FK → users(id) | - |
| `chapter_id` | TEXT | NOT NULL, FK → chapters(id) | - |
| `role` | chapter_member_role | NOT NULL, DEFAULT 'MEMBER' | ADMIN or MEMBER |
| `encrypted_chapter_key` | BYTEA | - | Chapter key wrapped with the member's `userKey` |
| `key_nonce` | BYTEA | - | AES-GCM nonce |
| `encrypted_blob` | BYTEA | -	| Encrypted name, joinedAt, etc. |
| `nonce` | BYTEA | - | AES-GCM nonce |

**Unique**: (user_id, chapter_id)

**Indexes**: chapter_id, user_id

---

### `chapter_invitations`
Pending invites for members who don't have an account yet — rows are hard-deleted on accept, reject, or expiry rather than status-flagged. Link-only — anyone holding the token can accept. See `documentation/Invite-Plan.md` for the full flow.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `chapter_id` | TEXT | NOT NULL, FK → chapters(id) | - |
| `inviter_id` | TEXT | NOT NULL, FK → users(id) | - |
| `invite_token` | TEXT | NOT NULL, UNIQUE | Opaque token in the accept-invite URL |
| `encrypted_chapter_key` | BYTEA | NOT NULL | Chapter key wrapped with a one-time secret (not a public key) |
| `key_nonce` | BYTEA | NOT NULL | AES-GCM nonce |
| `inviter_name` | TEXT | NOT NULL, DEFAULT '' | Inviter's display name shown to the invitee |
| `expires_at` | TIMESTAMPTZ | NOT NULL | - |

---

### `meetings`
Scheduled book club meetings. Metadata (date, duration, status) is plaintext; content is encrypted.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `chapter_id` | TEXT | NOT NULL, FK → chapters(id) | - |
| `scheduled_at` | TIMESTAMPTZ | NOT NULL | - |
| `duration` | INTEGER | NOT NULL, DEFAULT 60 | Minutes |
| `status` | meeting_status | NOT NULL, DEFAULT 'SCHEDULED' | SCHEDULED, ACTIVE, COMPLETED, CANCELLED |
| `recurring_group_id` | TEXT | FK → recurring_rules(id), ON DELETE SET NULL | - |
| `location_encrypted_blob` | BYTEA | - | Encrypted `{videoCallLink, physicalAddress}` — copied forward on recurring meetings |
| `location_nonce` | BYTEA | - | AES-GCM nonce for `location_encrypted_blob` |

**Indexes**: chapter_id, scheduled_at

---

### `recurring_rules`
Recurrence patterns for meeting series.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `chapter_id` | TEXT | NOT NULL, FK → chapters(id) | - |
| `frequency` | meeting_frequency | NOT NULL | MINUTES, DAILY, WEEKLY, BIWEEKLY, MONTHLY, MONTHLY_WEEKDAY |
| `interval` | INTEGER | NOT NULL, DEFAULT 1 | Every N units (e.g., every 2 weeks) |
| `start_date` | TIMESTAMPTZ | NOT NULL | First occurrence |
| `end_date` | TIMESTAMPTZ | - | NULL = indefinite |
| `duration` | INTEGER | NOT NULL, DEFAULT 60 | Minutes per meeting |
| `created_at` | TIMESTAMPTZ | NOT NULL, DEFAULT now() | - |

**Indexes**: chapter_id

---

### `topics`
Topics come in three types (`type`):

- **`PERSONAL`**: a user's own idea. Belongs to no chapter or meeting (`chapter_id` and `meeting_id` are NULL) and is encrypted with that user's `userKey`, so only they can read it. Its themes are ids into the user's personal theme list (`users.themes_encrypted_blob`), kept inside the blob rather than in `topic_themes`.
- **`WHEEL`**: submitted to a meeting and shown on its spin wheel. Encrypted with the chapter key. Any chapter member can edit it or change its status; only its owner can delete it.
- **`DISCUSSION`**: added during a meeting and never shown on the wheel. Encrypted with the chapter key. Any chapter member can edit or delete it.

Sending a personal topic to a meeting creates a new, independent `WHEEL` topic; nothing links the copy back to the original. A `CHECK` constraint keeps the scope valid: `PERSONAL` requires an owner and no chapter/meeting, the other types require both a chapter and a meeting.

`owner_id` stays plaintext because the server needs it for permission checks. It is NULL on topics created before owners were recorded and on shared topics whose author's account was deleted (the topics are kept); any chapter member can delete those. A user's `PERSONAL` topics are deleted along with their account, since nobody else could ever read them. Content (including createdAt) is encrypted; `status` is plaintext for real-time sync and only applies to `WHEEL` topics.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `type` | topic_type | NOT NULL, DEFAULT 'WHEEL' | PERSONAL, WHEEL, DISCUSSION |
| `owner_id` | TEXT | FK → users(id), ON DELETE SET NULL | The user who created the topic. A trigger deletes a user's `PERSONAL` topics before the account is removed |
| `meeting_id` | TEXT | FK → meetings(id), ON DELETE CASCADE | NULL for `PERSONAL` |
| `chapter_id` | TEXT | FK → chapters(id), ON DELETE CASCADE | Chapter access control. NULL for `PERSONAL` |
| `status` | topic_status | NOT NULL, DEFAULT 'PENDING' | PENDING, SELECTED, DISCUSSED |
| `encrypted_blob` | BYTEA | - | Encrypted title, description, url, createdAt (and `themeIds` for personal topics). `userKey` for `PERSONAL`, chapter key otherwise |
| `nonce` | BYTEA | - | AES-GCM nonce |

**Indexes**: chapter_id, meeting_id, status, owner_id, type

---

### `themes`
Chapter-scoped tags for organizing topics. Content (including createdAt) is encrypted so the server can't read theme names.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `chapter_id` | TEXT | NOT NULL, FK → chapters(id) | - |
| `encrypted_blob` | BYTEA | - | Encrypted theme name, createdAt |
| `nonce` | BYTEA | - | AES-GCM nonce |

**Indexes**: chapter_id

---

### `topic_themes`
Many-to-many join table between topics and themes.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | TEXT | PRIMARY KEY | - |
| `topic_id` | TEXT | NOT NULL, FK → topics(id) | - |
| `theme_id` | TEXT | NOT NULL, FK → themes(id) | - |

**Unique**: (topic_id, theme_id)

**Indexes**: topic_id, theme_id

---

## E2EE Overview

- **User key derivation**: a single `userKey` derived client-side from password + `users.key_derivation_salt` using Argon2id
- **Content encryption**: AES-256-GCM for encrypted data blobs (`encrypted_blob` + `nonce` pairs)
- **Key distribution**: chapter keys are wrapped per-member with that member's `userKey` and stored in `chapter_members.encrypted_chapter_key` + `key_nonce`
- **Invites**: invites carry a one-time-secret-wrapped chapter key; the secret is put in the URL hash fragment and never sent to the server. On accept, the client unwraps with the secret and re-wraps with the invitee's `userKey`
- **Server visibility**: only plaintext metadata (IDs, timestamps, enum/status values, inviter name, and wrapped key ciphertext) is visible server-side

---

## RLS Overview

- Row Level Security is enabled on all application tables via `007_enable_rls.sql`
- Backend requests use the Supabase service role key, which bypasses RLS
- RLS remains useful as defense in depth against accidental/direct client access to PostgREST

---

## Migration History

- `001_init.sql` — Full schema, consolidated from the original 18-migration history now that there's no production data to preserve incrementally. Reflects the current E2EE design directly: symmetric userKey-wrapped chapter keys (no X25519/public keys), link-only hard-deleted invites, timestamps moved into encrypted blobs where the server has no functional need for them, and the meeting location/recurring-rules features.