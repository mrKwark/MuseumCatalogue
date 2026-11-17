import type SQLite from "better-sqlite3";

export const DATABASE_VERSION = 2;
export const userRoleColumn =
  "TEXT NOT NULL CHECK (role IN ('registered_user', 'curator', 'senior_curator', 'administrator'))";

// Called inside the storage initialization transaction, with foreign keys disabled.
// Rebuild the parent table without renaming the old table: existing references
// must continue pointing at users, and dropping it must not cascade sessions.
export function migrateVersionOne(db: SQLite.Database) {
  const objects = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE tbl_name = 'users' AND type IN ('index', 'trigger') AND sql IS NOT NULL",
    )
    .all() as { sql: string }[];
  db.exec(`CREATE TABLE users_v2 (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    passwordHash TEXT,
    role ${userRoleColumn},
    createdAt TEXT NOT NULL,
    position INTEGER NOT NULL,
    extraJson TEXT NOT NULL DEFAULT '{}'
  );
  INSERT INTO users_v2 (id, name, email, passwordHash, role, createdAt, position, extraJson)
    SELECT id, name, email, passwordHash, role, createdAt, position, extraJson FROM users;
  DROP TABLE users;
  ALTER TABLE users_v2 RENAME TO users;`);
  for (const { sql } of objects) db.exec(sql);
}

export function createAuthenticationTables(db: SQLite.Database) {
  db.exec(`CREATE TABLE oauth_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (length(provider) > 0),
    subject TEXT NOT NULL CHECK (length(subject) > 0),
    createdAt TEXT NOT NULL,
    UNIQUE (provider, subject)
  );
  CREATE INDEX idx_oauth_accounts_userId ON oauth_accounts(userId);

  CREATE TABLE oauth_attempts (
    stateHash TEXT PRIMARY KEY NOT NULL,
    nonce TEXT NOT NULL,
    codeVerifier TEXT NOT NULL,
    browserBindingHash TEXT NOT NULL,
    provider TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('login', 'link')),
    userId TEXT REFERENCES users(id) ON DELETE CASCADE,
    redirectPath TEXT NOT NULL DEFAULT '/',
    createdAt TEXT NOT NULL,
    expiresAt TEXT NOT NULL,
    consumedAt TEXT,
    CHECK (purpose != 'link' OR userId IS NOT NULL)
  );
  CREATE INDEX idx_oauth_attempts_expiresAt ON oauth_attempts(expiresAt);
  CREATE INDEX idx_oauth_attempts_userId ON oauth_attempts(userId);

  CREATE TABLE audit_log (
    id TEXT PRIMARY KEY NOT NULL,
    actorUserId TEXT REFERENCES users(id) ON DELETE SET NULL,
    targetUserId TEXT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detailsJson TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detailsJson)),
    createdAt TEXT NOT NULL
  );
  CREATE INDEX idx_audit_log_actorUserId ON audit_log(actorUserId);
  CREATE INDEX idx_audit_log_targetUserId ON audit_log(targetUserId);
  CREATE INDEX idx_audit_log_createdAt ON audit_log(createdAt);`);
}
