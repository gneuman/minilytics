/**
 * /api/v1/seo/* — the single source of SEO data for agents (Simón's daily SEO, Grok, n8n, the
 * prospect file in gnb-website). Same Bearer key as the rest of /api/v1 (one per site).
 * Nobody calls Search Console, Ahrefs or DataForSEO directly: they ask here, and here every
 * paid answer is cached and counted.
 */
import type { Context } from 'hono';
import type { AppEnv } from './env';
import { DfsError, gastoDelMes, multiplicadores, saldo, saldoVisible, serp, volumen } from './lib/dataforseo';
import { resolveRange } from './lib/time';
import { cacheGet, cacheSet, fetchDr, gscTop, seoSummary } from './seo';
import { posiciones, recogerTodo } from './rankings';
import { candidatosBlitz } from './lib/blitz';
import { estimar, investigacionGuardada, investigar, normalizar } from './lib/investigar';
import { diaValido, recibo } from './recibo';
import { precioPara, prepagar, seoActivo } from './creditos';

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
    gscTop(c.env, site, range, 'page', { agrupar: c.req.query('agrupar') !== '0' }),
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
      // With 301s, each page carries its old URLs in `hijos` (clicks/impressions they added and since when).
      redirects: paginas.redirects ?? 0,
      error: resumen.gsc.error ?? busquedas.error ?? null,
    },
    domainRating: { ...resumen.dr, history: undefined, historial: resumen.dr.history, fuente: 'Domain Rating by Ahrefs' },
    posiciones: pos,
  });
}

/** Collects what's ready in the queue before answering (free), so a second request usually finds it. */
const alDia = (c: Context<AppEnv>) => recogerTodo(c.env).catch(() => null);

export async function seoSerp(c: Context<AppEnv>) {
  try {
    await alDia(c);
    const r = await serp(c.env, c.req.query('q') ?? '', { quien: quien(c), profundidad: Number(c.req.query('profundidad')) || 20 });
    return c.json(r, 'pendiente' in r ? 202 : 200);
  } catch (e) {
    return fallo(c, e);
  }
}

export async function seoVolumen(c: Context<AppEnv>) {
  const b = await c.req.json<{ keywords?: unknown }>().catch(() => ({}) as { keywords?: unknown });
  const kws = Array.isArray(b.keywords) ? b.keywords.filter((k): k is string => typeof k === 'string') : String(c.req.query('q') ?? '').split(',');
  try {
    await alDia(c);
    const r = await volumen(c.env, kws, { quien: quien(c) });
    return c.json(r, r.pendientes.length ? 202 : 200);
  } catch (e) {
    return fallo(c, e);
  }
}

/**
 * Keyword research for a content plan (ideas + competitors' searches). Two steps, never by surprise:
 * without `aprobar` it answers the maximum cost and what the client would pay; with `aprobar: true`
 * it runs (DataForSEO Labs, live: it has no queue), charges the client's credits if it applies,
 * and saves it 30 days. The same request again comes from the cache, free.
 */
export async function seoInvestigar(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<any>().catch(() => ({}));
  try {
    const p = normalizar(b, site.domain);
    const guardada = await investigacionGuardada(c.env, p);
    if (guardada) return c.json({ estado: 'lista', ...guardada });
    const est = estimar(p);
    // A monthly agent job is charged once at its flat price (src/worker/agentes.ts), so research done
    // with the agents key doesn't charge the client per run on top of it.
    const porAgente = /^Bearer\s+mla_/i.test(c.req.header('authorization') ?? '');
    const cobra = site.client_id && !porAgente ? site.client_id : null;
    const precio = await precioPara(c.env, cobra, est.maximoUsd);
    if (b?.aprobar !== true) {
      return c.json({
        estado: 'estimado',
        peticion: p,
        ...est,
        cliente: cobra ? { precioMaximoUsd: precio.precio, multiplicador: precio.multiplicador, saldo: precio.saldo, alcanza: precio.alcanza, seoActivo: await seoActivo(c.env, site.id) } : null,
        mensaje: 'No se ha gastado nada. Para correrla, manda lo mismo con "aprobar": true.',
      });
    }
    let pago: Awaited<ReturnType<typeof prepagar>>;
    try {
      // Prepaid: the maximum leaves the client's credits before researching; what isn't used comes back.
      pago = await prepagar(c.env, { id: site.id, client_id: cobra }, est.maximoUsd, `Investigación de palabras (${p.semillas.length} temas)`, `inv:${new Date().toISOString().slice(0, 10)}`);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 402);
    }
    const owner = site.client_id ? (`client:${site.client_id}` as const) : 'admin';
    try {
      const r = await investigar(c.env, p, { owner, quien: quien(c) });
      await pago.cerrar(r.costoUsd);
      return c.json({ estado: 'lista', ...r });
    } catch (err) {
      await pago.cerrar(0);
      throw err;
    }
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
export const seoGasto = async (c: Context<AppEnv>) =>
  c.json({ ...(await gastoDelMes(c.env)), cuenta: saldoVisible(await saldo(c.env), (await multiplicadores(c.env)).propio) });
/**
 * Yesterday's receipt (or ?dia=AAAA-MM-DD), ready to send: n8n only delivers `texto` (INT-2513). It
 * names every caller of the account, so a client site's key gets 403, like reporte-todos.
 */
export async function seoRecibo(c: Context<AppEnv>) {
  if (c.get('site').client_id) return c.json({ error: 'Solo con la llave de un sitio propio' }, 403);
  const dia = c.req.query('dia');
  if (dia !== undefined && !diaValido(dia)) return c.json({ error: 'dia va como AAAA-MM-DD' }, 400);
  return c.json(await recibo(c.env, dia));
}
/** Collects the queued DataForSEO tasks now (free). For n8n or anyone who doesn't want to wait for the daily run. */
export const seoRecoger = async (c: Context<AppEnv>) => c.json(await recogerTodo(c.env));

/**
 * Weekly SEO report of every site in one call (for the Monday flow in n8n). Only a key of one of
 * the admin's own sites can read it: a client site's key gets 403.
 */
export async function seoReporteTodos(c: Context<AppEnv>) {
  if (c.get('site').client_id) return c.json({ error: 'Solo con la llave de un sitio propio' }, 403);
  const { DB } = c.env;
  const sites = await DB.prepare(
    'SELECT s.*, cl.name AS cliente, cl.email AS cliente_email FROM sites s LEFT JOIN clients cl ON cl.id = s.client_id ORDER BY s.client_id IS NOT NULL, s.name',
  ).all<any>();
  const dias = Math.min(90, Math.max(7, Number(c.req.query('dias')) || 7));
  const out = [];
  for (const site of sites.results) {
    const range = resolveRange({ period: dias === 7 ? '7d' : '30d' }, site.timezone, site.created_at);
    const [res, top, pos] = await Promise.all([seoSummary(c.env, site, range), gscTop(c.env, site, range, 'query'), posiciones(c.env, site)]);
    const g = res.gsc;
    const cambio = (r: { clicks: number; prevClicks: number }) => r.clicks - r.prevClicks;
    const conMovimiento = top.rows.filter((r) => r.clicks || r.prevClicks);
    out.push({
      sitio: { id: site.id, nombre: site.name, dominio: site.domain },
      cliente: site.client_id ? { nombre: site.cliente, correo: site.cliente_email } : null,
      searchConsole: g.lastDate ? { actual: g.current, anterior: g.previous, datosHasta: g.lastDate } : null,
      subieron: [...conMovimiento].sort((a, b) => cambio(b) - cambio(a)).filter((r) => cambio(r) > 0).slice(0, 3).map((r) => ({ busqueda: r.key, clics: r.clicks, antes: r.prevClicks })),
      bajaron: [...conMovimiento].sort((a, b) => cambio(a) - cambio(b)).filter((r) => cambio(r) < 0).slice(0, 3).map((r) => ({ busqueda: r.key, clics: r.clicks, antes: r.prevClicks })),
      dr: res.dr.dr4 ?? res.dr.dr3 ? { dr4: res.dr.dr4, dr3: res.dr.dr3, antes: res.dr.dr4Before } : null,
      posiciones: pos.fecha
        ? {
            fecha: pos.fecha,
            top3: pos.busquedas.filter((b) => b.posicion && b.posicion <= 3).length,
            top10: pos.busquedas.filter((b) => b.posicion && b.posicion <= 10).length,
            subieron: pos.busquedas.filter((b) => b.antes != null && b.posicion != null && b.posicion < b.antes).length,
            bajaron: pos.busquedas.filter((b) => b.antes != null && b.posicion != null && b.posicion > b.antes).length,
          }
        : null,
      dashboard: `${new URL(c.req.url).origin}/site/${site.id}`,
    });
  }
  return c.json({ dias, sitios: out });
}

/**
 * GET /api/v1/seo/blitz — the 3 pages worth a weekly Blitz: positions 5 to 20 in Search Console (30 days by default),
 * with real impressions, biggest prize first. Free: Search Console only.
 */
export async function seoBlitz(c: Context<AppEnv>) {
  const site = c.get('site');
  const range = resolveRange({ period: '30d', ...c.req.query() }, site.timezone, site.created_at);
  const top = await gscTop(c.env, site, range, 'page');
  return c.json({ periodo: c.req.query('period') ?? '30d', error: top.error ?? null, candidatos: candidatosBlitz(top.rows) });
}
