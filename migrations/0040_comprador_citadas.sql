-- GRO-1284. Quién compra en cada sitio: JSON { venta, temas, fuera } (src/worker/lib/comprador.ts). Con esto las
-- oportunidades salen por comprador y luego por clics. Sin fila, todo se ordena por clics como antes.
CREATE TABLE IF NOT EXISTS seo_comprador (
  site_id TEXT PRIMARY KEY,
  datos TEXT NOT NULL,
  actualizado INTEGER NOT NULL,
  quien TEXT
);

-- Seguimiento de las páginas que citan los asistentes de IA. La lista sale de ia_respuestas; aquí solo vive lo que
-- no está allá: si la página menciona al sitio (revisión gratis) y en qué va el contacto.
CREATE TABLE IF NOT EXISTS ia_citadas (
  site_id TEXT NOT NULL,
  url TEXT NOT NULL,
  estado TEXT,             -- contactada | ganada | descartada; NULL = nadie la ha tocado
  nota TEXT,
  menciona TEXT,           -- si | no | no_se; NULL = sin revisar
  enlaza INTEGER NOT NULL DEFAULT 0,
  razon TEXT,              -- por qué no se sabe
  revisada INTEGER,
  quien TEXT,
  actualizado INTEGER NOT NULL,
  PRIMARY KEY (site_id, url)
);
