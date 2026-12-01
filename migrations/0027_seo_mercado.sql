-- Mercado de SEO por sitio (2026-11-30): hasta ahora DataForSEO estaba fijo a Google México en español.
-- Un sitio de otro país (p. ej. un cliente en Montana, EE. UU.) necesita su propia ubicación e idioma,
-- y una lista fija de búsquedas que seguir cuando todavía no hay Search Console.
ALTER TABLE sites ADD COLUMN seo_ubicacion INTEGER;  -- location_code de DataForSEO (NULL = México, 2484)
ALTER TABLE sites ADD COLUMN seo_idioma TEXT;        -- language_code de DataForSEO (NULL = 'es')
ALTER TABLE sites ADD COLUMN seo_busquedas TEXT;     -- búsquedas fijas a seguir cada semana, una por línea
