-- Buscar un visitante o un pago por correo recorría la tabla completa en cada pago que llega.
-- Con estos índices es una búsqueda directa (2026-11-27: la base llegó al 99% de lecturas del plan).
CREATE INDEX IF NOT EXISTS visitors_email ON visitors (site_id, email);
CREATE INDEX IF NOT EXISTS payments_email ON payments (site_id, email);
