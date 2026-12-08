-- SEO por cliente (INT-2288, Gabriel 3-dic): apagado, activo (paga con créditos) o incluido
-- (seo_incluido). Con el SEO apagado no corre en sus sitios nada que cueste DataForSEO. Al migrar
-- nadie se apaga solo: todos quedan activos y se apagan a mano en Clientes.
ALTER TABLE clients ADD COLUMN seo_activo INTEGER NOT NULL DEFAULT 1;
