-- Reportes SEO de cada sitio (línea base, plan, medición): los arma el agente con la skill
-- estrategia-seo y se leen en Minilytics, cada uno con su fecha, para comparar el antes y el después.
CREATE TABLE seo_reportes (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  tipo TEXT NOT NULL,              -- linea_base | plan | medicion
  titulo TEXT NOT NULL,
  fecha TEXT NOT NULL,             -- YYYY-MM-DD: el día de los datos
  datos TEXT NOT NULL,             -- JSON: { resumen, bloques: [...] }
  quien TEXT,
  creado INTEGER NOT NULL
);
CREATE INDEX seo_reportes_sitio ON seo_reportes (site_id, creado);
