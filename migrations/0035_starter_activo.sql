-- AutoridadPro Starter por sitio (GRO-1199, Gabriel 2026-12-14): prendido, el conector de ese sitio entrega
-- los 5 pasos de «Una llamada, una semana» y el análisis de posts a 2 USD en créditos. Nace apagado.
ALTER TABLE sites ADD COLUMN starter_activo INTEGER NOT NULL DEFAULT 0;
