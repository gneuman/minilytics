-- Alta de testimoniales.com (sí de Gabriel del 2027-01-02, INT-2582). Crear un sitio pide la sesión del administrador,
-- y la llave de agentes no puede: por eso va aquí, revisado en un PR, y no abre ninguna ruta nueva.
-- Solo en la instalación de Gabriel (la que ya mide gabrielneuman.com) y solo si el dominio no existe.
-- El id es público (va en el script de la página). La api_key se genera en la base: nunca pasa por el repo.
-- seo_activo = 0: solo se miden visitas, no corre nada que cueste DataForSEO.
INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at, seo_activo)
SELECT '4m1l3d144f731i0l', 'Testimoniales', 'testimoniales.com', 'America/Mexico_City', 'MXN',
       'ml_' || lower(hex(randomblob(16))), CAST(strftime('%s', 'now') AS INTEGER) * 1000, 0
WHERE EXISTS (SELECT 1 FROM sites WHERE domain IN ('gabrielneuman.com', 'www.gabrielneuman.com'))
  AND NOT EXISTS (SELECT 1 FROM sites WHERE domain IN ('testimoniales.com', 'www.testimoniales.com'));
