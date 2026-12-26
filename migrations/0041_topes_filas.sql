-- 2026-12-25: tope por FILAS leídas de D1, no solo por llamadas (lib/filas-leidas.ts).
-- El límite gratis de D1 (5 M filas al día) es de toda la cuenta; al pasarlo caen también la agenda y las demás apps.
ALTER TABLE topes_llave ADD COLUMN filas INTEGER NOT NULL DEFAULT 0;
