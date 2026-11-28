-- Navegadores desde los que el dueño del sitio usa el dashboard, como hash de IP + user agent
-- (la IP cruda nunca se guarda). Las visitas desde estos a los sitios del dueño no se cuentan.
-- owner '' cubre a todos los sitios (la base GNB tiene un solo dueño: el admin).
CREATE TABLE owner_devices (
  owner TEXT NOT NULL,
  fp TEXT NOT NULL,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (owner, fp)
);
