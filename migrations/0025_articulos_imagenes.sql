-- Las imágenes de cada borrador del plan (portada y diagramas) viven con el borrador, para que Gabriel
-- las vea en «Por aprobar» antes de aprobar. Al publicar, el agente las baja de aquí y las sube al sitio
-- (2026-11-29). Van en base64 (máximo 900 KB por imagen).
CREATE TABLE seo_imagenes (
  reporte_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  nombre TEXT NOT NULL,     -- el nombre del archivo en el sitio: automatizar-tareas-repetitivas-la-cuenta.webp
  site_id TEXT NOT NULL,
  tipo TEXT NOT NULL,       -- image/webp, image/png o image/jpeg
  datos TEXT NOT NULL,      -- base64
  bytes INTEGER NOT NULL,
  creado INTEGER NOT NULL,
  PRIMARY KEY (reporte_id, n, nombre)
);
