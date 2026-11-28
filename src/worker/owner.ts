import type { Context } from 'hono';
import type { AppEnv, Who } from './env';

/** Cuánto tiempo una visita al dashboard mantiene a ese navegador fuera de las estadísticas del dueño. */
const REMEMBER_MS = 30 * 86_400_000;

/**
 * La IP real del visitante. Cuando el rastreador va proxy-eado por el dominio del cliente (Vercel),
 * Cloudflare ve el proxy, así que usa la dirección reenviada (misma regla que geo).
 */
function clientIp(c: Context<AppEnv>): string {
  if (c.req.header('x-vercel-ip-country')) {
    const fwd = c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (fwd) return fwd;
  }
  return c.req.header('cf-connecting-ip') ?? '';
}

/** Un hash de IP + navegador, para que la IP cruda nunca se guarde. Null cuando no hay con qué. */
async function fingerprint(c: Context<AppEnv>): Promise<string | null> {
  const ip = clientIp(c);
  const ua = c.req.header('user-agent') ?? '';
  if (!ip || !ua) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${ua}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * La base GNB no es multi-dueño: el admin es el dueño de todos los sitios. Usamos la llave '' para
 * cubrir cada sitio. Los clientes son solo-lectura y no cuentan como dueños.
 */
const OWNER = '';

/** Se llama cuando alguien (el admin) usa el dashboard: recuerda este navegador como suyo. */
export async function rememberOwnerDevice(c: Context<AppEnv>, who: Who) {
  if (who.role !== 'admin') return;
  const fp = await fingerprint(c);
  if (!fp) return;
  await c.env.DB.prepare('INSERT INTO owner_devices (owner, fp, seen_at) VALUES (?, ?, ?) ON CONFLICT (owner, fp) DO UPDATE SET seen_at = excluded.seen_at')
    .bind(OWNER, fp, Date.now())
    .run();
}

/** ¿Esta petición de rastreo viene del propio navegador del dueño del sitio? */
export async function isOwnerVisit(c: Context<AppEnv>): Promise<boolean> {
  const fp = await fingerprint(c);
  if (!fp) return false;
  const row = await c.env.DB.prepare('SELECT 1 FROM owner_devices WHERE owner = ? AND fp = ? AND seen_at > ?')
    .bind(OWNER, fp, Date.now() - REMEMBER_MS)
    .first();
  return !!row;
}
