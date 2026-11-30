-- Gastos internos (2026-11-30): todo lo que cuesta operar una cuenta (DataForSEO corrido por fuera,
-- el agente, otras herramientas). Siempre se registra; se le cobra al cliente de sus créditos solo si
-- no lo tiene «incluido» (cobrado_usd = 0 en sitios propios o incluidos).
CREATE TABLE gastos_internos (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  dia TEXT NOT NULL,              -- YYYY-MM-DD del gasto
  fuente TEXT NOT NULL,           -- dataforseo | claude | otro
  usd REAL NOT NULL,
  concepto TEXT NOT NULL,         -- qué se hizo, en palabras
  cobrado_usd REAL NOT NULL DEFAULT 0, -- lo que se descontó de los créditos del cliente
  quien TEXT,
  creado INTEGER NOT NULL
);
CREATE INDEX gastos_internos_sitio ON gastos_internos (site_id, dia);
