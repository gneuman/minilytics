-- DataForSEO through a single door: every call is logged with what it cost, so the monthly
-- budget can be enforced and each answer is paid once (answers live in seo_cache).
CREATE TABLE dataforseo_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  endpoint TEXT NOT NULL,
  cost REAL NOT NULL DEFAULT 0,  -- USD charged by DataForSEO (0 when served from cache)
  cached INTEGER NOT NULL DEFAULT 0,
  quien TEXT                     -- who asked: dashboard, simon, grok, ficha, cron…
);
CREATE INDEX dataforseo_log_ts ON dataforseo_log(ts);

-- Weekly Google position of each site for the searches it already gets impressions for.
CREATE TABLE rankings (
  site_id TEXT NOT NULL,
  date TEXT NOT NULL,            -- YYYY-MM-DD of the check
  keyword TEXT NOT NULL,
  position INTEGER,              -- organic position of the site's domain; NULL = not in the checked results
  url TEXT,
  top3 TEXT NOT NULL DEFAULT '[]', -- JSON [{position, domain, url, title}]
  PRIMARY KEY (site_id, date, keyword)
);
