import { Hono, type Context } from 'hono';
import type { AppEnv, Site } from './env';
import { botStats } from './bots';
import { randomId } from './lib/crypto';
import { breakdown, funnel, makeCtx, overview, realtime } from './stats';

/**
 * Paneles públicos de solo lectura: /share/<token> en la app, /api/share/<token>/* aquí.
 * Quien tiene el enlace ve los números agregados (gráfica, desgloses, metas, embudos, mapa en vivo, bots), nunca
 * quiénes son los visitantes ni los clientes: nombres y correos se quitan, y las rutas por visitante (Usuarios,
 * Recorrido, perfil), SEO, cambios, atribución y ajustes no existen aquí.
 *
 * Portado de surendrapandar/minilytics (MIT), commit fa6749b, adaptado al modelo admin/cliente de este fork.
 */
export const shareRoutes = new Hono<AppEnv>();

const TOKEN = /^[a-z0-9]{16,64}$/;

export const newShareToken = () => randomId(16);

/** Desgloses que el panel público pinta. Cualquier otro se niega, para no abrir más de lo que se ve. */
export const SHARED_DIMS = new Set([
  'channel', 'source', 'campaign', 'keyword', 'country', 'region', 'city', 'page', 'entry_page', 'exit_link', 'hostname',
  'browser', 'os', 'device', 'goal',
]);

shareRoutes.use('/:token/*', async (c, next) => {
  const token = c.req.param('token');
  const site = TOKEN.test(token)
    ? await c.env.DB.prepare('SELECT * FROM sites WHERE share_token = ?').bind(token).first<Site>()
    : null;
  if (!site) return c.json({ error: 'Este enlace no está compartido o se apagó.' }, 404);
  c.set('site', site);
  await next();
});

/** Los pocos campos del sitio que necesita la página pública: nunca la llave ni los secretos. */
export const sharedSite = (s: Site) => ({
  id: s.id,
  name: s.name,
  domain: s.domain,
  timezone: s.timezone,
  currency: s.currency,
  created_at: s.created_at,
});

/** Mapa en vivo sin nombres ni correos (los ids de visitante son aleatorios y solo eligen el avatar). */
export function anonymizeRealtime<T extends { visitors: Record<string, unknown>[]; feed: Record<string, unknown>[] }>(r: T): T {
  return {
    ...r,
    visitors: r.visitors.map((v) => ({ ...v, name: null, email: null })),
    feed: r.feed.map((f) => ({ ...f, name: null })),
  };
}

const site = (c: Context<AppEnv>) => c.get('site');

shareRoutes.get('/:token/site', (c) => c.json(sharedSite(site(c))));

shareRoutes.get('/:token/overview', async (c) => c.json(await overview(makeCtx(c))));

shareRoutes.get('/:token/breakdown', async (c) => {
  const dim = c.req.query('dim') ?? 'source';
  if (!SHARED_DIMS.has(dim)) return c.json({ error: 'not found' }, 404);
  try {
    return c.json(await breakdown(makeCtx(c), dim, Number(c.req.query('limit')) || 100));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

shareRoutes.get('/:token/realtime', async (c) => c.json(anonymizeRealtime(await realtime(c.env.DB, site(c)))));

shareRoutes.get('/:token/bots', botStats);

shareRoutes.get('/:token/funnels', async (c) => {
  const res = await c.env.DB.prepare('SELECT id, name, steps FROM funnels WHERE site_id = ? ORDER BY created_at').bind(site(c).id).all();
  return c.json(res.results.map((f: any) => ({ ...f, steps: JSON.parse(f.steps) })));
});

shareRoutes.get('/:token/funnels/:fid/stats', async (c) => {
  const f = await c.env.DB.prepare('SELECT steps FROM funnels WHERE id = ? AND site_id = ?')
    .bind(c.req.param('fid'), site(c).id)
    .first<{ steps: string }>();
  if (!f) return c.json({ error: 'funnel not found' }, 404);
  return c.json(await funnel(makeCtx(c), JSON.parse(f.steps)));
});

shareRoutes.all('*', (c) => c.json({ error: 'not found' }, 404));
