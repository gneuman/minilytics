-- Busca los pagos de un visitante por índice. Sin esto, las consultas que unen pagos por visitante (ingresos por
-- página y por meta, listas de visitantes y en vivo, perfil del visitante) recorrían todos los pagos del sitio por
-- cada fila de visitante: las lecturas de D1 crecían con páginas vistas × pagos y agotaban el límite diario gratis.
-- Portado de surendrapandar/minilytics (MIT), commit 47de5fb.
CREATE INDEX IF NOT EXISTS payments_visitor ON payments (site_id, visitor_id, ts);
