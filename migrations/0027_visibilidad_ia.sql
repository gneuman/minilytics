-- Visibilidad en IA (2026-12-01, GRO-1101): las preguntas que haría un comprador y lo que contestan
-- ChatGPT, Claude, Gemini y Perplexity. ¿Te nombran? ¿Citan tu sitio? ¿A quién citan en vez de ti?

-- Las preguntas de compra de un sitio ("¿qué consultor de IA me recomiendas en México?").
CREATE TABLE ia_preguntas (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  pregunta TEXT NOT NULL,
  creada INTEGER NOT NULL
);
CREATE INDEX ia_preguntas_sitio ON ia_preguntas (site_id, creada);

-- Una respuesta de un asistente a una pregunta, un día. Se guardan todas para ver la tendencia.
CREATE TABLE ia_respuestas (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  pregunta_id TEXT NOT NULL,
  motor TEXT NOT NULL,            -- chat_gpt | claude | gemini | perplexity
  modelo TEXT,                    -- el modelo que contestó
  fecha TEXT NOT NULL,            -- YYYY-MM-DD
  nombrado INTEGER NOT NULL,      -- 1 = la respuesta menciona la marca o el dominio
  citado INTEGER NOT NULL,        -- 1 = una de sus fuentes es el sitio
  texto TEXT,                     -- la respuesta (recortada)
  fuentes TEXT,                   -- JSON [{ url, dominio, titulo }]
  costo REAL NOT NULL DEFAULT 0,
  creada INTEGER NOT NULL
);
CREATE INDEX ia_respuestas_sitio ON ia_respuestas (site_id, fecha);
CREATE INDEX ia_respuestas_pregunta ON ia_respuestas (pregunta_id, motor, creada);

-- Google AI Overviews y AI Mode, del reporte «IA generativa» de Search Console. La API no lo da
-- (2026-12), así que llega del export de la pantalla: clics e impresiones por día y por página.
CREATE TABLE gsc_ia_diario (
  site_id TEXT NOT NULL,
  fecha TEXT NOT NULL,            -- YYYY-MM-DD
  clics INTEGER NOT NULL,
  impresiones INTEGER NOT NULL,
  PRIMARY KEY (site_id, fecha)
);

-- Las páginas del último export (se reemplazan completas en cada uno), con el periodo que cubren.
CREATE TABLE gsc_ia_paginas (
  site_id TEXT NOT NULL,
  pagina TEXT NOT NULL,
  clics INTEGER NOT NULL,
  impresiones INTEGER NOT NULL,
  desde TEXT,
  hasta TEXT,
  importado INTEGER NOT NULL,
  PRIMARY KEY (site_id, pagina)
);
