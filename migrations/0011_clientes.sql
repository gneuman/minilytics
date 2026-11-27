-- Client accounts: a client logs in with email + password (set by the admin) and only sees the
-- sites assigned to them, read-only. Sites with client_id = NULL are the admin's own, and only
-- those add up in the admin's totals.
CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,   -- pbkdf2$<iterations>$<salt b64>$<hash b64>
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
ALTER TABLE sites ADD COLUMN client_id TEXT;
