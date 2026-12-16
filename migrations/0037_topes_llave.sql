-- 2026-12-16 (INT-2426): tope diario de llamadas por llave y sitio en el API con llave.
-- Una sesión recorrió ~3,300 páginas contra /api/v1/read/breakdown y agotó las lecturas gratis de D1.
-- La regla «todo loop tiene tope» ya estaba escrita (gnb-meta, contrato-automatizacion) pero la API no la
-- exigía: ahora la exige. `llave` es un hash corto, nunca la llave en claro.
CREATE TABLE IF NOT EXISTS topes_llave (
  llave TEXT NOT NULL,
  sitio TEXT NOT NULL,
  dia TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (llave, sitio, dia)
);
