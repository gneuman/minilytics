-- Los pagos en una moneda distinta a la del sitio se convierten al llegar; aquí se guarda lo que el comprador realmente pagó.
ALTER TABLE payments ADD COLUMN original_amount INTEGER;
ALTER TABLE payments ADD COLUMN original_currency TEXT;

-- Tipos de cambio diarios, en caché para pedir cada par de monedas una sola vez por día.
CREATE TABLE fx_rates (
  day TEXT NOT NULL,   -- YYYY-MM-DD
  base TEXT NOT NULL,  -- p.ej. EUR
  quote TEXT NOT NULL, -- p.ej. MXN
  rate REAL NOT NULL,  -- 1 base = rate quote
  PRIMARY KEY (day, base, quote)
);
