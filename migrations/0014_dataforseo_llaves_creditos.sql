-- DataForSEO desde Minilytics: llaves guardadas cifradas (la de Gabriel y la propia de cada cliente),
-- pedidos en cola estándar (se pide y se recoge después, lo más barato), ajustes y créditos en USD.
CREATE TABLE dfs_llaves (
  owner TEXT PRIMARY KEY,          -- 'admin' o 'client:<id>' (llave propia del cliente, BYOK)
  login_enc TEXT NOT NULL,         -- cifrado con AES-GCM (llave derivada de SESSION_SECRET)
  password_enc TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE ajustes (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE dfs_tareas (
  id TEXT PRIMARY KEY,             -- id de la tarea en DataForSEO
  tipo TEXT NOT NULL,              -- 'serp' | 'volumen'
  owner TEXT NOT NULL,             -- de quién es la llave con la que se pidió
  clave TEXT NOT NULL,             -- llave de caché que llena al recogerse
  datos TEXT,                      -- JSON: lo que hace falta al recogerla (búsqueda, palabras, sitio del ranking)
  quien TEXT,
  creada INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | lista | error
  error TEXT
);
CREATE INDEX dfs_tareas_estado ON dfs_tareas (estado, creada);
CREATE INDEX dfs_tareas_clave ON dfs_tareas (clave, estado);
-- Créditos de cada cliente en USD: + recargas, − cobros. El saldo es la suma.
CREATE TABLE creditos (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  monto_usd REAL NOT NULL,
  concepto TEXT NOT NULL,
  ref TEXT
);
CREATE INDEX creditos_cliente ON creditos (client_id, ts);
-- 1 = los análisis de este cliente van incluidos en su servicio (no se le cobran créditos).
ALTER TABLE clients ADD COLUMN seo_incluido INTEGER NOT NULL DEFAULT 0;
-- De quién fue la llave con la que se gastó: el tope mensual solo cuenta lo de la llave de Gabriel.
ALTER TABLE dataforseo_log ADD COLUMN owner TEXT;
