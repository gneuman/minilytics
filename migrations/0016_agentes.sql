-- Agentes por sitio (SEO del mes, backlinks…): la ficha de cada sitio, qué agentes tiene prendidos y
-- con qué tope, y la cola de trabajos. Nada corre solo: cada trabajo nace «propuesto» y solo corre
-- cuando Gabriel lo aprueba (decisión del 2026-11-28).
CREATE TABLE sitio_ficha (
  site_id TEXT PRIMARY KEY,
  icp TEXT,                 -- a quién le habla el sitio
  oferta TEXT,              -- qué se le vende al final
  temas TEXT,               -- temas por trabajar o explorar (el toque humano)
  competidores TEXT,        -- dominios, uno por línea
  updated_at INTEGER NOT NULL
);
CREATE TABLE sitio_agentes (
  site_id TEXT NOT NULL,
  agente TEXT NOT NULL,     -- id del catálogo (src/worker/agentes.ts)
  activo INTEGER NOT NULL DEFAULT 1,
  tope_usd REAL NOT NULL,   -- lo más que puede gastar en DataForSEO por corrida
  PRIMARY KEY (site_id, agente)
);
CREATE TABLE trabajos (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  agente TEXT NOT NULL,
  mes TEXT NOT NULL,        -- YYYY-MM
  estado TEXT NOT NULL DEFAULT 'propuesto', -- propuesto | aprobado | descartado | corriendo | listo | error
  costo_estimado REAL,      -- USD en DataForSEO, antes de correr
  costo_real REAL,          -- USD en DataForSEO, lo que de verdad gastó
  costo_agente REAL,        -- USD de la corrida del agente (Claude), si se conoce
  reporte_id TEXT,
  nota TEXT,
  creado INTEGER NOT NULL,
  decidido INTEGER,
  terminado INTEGER,
  UNIQUE (site_id, agente, mes)
);
CREATE INDEX trabajos_estado ON trabajos (estado, creado);
