-- Enlaces públicos de solo lectura del panel de un sitio. NULL = no se comparte. Apagar y volver a encender
-- genera un token nuevo, así que un enlace viejo deja de servir para siempre.
-- Portado de surendrapandar/minilytics (MIT), commit fa6749b.
ALTER TABLE sites ADD COLUMN share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS sites_share_token ON sites (share_token);
