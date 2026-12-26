-- Red de origen de la visita (cf.asOrganization de Cloudflare, p. ej. "Telmex" o "Amazon.com").
-- Para saber de qué red llegan los bots que el filtro de hosting no atrapa (Singapur, 2026-12-26).
ALTER TABLE sessions ADD COLUMN red TEXT;
