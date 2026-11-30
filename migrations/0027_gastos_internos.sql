-- Gastos internos (2026-11-30): lo que cuesta operar una cuenta y no se le cobra al cliente
-- (DataForSEO corrido por fuera, el agente, otras herramientas). Nunca mueve créditos.
CREATE TABLE gastos_internos (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  dia TEXT NOT NULL,              -- YYYY-MM-DD del gasto
  fuente TEXT NOT NULL,           -- dataforseo | claude | otro
  usd REAL NOT NULL,
  concepto TEXT NOT NULL,         -- qué se hizo, en palabras
  quien TEXT,
  creado INTEGER NOT NULL
);
CREATE INDEX gastos_internos_sitio ON gastos_internos (site_id, dia);
