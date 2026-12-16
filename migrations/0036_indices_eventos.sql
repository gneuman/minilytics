-- 2026-12-16: un script recorrió las ~3,300 páginas de entrada del sitio pidiendo metas y clics de salida
-- por cada una (/api/v1/read/breakdown dim=goal|exit_link con filtro entry_page). Cada llamada leía TODOS
-- los eventos de 30 días (~4,700 filas) para quedarse con los pocos de tipo goal/outbound: 20 millones de
-- filas en 5 minutos y el límite gratis de D1 (5 M/día) bloqueado hasta las 00:00 UTC.
-- Con (site_id, type, ts) solo se leen los eventos del tipo pedido.
CREATE INDEX IF NOT EXISTS events_site_type_time ON events (site_id, type, ts);
-- Los cambios (marcas en las gráficas, Cambios, atribución, semana a semana) se buscan por nombre en cada
-- carga del tablero y también recorrían todos los eventos del periodo. Índice parcial: pesa casi nada.
CREATE INDEX IF NOT EXISTS events_cambio_time ON events (site_id, ts) WHERE name = 'cambio';
