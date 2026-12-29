-- Cerebro de marketing por sitio (GRO-1447): la meta, el cuaderno de pruebas, las ideas, lo aprendido, la página
-- de cada lunes y los números que no mide Minilytics. Nace vacío con el sitio: el día 0 su primer paso es la meta.
-- Lo que es verdad del negocio ya vive en seo_contexto (la «meta del negocio» de Timón); no se repite aquí.
-- Visitas y metas del sitio no se guardan aquí: el juez las cuenta de sessions y events (visitantes, meta:<nombre>).
CREATE TABLE IF NOT EXISTS cerebro_metas (
  site_id TEXT NOT NULL,
  orden INTEGER NOT NULL,
  meta TEXT NOT NULL,          -- en palabras del dueño
  numero TEXT NOT NULL,        -- qué número la mide (ej. reuniones_diagnostico, visitantes, meta:click_diagnostico)
  cuenta TEXT,                 -- días que se suman (ej. 28) o vacío = el último valor
  inicio REAL,                 -- de dónde se parte
  objetivo REAL NOT NULL,
  fecha TEXT NOT NULL,         -- YYYY-MM-DD
  quien TEXT NOT NULL,         -- quién la puso: solo el dueño
  actualizado INTEGER NOT NULL,
  PRIMARY KEY (site_id, orden)
);
CREATE TABLE IF NOT EXISTS cerebro_pruebas (
  site_id TEXT NOT NULL,
  id TEXT NOT NULL,
  fecha TEXT NOT NULL,         -- el día que salió
  que TEXT NOT NULL,
  por_que TEXT,
  numero TEXT NOT NULL,
  espera TEXT NOT NULL,        -- sube | baja
  dias INTEGER NOT NULL,
  quien TEXT,
  meta TEXT,
  creado INTEGER NOT NULL,
  PRIMARY KEY (site_id, id)
);
CREATE TABLE IF NOT EXISTS cerebro_ideas (
  site_id TEXT NOT NULL,
  id TEXT NOT NULL,
  fecha TEXT NOT NULL,
  idea TEXT NOT NULL,
  trabajo TEXT,                -- poco | medio | mucho
  por_que TEXT,
  quien TEXT,
  estado TEXT NOT NULL DEFAULT 'nueva', -- nueva | aprobada | probada | descartada
  meta TEXT,
  PRIMARY KEY (site_id, id)
);
CREATE TABLE IF NOT EXISTS cerebro_numeros (
  site_id TEXT NOT NULL,
  fecha TEXT NOT NULL,
  numero TEXT NOT NULL,
  valor REAL NOT NULL,
  fuente TEXT,
  PRIMARY KEY (site_id, numero, fecha)
);
-- Textos largos: lo aprendido (clave '') y la página de cada lunes (clave = la fecha del lunes).
CREATE TABLE IF NOT EXISTS cerebro_textos (
  site_id TEXT NOT NULL,
  tipo TEXT NOT NULL,          -- aprendido | semana
  clave TEXT NOT NULL,
  texto TEXT NOT NULL,
  quien TEXT,
  actualizado INTEGER NOT NULL,
  PRIMARY KEY (site_id, tipo, clave)
);
