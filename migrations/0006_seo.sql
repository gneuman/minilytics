-- SEO: Google Search Console per site, and Ahrefs Domain Rating snapshots.

-- The Search Console property for the site, e.g. "sc-domain:example.com" or "https://example.com/".
-- NULL = try to match the site's domain automatically.
ALTER TABLE sites ADD COLUMN gsc_property TEXT;

-- Daily Search Console totals. Backfilled up to 16 months on the first sync, so the
-- dashboard shows search history from before Minilytics was installed.
CREATE TABLE gsc_daily (
  site_id TEXT NOT NULL,
  date TEXT NOT NULL,           -- YYYY-MM-DD (Search Console reports in Pacific time)
  clicks INTEGER NOT NULL,
  impressions INTEGER NOT NULL,
  position REAL NOT NULL,       -- average position, weighted by impressions when summed
  PRIMARY KEY (site_id, date)
);

-- Cached API answers (top queries/pages, sync state) so a dashboard load doesn't call Google each time.
CREATE TABLE seo_cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);

-- One Domain Rating reading per site, day and model version ('dr3' or 'dr4').
CREATE TABLE domain_ratings (
  site_id TEXT NOT NULL,
  date TEXT NOT NULL,
  version TEXT NOT NULL,
  dr REAL NOT NULL,
  PRIMARY KEY (site_id, date, version)
);
