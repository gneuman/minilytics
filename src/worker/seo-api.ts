/**
 * /api/v1/seo/* — the single source of SEO data for agents (Simón's daily SEO, Grok, n8n, the
 * prospect file in gnb-website). Same Bearer key as the rest of /api/v1 (one per site).
 * Nobody calls Search Console, Ahrefs or DataForSEO directly: they ask here, and here every
 * paid answer is cached and counted.
 */
import type { Context } from 'hono';
import type { AppEnv } from './env';
import { DfsError, gastoDelMes, serp, volumen } from './lib/dataforseo';
import { resolveRange } from './lib/time';
import { cacheGet, cacheSet, fetchDr, gscTop, seoSummary } from './seo';
import { posiciones } from './rankings';

const quien = (c: Context<AppEnv>) => (c.req.header('x-quien') || c.req.query('quien') || 'api').slice(0, 40);

function fallo(c: Context<AppEnv>, e: unknown) {
  if (e instanceof DfsError) return c.json({ error: e.message }, e.status as 400);
  return c.json({ error: (e as Error).message }, 500);
}

/** Everything about the site's search in one call: Search Console, top searches and pages, DR, positions. */
export async function seoResumen(c: Context<AppEnv>) {
  const site = c.get('site');
  const range = resolveRange({ period: '30d', ...c.req.query() }, site.timezone, site.created_at);
  const [resumen, busquedas, paginas, pos] = await Promise.all([
    seoSummary(c.env, site, range),
    gscTop(c.env, site, range, 'query'),
    gscTop(c.env, site, range, 'page'),
    posiciones(c.env, site),
  ]);
  return c.json({
    sitio: { id: site.id, dominio: site.domain },
    periodo: { desde: new Date(range.from).toISOString().slice(0, 10), hasta: new Date(range.to).toISOString().slice(0, 10) },
    searchConsole: {
      ...resumen.gsc,
      series: c.req.query('series') === '1' ? resumen.gsc.series : undefined,
      busquedas: busquedas.rows.slice(0, Number(c.req.query('limite')) || 50),
      paginas: paginas.rows.slice(0, Number(c.req.query('limite')) || 50),
      error: resumen.gsc.error ?? busquedas.error ?? null,
    },
    domainRating: { ...resumen.dr, history: undefined, historial: resumen.dr.history, fuente: 'Domain Rating by Ahrefs' },
    posiciones: pos,
  });
}

export async function seoSerp(c: Context<AppEnv>) {
  try {
    return c.json(await serp(c.env, c.req.query('q') ?? '', { quien: quien(c), profundidad: Number(c.req.query('profundidad')) || 20 }));
  } catch (e) {
    return fallo(c, e);
  }
}

export async function seoVolumen(c: Context<AppEnv>) {
  const b = await c.req.json<{ keywords?: unknown }>().catch(() => ({}) as { keywords?: unknown });
  const kws = Array.isArray(b.keywords) ? b.keywords.filter((k): k is string => typeof k === 'string') : String(c.req.query('q') ?? '').split(',');
  try {
    return c.json(await volumen(c.env, kws, { quien: quien(c) }));
  } catch (e) {
    return fallo(c, e);
  }
}

/** Domain Rating (DR4 and DR3) of any domain, e.g. a prospect. Cached 7 days; free endpoint. */
export async function seoDr(c: Context<AppEnv>) {
  const dominio = String(c.req.query('dominio') ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(dominio)) return c.json({ error: 'Pasa ?dominio=ejemplo.com' }, 400);
  const key = `ahrefs:dr:${dominio}`;
  const hit = await cacheGet<Record<string, unknown>>(c.env.DB, key, 7 * 86_400_000);
  if (hit) return c.json({ ...hit, deCache: true });
  const [dr4, dr3] = await Promise.allSettled([fetchDr(c.env.AHREFS_API_KEY, dominio, 'dr4'), fetchDr(c.env.AHREFS_API_KEY, dominio, 'dr3')]);
  if (dr4.status === 'rejected' && dr3.status === 'rejected') return c.json({ error: (dr4.reason as Error).message }, 502);
  const out = {
    dominio,
    dr4: dr4.status === 'fulfilled' ? dr4.value : null,
    dr3: dr3.status === 'fulfilled' ? dr3.value : null,
    fecha: new Date().toISOString().slice(0, 10),
    fuente: 'Domain Rating by Ahrefs',
  };
  await cacheSet(c.env.DB, key, out);
  return c.json({ ...out, deCache: false });
}

export const seoPosiciones = async (c: Context<AppEnv>) => c.json(await posiciones(c.env, c.get('site')));
export const seoGasto = async (c: Context<AppEnv>) => c.json(await gastoDelMes(c.env));
