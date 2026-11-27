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

-- HubSpot deal the payment belongs to (sent by the money flow from financial_log).
ALTER TABLE payments ADD COLUMN deal_id TEXT;

-- "Apply to every sale of this client": the attribution is remembered per client identifier
-- (cliente:<negocioId>, deal:<hubspot deal id>, email:<email>, empresa:<name lowercased>), so recurring
-- payments from the same client are attributed without asking again. A per-payment choice wins.
CREATE TABLE client_attribution (
  site_id TEXT NOT NULL,
  client_key TEXT NOT NULL,
  status TEXT NOT NULL,
  channel TEXT,
  pieces TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  decided_at INTEGER NOT NULL,
  PRIMARY KEY (site_id, client_key)
);
