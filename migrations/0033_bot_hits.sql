-- Peticiones de rastreadores como contadores: una fila cuenta las peticiones que un bot hizo a una página en una
-- franja de 15 minutos, así que el almacenamiento y las lecturas del panel crecen con las páginas rastreadas, no con
-- las peticiones. Portado de surendrapandar/minilytics (MIT), commit 8601a1f.
CREATE TABLE IF NOT EXISTS bot_hits (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL,
  bot TEXT NOT NULL,
  hostname TEXT NOT NULL,
  path TEXT NOT NULL,
  category TEXT NOT NULL,
  requests INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (site_id, slot, bot, hostname, path)
) WITHOUT ROWID;

-- Lo ya registrado en bot_requests pasa a contadores. bot_requests se queda (ya no se escribe) por si hay que volver.
INSERT INTO bot_hits (site_id, slot, bot, hostname, path, category, requests, last_seen)
SELECT site_id, (ts / 900000) * 900000, bot, hostname, path, MAX(category), COUNT(*), MAX(ts)
FROM bot_requests
GROUP BY site_id, (ts / 900000) * 900000, bot, hostname, path;

-- El reporte de bots (y la API de pagos y metas) buscan el sitio por su llave en cada llamada.
CREATE INDEX IF NOT EXISTS sites_api_key ON sites (api_key);
