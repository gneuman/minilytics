-- Manual attribution for payments that couldn't be linked to a visitor (Zoho, Deel, transfers…):
-- someone says which channel and which content pieces (D100 posts/newsletters) the sale came from.
CREATE TABLE payment_attribution (
  site_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  status TEXT NOT NULL,            -- 'attributed' or 'unknown' ("No sé")
  channel TEXT,                    -- e.g. LinkedIn, Newsletter, Referido
  pieces TEXT NOT NULL DEFAULT '[]', -- JSON [{ref, titulo, canal, link}]; revenue is split equally
  note TEXT,
  decided_at INTEGER NOT NULL,
  PRIMARY KEY (site_id, payment_id)
);

-- Payments already asked about in Slack, so the daily money flow asks only once.
CREATE TABLE payment_questions (
  site_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  PRIMARY KEY (site_id, payment_id)
);
