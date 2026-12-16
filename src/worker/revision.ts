import type { Context, Next } from 'hono';
import { getSite, type AppEnv, type Env, type Site } from './env';

/**
 * The Dream 100 reviews the plan's drafts (Gabriel, 2026-12-15: «aprueba quien revisa en D100»).
 * D100 calls /api/v1/revision/* with `Authorization: Bearer <REVISOR_TOKEN>` and the site in
 * `x-sitio` (id or domain). The token reads drafts, approves or sends them back, and fixes a draft's text and social pieces (PUT): it can't
 * publish, discard, change links or read analytics. Without REVISOR_TOKEN set, every call is refused.
 */
export function tokenRevisorValido(env: Env, dado: string | undefined): boolean {
  const esperado = env.REVISOR_TOKEN ?? '';
  const d = (dado ?? '').replace(/^Bearer\s+/i, '').trim();
  if (esperado.length < 32 || d.length !== esperado.length) return false;
  let dif = 0;
  for (let i = 0; i < d.length; i++) dif |= d.charCodeAt(i) ^ esperado.charCodeAt(i);
  return dif === 0;
}

async function sitioPorRef(env: Env, ref: string): Promise<Site | null> {
  const r = ref.trim().toLowerCase();
  if (!r) return null;
  const dominio = r.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  return (await getSite(env.DB, r)) ?? (await env.DB.prepare('SELECT * FROM sites WHERE domain = ? ORDER BY created_at LIMIT 1').bind(dominio).first<Site>());
}

export async function requireRevisor(c: Context<AppEnv>, next: Next) {
  if (!c.env.REVISOR_TOKEN) return c.json({ error: 'Falta REVISOR_TOKEN en Minilytics: la revisión desde el Dream 100 está apagada' }, 503);
  if (!tokenRevisorValido(c.env, c.req.header('authorization'))) return c.json({ error: 'Token de revisor inválido' }, 401);
  const ref = c.req.header('x-sitio') || c.req.query('sitio') || '';
  if (!ref) return c.json({ error: 'Pasa el sitio en x-sitio' }, 400);
  const site = await sitioPorRef(c.env, ref);
  if (!site) return c.json({ error: `No existe el sitio «${ref}»` }, 404);
  c.set('site', site);
  await next();
}
