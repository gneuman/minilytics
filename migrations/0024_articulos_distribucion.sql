-- Las piezas que acompañan a cada artículo del plan (3 para redes y el borrador del newsletter), en
-- JSON, para que Gabriel y su equipo las lean y corrijan en «Por aprobar» junto con el post. El agente
-- las manda tal cual a PostLeads cuando publica (2026-11-29).
ALTER TABLE seo_articulos ADD COLUMN distribucion TEXT;
