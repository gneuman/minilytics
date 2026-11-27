-- People who refer business. Each one has a code (their ?ref= link) and a private token for a
-- read-only page where they see their link and what they've brought in.
CREATE TABLE referrers (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL,            -- e.g. moshe-drezner → https://site/?ref=moshe-drezner
  token TEXT NOT NULL UNIQUE,    -- private page /r/<token>
  created_at INTEGER NOT NULL,
  UNIQUE (site_id, code)
);
