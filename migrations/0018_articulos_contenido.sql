-- El borrador vive en Minilytics (no en un doc aparte): Gabriel lo lee en «Por aprobar», comenta,
-- pide cambios o lo aprueba, y el agente lo toma de aquí cuando corre (2026-11-28).
ALTER TABLE seo_articulos ADD COLUMN contenido TEXT; -- el post completo en Markdown, con su frontmatter
CREATE TABLE seo_comentarios (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  reporte_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  quien TEXT NOT NULL,      -- Gabriel o el nombre del agente
  texto TEXT NOT NULL,
  creado INTEGER NOT NULL
);
CREATE INDEX idx_seo_comentarios_articulo ON seo_comentarios (reporte_id, n);
