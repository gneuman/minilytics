-- SEO con control (2026-11-30, GRO-1093): medir cada cambio a los 28 días, no volver a sugerir lo
-- descartado y guardar la indexación de cada URL semana a semana. Ideas de iannuttall/seo (Apache-2.0).

-- Un cambio de SEO en una página (título, contenido, enlaces, 301…). Se mide 28 días antes contra 28 después.
CREATE TABLE seo_cambios (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  url TEXT NOT NULL,              -- la página que cambió (ruta o URL completa)
  dia TEXT NOT NULL,              -- YYYY-MM-DD: el día que salió
  que TEXT NOT NULL,              -- qué se cambió, en palabras
  busqueda TEXT,                  -- la búsqueda que se quería mover, si hay una
  tipo TEXT,                      -- casi_primera | ctr_bajo | se_apaga | canibalizacion | otro
  quien TEXT,
  medicion TEXT,                  -- JSON { antes, despues, resultado, por, cambio } cuando ya se pudo medir
  resultado TEXT,                 -- subio | igual | bajo (NULL = aún no)
  creado INTEGER NOT NULL
);
CREATE INDEX seo_cambios_sitio ON seo_cambios (site_id, dia);

-- Oportunidades que la persona descartó, con su razón: no se vuelven a sugerir.
CREATE TABLE seo_descartes (
  site_id TEXT NOT NULL,
  clave TEXT NOT NULL,            -- "tipo:clave", p. ej. "ctr_bajo:cuanto cuesta automatizar"
  nota TEXT NOT NULL,
  quien TEXT,
  creado INTEGER NOT NULL,
  PRIMARY KEY (site_id, clave)
);

-- Lo que Google dice de cada URL (inspección de URL), una fila por revisión.
CREATE TABLE seo_indexacion (
  site_id TEXT NOT NULL,
  url TEXT NOT NULL,
  fecha TEXT NOT NULL,            -- YYYY-MM-DD
  etiqueta TEXT NOT NULL,         -- arreglar | revisar | esperado | indexada
  razon TEXT NOT NULL,
  datos TEXT,                     -- JSON con la respuesta de Google (cobertura, canónicas, último rastreo)
  PRIMARY KEY (site_id, url, fecha)
);
CREATE INDEX seo_indexacion_sitio ON seo_indexacion (site_id, fecha);
