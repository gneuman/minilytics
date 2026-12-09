-- Redirects 301 de cada sitio (2026-12-09): la URL vieja y la nueva cuentan juntas en Search Console.
-- Una cadena A → B → C reporta todo bajo C; cada URL vieja cuenta una sola vez (sin doble conteo).
CREATE TABLE seo_redirects (
  site_id TEXT NOT NULL,
  desde TEXT NOT NULL,            -- la URL vieja, como ruta (/post-viejo/)
  hacia TEXT NOT NULL,            -- a dónde manda: ruta del mismo sitio o URL completa si es otro dominio
  dia TEXT NOT NULL,              -- YYYY-MM-DD: desde cuándo redirige
  fuente TEXT,                    -- de dónde salió (p. ej. "gneuman/gnb-website@abc1234:public/_redirects")
  quien TEXT,
  creado INTEGER NOT NULL,
  PRIMARY KEY (site_id, desde)
);
CREATE INDEX seo_redirects_hacia ON seo_redirects (site_id, hacia);
