-- Atribución con Stripe (INT-2448): cada Checkout Session completada guarda con qué PaymentIntent,
-- suscripción y cliente terminó. Así, cuando el comprador vuelve a la página de gracias con
-- ?session_id=cs_..., el pago se liga a su visita aunque el checkout no trajera metadata.
CREATE TABLE IF NOT EXISTS stripe_checkouts (
  site_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  payment_intent TEXT,
  subscription_id TEXT,
  customer_id TEXT,
  ts INTEGER NOT NULL,
  PRIMARY KEY (site_id, session_id)
);

-- De dónde salió cada pista de visitante: 'metadata' (el webhook la trajo) o 'return_page' (el
-- comprador volvió al sitio con el id del pago). Vacío = return_page, como hasta ahora.
ALTER TABLE payment_claims ADD COLUMN via TEXT;
