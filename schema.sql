-- D1 database for 1% better. Safe to run more than once.
CREATE TABLE IF NOT EXISTS users (
  name         TEXT PRIMARY KEY,          -- lower-case sign-in name
  salt         TEXT NOT NULL,             -- hex
  hash         TEXT NOT NULL,             -- hex PBKDF2-SHA256, 100000 iterations
  fails        INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0 -- ms timestamp
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,            -- sha256 of the device's token
  name       TEXT NOT NULL REFERENCES users(name) ON DELETE CASCADE,
  created    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS state (
  name    TEXT PRIMARY KEY REFERENCES users(name) ON DELETE CASCADE,
  rev     INTEGER NOT NULL,
  data    TEXT NOT NULL,                  -- the whole tracker as JSON
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS backups (
  name    TEXT NOT NULL REFERENCES users(name) ON DELETE CASCADE,
  created INTEGER NOT NULL,               -- ms timestamp
  kind    TEXT NOT NULL,                  -- 'daily', or 'before' (a wipe, import or restore)
  data    TEXT NOT NULL,
  PRIMARY KEY (name, created)
);
