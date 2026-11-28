-- El estado de cada artículo del plan SEO: el plan dice qué escribir; esta tabla dice en qué va cada uno.
-- Nada se publica sin el sí de Gabriel: el agente lo deja en «borrador» (con la liga del doc) y solo
-- puede marcarlo «publicado» si antes se aprobó (decisión del 2026-11-28).
CREATE TABLE seo_articulos (
  reporte_id TEXT NOT NULL,  -- el reporte «plan» de donde sale
  n INTEGER NOT NULL,        -- su número dentro del plan
  site_id TEXT NOT NULL,
  estado TEXT NOT NULL,      -- borrador | aprobado | publicado | descartado (sin fila = por escribir)
  doc_url TEXT,              -- el borrador para revisar (Claude Docs, Google Docs…)
  url TEXT,                  -- la página publicada
  nota TEXT,
  quien TEXT,
  actualizado INTEGER NOT NULL,
  PRIMARY KEY (reporte_id, n)
);
CREATE INDEX idx_seo_articulos_site ON seo_articulos (site_id);
