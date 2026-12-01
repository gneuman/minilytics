-- Guardián de 404 (2026-12-01, GRO-1099). Cada visita a una página que no existe ya llega como
-- meta `404` (events, type='goal', name='404'); el conteo se calcula de ahí. Aquí solo vive lo que
-- se decidió de cada ruta o patrón, para no volver a preguntar lo mismo.

CREATE TABLE guardian404 (
  site_id TEXT NOT NULL,
  clave TEXT NOT NULL,            -- ruta en minúsculas ("/curso-viejo") o patrón ("pre:/wp-admin", "ext:.php")
  tipo TEXT NOT NULL,             -- ruta | patron
  estado TEXT NOT NULL,           -- avisada | ignorar | atendida (ruta) · propuesta | aceptada | rechazada (patrón)
  issue TEXT,                     -- identificador de Linear (GRO-123) del aviso
  avisada_con INTEGER,            -- personas que llevaba cuando se avisó: vuelve a avisar si se duplica
  quien TEXT,
  creado INTEGER NOT NULL,
  actualizado INTEGER NOT NULL,
  PRIMARY KEY (site_id, clave)
);

-- Cuándo una ruta merece pregunta. Sin fila = los valores por omisión del código.
CREATE TABLE guardian404_umbral (
  site_id TEXT PRIMARY KEY,
  personas INTEGER NOT NULL,      -- personas distintas en la ventana
  externas INTEGER NOT NULL,      -- o personas que llegaron desde otro sitio (alguien nos enlaza mal)
  dias INTEGER NOT NULL           -- ventana en días
);
