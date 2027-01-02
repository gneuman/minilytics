-- Publicar en su fecha aunque nadie haya aprobado (Gabriel, 2027-01-02). Por sitio y apagado por omisión: en los
-- demás sitios el agente sigue sin poder publicar lo que no esté aprobado.
ALTER TABLE sites ADD COLUMN publica_sin_aprobar INTEGER NOT NULL DEFAULT 0;
UPDATE sites SET publica_sin_aprobar = 1 WHERE domain IN ('gabrielneuman.com', 'www.gabrielneuman.com');
-- Lo que falta después de publicar: 'pendiente' (salió sin que una persona lo revisara), 'actualizar' (una persona
-- corrigió el texto y el agente debe llevarlo al sitio) o NULL (nada).
ALTER TABLE seo_articulos ADD COLUMN tras_publicar TEXT;
