-- Contexto del negocio por sitio (Timón, INT-2310): qué vende, a quién, páginas de conversión,
-- competidores y metas. Cada guardado es una versión nueva; la vigente es la más reciente.
CREATE TABLE IF NOT EXISTS seo_contexto (
  site_id TEXT NOT NULL,
  actualizado INTEGER NOT NULL,
  texto TEXT NOT NULL,
  quien TEXT,
  PRIMARY KEY (site_id, actualizado)
);
