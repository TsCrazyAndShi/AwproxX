'use strict';
/**
 * One schema for SQLite, PostgreSQL and MySQL/MariaDB. Rules that keep it portable:
 *  - ID for every id, and for any text that is a key or in an index (at most 255 characters); TEXT for all other text.
 *    The drivers turn both into what their server needs (`ddl` in sqlite.js, postgres.js and mysql.js).
 *  - FOREIGN KEY on a line of its own: MySQL 8 ignores one written behind a column, without a word.
 *  - ids made by the app, BIGINT millisecond timestamps, INTEGER 0/1 booleans, JSON as TEXT, lowercase shadow columns
 *    for case-insensitive uniqueness.
 *  - MySQL saves every CREATE and ALTER by itself, so a migration that was cut short runs again from its first statement.
 */
const MIGRATIONS = [
  {
    version: 1,
    name: 'accounts',
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id ID PRIMARY KEY,
        username TEXT NOT NULL,
        username_lc ID NOT NULL UNIQUE,
        email TEXT,
        email_lc ID UNIQUE,
        password_hash TEXT,
        is_guest INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL DEFAULT 'user',
        display_name TEXT NOT NULL,
        bio TEXT NOT NULL DEFAULT '',
        avatar_color INTEGER NOT NULL DEFAULT 0,
        avatar_file TEXT,
        status TEXT NOT NULL DEFAULT 'online',
        created_at BIGINT NOT NULL,
        last_seen_at BIGINT NOT NULL DEFAULT 0,
        expires_at BIGINT NOT NULL DEFAULT 0,
        failed_logins INTEGER NOT NULL DEFAULT 0,
        locked_until BIGINT NOT NULL DEFAULT 0,
        banned_until BIGINT NOT NULL DEFAULT 0,
        ban_reason TEXT NOT NULL DEFAULT '',
        cloud_banned_until BIGINT NOT NULL DEFAULT 0,
        settings_json TEXT NOT NULL DEFAULT '{}',
        settings_updated_at BIGINT NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        id ID PRIMARY KEY,
        user_id ID NOT NULL,
        created_at BIGINT NOT NULL,
        last_seen_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)',
      'CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)',
      `CREATE TABLE IF NOT EXISTS password_resets (
        id ID PRIMARY KEY,
        user_id ID NOT NULL,
        expires_at BIGINT NOT NULL,
        used_at BIGINT NOT NULL DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      'CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id)',
    ],
  },
  {
    version: 2,
    name: 'chat',
    statements: [
      `CREATE TABLE IF NOT EXISTS conversations (
        id ID PRIMARY KEY,
        type TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        dm_key ID UNIQUE,
        created_by ID,
        created_at BIGINT NOT NULL,
        last_message_at BIGINT NOT NULL DEFAULT 0,
        perms_json TEXT NOT NULL DEFAULT '{}'
      )`,
      `CREATE TABLE IF NOT EXISTS members (
        conversation_id ID NOT NULL,
        user_id ID NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        muted INTEGER NOT NULL DEFAULT 0,
        joined_at BIGINT NOT NULL,
        last_read_id ID NOT NULL DEFAULT '',
        last_read_at BIGINT NOT NULL DEFAULT 0,
        PRIMARY KEY (conversation_id, user_id),
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      'CREATE INDEX IF NOT EXISTS idx_members_user ON members(user_id)',
      `CREATE TABLE IF NOT EXISTS attachments (
        id ID PRIMARY KEY,
        owner_id ID NOT NULL,
        conversation_id ID NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size BIGINT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'file',
        duration_ms INTEGER NOT NULL DEFAULT 0,
        path TEXT NOT NULL,
        sha256 TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS idx_attachments_conv ON attachments(conversation_id)',
      `CREATE TABLE IF NOT EXISTS messages (
        id ID PRIMARY KEY,
        conversation_id ID NOT NULL,
        sender_id ID,
        type TEXT NOT NULL DEFAULT 'text',
        body TEXT NOT NULL DEFAULT '',
        attachment_id ID,
        reply_to ID,
        created_at BIGINT NOT NULL,
        edited_at BIGINT NOT NULL DEFAULT 0,
        deleted_at BIGINT NOT NULL DEFAULT 0,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      )`,
      'CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id)',
      `CREATE TABLE IF NOT EXISTS blocks (
        blocker_id ID NOT NULL,
        blocked_id ID NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (blocker_id, blocked_id),
        FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS reports (
        id ID PRIMARY KEY,
        reporter_id ID NOT NULL,
        target_user_id ID,
        conversation_id ID,
        message_id ID,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        snapshot TEXT NOT NULL DEFAULT '',
        status ID NOT NULL DEFAULT 'open',
        created_at BIGINT NOT NULL,
        resolved_by ID,
        resolved_at BIGINT NOT NULL DEFAULT 0,
        resolution TEXT NOT NULL DEFAULT ''
      )`,
      'CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at)',
    ],
  },
  {
    version: 3,
    name: 'updates',
    statements: [
      `CREATE TABLE IF NOT EXISTS updates (
        id ID PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'improvement',
        version TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0,
        author_id ID,
        author_name TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL DEFAULT 0
      )`,
      'CREATE INDEX IF NOT EXISTS idx_updates_created ON updates(pinned, created_at)',
    ],
  },
  {
    version: 4,
    name: 'user_data',
    statements: [
      `CREATE TABLE IF NOT EXISTS user_data (
        user_id ID NOT NULL,
        key ID NOT NULL,
        value TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, key),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
    ],
  },
  {
    version: 5,
    name: 'staff_tools',
    statements: [
      `CREATE TABLE IF NOT EXISTS home_messages (
        id ID PRIMARY KEY,
        body TEXT NOT NULL DEFAULT '',
        image_file TEXT,
        image_type TEXT,
        author_id ID,
        author_name TEXT NOT NULL,
        author_role TEXT NOT NULL,
        created_at BIGINT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS audit_log (
        id ID PRIMARY KEY,
        actor_id ID,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        created_at BIGINT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)',
      `CREATE TABLE IF NOT EXISTS site_settings (
        key ID PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        updated_by TEXT NOT NULL DEFAULT ''
      )`,
      `CREATE TABLE IF NOT EXISTS user_warnings (
        id ID PRIMARY KEY,
        user_id ID NOT NULL,
        body TEXT NOT NULL,
        author_id ID,
        author_name TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        seen_at BIGINT NOT NULL DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      'CREATE INDEX IF NOT EXISTS idx_warnings_user ON user_warnings(user_id, seen_at)',
      `CREATE TABLE IF NOT EXISTS staff_notes (
        id ID PRIMARY KEY,
        user_id ID NOT NULL,
        body TEXT NOT NULL,
        author_id ID,
        author_name TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      'CREATE INDEX IF NOT EXISTS idx_notes_user ON staff_notes(user_id, created_at)',
      'ALTER TABLE users ADD COLUMN muted_until BIGINT NOT NULL DEFAULT 0',
    ],
  },
  {
    version: 6,
    name: 'settings_sync',
    // Settings now follow the account like the other synced data (server/sync.js): bring over what accounts saved before.
    statements: [
      `INSERT INTO user_data (user_id, key, value, size, updated_at)
        SELECT id, 'settings', settings_json, LENGTH(settings_json), settings_updated_at FROM users
        WHERE is_guest = 0 AND settings_updated_at > 0 AND settings_json <> '{}'`,
    ],
  },
  {
    version: 7,
    name: 'og_tag',
    // The OG tag (server/roles.js): accounts made while the app version is 1.0.0 - 1.1.0. Every account so far was made under 1.0.0.
    statements: [
      'ALTER TABLE users ADD COLUMN og INTEGER NOT NULL DEFAULT 0',
      'UPDATE users SET og = 1',
    ],
  },
  {
    version: 8,
    name: 'user_tags',
    // Custom name tags (server/user-tags.js): the ids of the owner's tags someone was given, as a JSON list.
    statements: ["ALTER TABLE users ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'"],
  },
  {
    version: 9,
    name: 'api_keys',
    // Keys for bots and scripts (server/api-keys.js). Only a hash of each key is kept; created_by is empty for the server key.
    statements: [
      `CREATE TABLE IF NOT EXISTS api_keys (
        id ID PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        key_hash ID NOT NULL UNIQUE,
        created_by ID,
        created_at BIGINT NOT NULL,
        last_used_at BIGINT NOT NULL DEFAULT 0
      )`,
    ],
  },
  {
    version: 10,
    name: 'passcode',
    // What the owner types to open the IDE (server/ide.js): scrypt, as passwords. Empty for everybody else.
    statements: ["ALTER TABLE users ADD COLUMN passcode_hash TEXT NOT NULL DEFAULT ''"],
  },
];

module.exports = { MIGRATIONS };
