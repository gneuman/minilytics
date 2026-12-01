/**
 * Límite de intentos de login por IP. Cuenta y registra el intento en un solo batch atómico
 * ANTES de revisar la contraseña, para que una ráfaga en paralelo no pase bajo el límite.
 *
 * Mientras una IP está bloqueada, los intentos nuevos NO se registran: el bloqueo dura 15 minutos
 * desde los intentos fallidos y no se renueva con cada intento (antes, seguir intentando,
 * aun con la contraseña correcta, alargaba el castigo sin fin).
 */
export const MAX_INTENTOS = 10;
export const VENTANA_MS = 15 * 60_000;

export async function registrarIntento(
  db: D1Database,
  ip: string,
  now: number,
): Promise<{ bloqueado: false } | { bloqueado: true; minutos: number }> {
  const desde = now - VENTANA_MS;
  const [, previos] = await db.batch([
    db.prepare('DELETE FROM login_failures WHERE ts <= ?').bind(desde),
    db.prepare('SELECT COUNT(*) AS n, MIN(ts) AS primero FROM login_failures WHERE ip = ?').bind(ip),
    // Solo se registra si la IP aún no llega al límite.
    db
      .prepare('INSERT INTO login_failures (ip, ts) SELECT ?, ? WHERE (SELECT COUNT(*) FROM login_failures WHERE ip = ?) < ?')
      .bind(ip, now, ip, MAX_INTENTOS),
  ]);
  const r = previos.results[0] as { n: number; primero: number | null } | undefined;
  if ((r?.n ?? 0) < MAX_INTENTOS) return { bloqueado: false };
  // Se libera un intento cuando el más viejo sale de la ventana.
  const minutos = Math.max(1, Math.ceil(((r?.primero ?? now) + VENTANA_MS - now) / 60_000));
  return { bloqueado: true, minutos };
}

/** Un acierto borra los intentos de esa IP. */
export async function limpiarIntentos(db: D1Database, ip: string): Promise<void> {
  await db.prepare('DELETE FROM login_failures WHERE ip = ?').bind(ip).run();
}
