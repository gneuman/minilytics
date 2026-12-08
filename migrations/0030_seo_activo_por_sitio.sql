-- SEO activo por SITIO, no por cliente (Gabriel, 3-dic, INT-2288): también hay sitios propios donde no
-- se corre SEO. Con el SEO apagado, en ese sitio no corre nada que cueste DataForSEO. Se conserva lo
-- que ya estaba apagado por cliente; clients.seo_activo deja de usarse.
ALTER TABLE sites ADD COLUMN seo_activo INTEGER NOT NULL DEFAULT 1;
UPDATE sites SET seo_activo = 0 WHERE client_id IN (SELECT id FROM clients WHERE seo_activo = 0);
