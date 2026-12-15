/**
 * Semana a semana (lib/semanas.ts) y las anotaciones de las gráficas de SEO.
 *
 * - GET /api/v1/seo/semanas              ?semanas=12&marca=a,b — agentes, con la llave.
 * - GET /api/sites/:id/seo/semanas       lo mismo para el tablero.
 *
 * Gratis: Search Console (gsc_daily más una consulta con filtro de marca, en caché 12 h) y las
 * sesiones del propio sitio con canal «AI». No toca DataForSEO.
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { enVentana } from './lib/google-updates';
import { marcasDe } from './lib/oportunidades';
import { antesDespues, armarSemanas, regexMarcas, semanasCompletas, sumarDias, type Anotacion, type DiaGsc, type DiaIa } from './lib/semanas';
import { tzOffset } from './lib/time';
import { actualizaciones } from './seo-control';
import { cacheGet, cacheSet, gscQuery, isoDay, resolveProperty } from './seo';

const DAY = 86_400_000;

/** Cambios registrados (seo_cambios y eventos «cambio») y actualizaciones de Google entre dos días. */
export async function anotacionesDe(env: Env, site: Site, desde: string, hasta: string): Promise<Anotacion[]> {
  const offset = tzOffset(site.timezone, Date.parse(`${hasta}T12:00:00Z`));
  const desdeMs = Date.parse(`${desde}T00:00:00Z`) - offset;
  const hastaMs = Date.parse(`${hasta}T00:00:00Z`) + DAY - offset;
  const [seo, eventos, google] = await Promise.all([
    env.DB.prepare('SELECT dia, url, que FROM seo_cambios WHERE site_id = ? AND dia >= ? AND dia <= ? ORDER BY dia')
      .bind(site.id, desde, hasta)
      .all<{ dia: string; url: string; que: string }>(),
    env.DB.prepare("SELECT ts, props FROM events WHERE site_id = ? AND name = 'cambio' AND ts >= ? AND ts < ? ORDER BY ts LIMIT 200")
      .bind(site.id, desdeMs, hastaMs)
      .all<{ ts: number; props: string | null }>(),
    actualizaciones(env),
  ]);
  const out: Anotacion[] = [];
  for (const r of seo.results) out.push({ fecha: r.dia, tipo: 'cambio', texto: r.que, url: r.url });
  for (const r of eventos.results) {
    let p: Record<string, unknown> = {};
    try {
      p = r.props ? (JSON.parse(r.props) as Record<string, unknown>) : {};
    } catch {
      p = {};
    }
    out.push({
      fecha: isoDay(Number(r.ts), offset),
      tipo: 'cambio',
      texto: typeof p.titulo === 'string' && p.titulo.trim() ? p.titulo : '(sin título)',
      link: typeof p.link === 'string' && /^https?:\/\//.test(p.link) ? p.link : null,
    });
  }
  for (const a of enVentana(google, desde, hasta)) out.push({ fecha: a.inicio, fin: a.fin, tipo: 'google', texto: a.nombre, link: a.fuente });
  return out.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}

async function clicsDeMarca(env: Env, site: Site, desde: string, hasta: string, regex: string): Promise<{ filas: DiaGsc[] | null; error: string | null }> {
  const key = `gsc:marca:${site.id}:${desde}:${hasta}:${regex}`;
  const hit = await cacheGet<DiaGsc[]>(env.DB, key, 12 * 3_600_000);
  if (hit) return { filas: hit, error: null };
  try {
    const property = await resolveProperty(env, site);
    if (!property) return { filas: null, error: 'no-property' };
    const r = await gscQuery(env, property, {
      startDate: desde,
      endDate: hasta,
      dimensions: ['date'],
      dimensionFilterGroups: [{ filters: [{ dimension: 'query', operator: 'includingRegex', expression: regex }] }],
      rowLimit: 1000,
    });
    const filas = (r.rows ?? []).map((x) => ({ date: x.keys[0], clicks: x.clicks, impressions: x.impressions, position: x.position }));
    await cacheSet(env.DB, key, filas);
    return { filas, error: null };
  } catch (e) {
    return { filas: null, error: (e as Error).message.slice(0, 300) };
  }
}

export async function semanasDe(env: Env, site: Site, o: { semanas?: number; marcas?: string[] } = {}) {
  const n = Math.min(26, Math.max(2, Math.round(o.semanas || 12)));
  const offset = tzOffset(site.timezone);
  const ultimo = await env.DB.prepare('SELECT MAX(date) AS d FROM gsc_daily WHERE site_id = ?').bind(site.id).first<{ d: string | null }>();
  // Sin Search Console: las semanas se cuentan hasta antier, igual sirven las visitas de IA.
  const ultimoDia = ultimo?.d ?? isoDay(Date.now() - 3 * DAY, offset);
  const semanas = semanasCompletas(ultimoDia, n);
  const desde = semanas[0].inicio;
  const hasta = semanas[semanas.length - 1].fin;
  const marcas = marcasDe(site.domain, o.marcas ?? []);
  const regex = regexMarcas(marcas);
  const desdeMs = Date.parse(`${desde}T00:00:00Z`) - offset;
  const hastaMs = Date.parse(`${sumarDias(hasta, 1)}T00:00:00Z`) - offset;

  const [gsc, marca, ia, anotaciones] = await Promise.all([
    env.DB.prepare('SELECT date, clicks, impressions, position FROM gsc_daily WHERE site_id = ? AND date >= ? AND date <= ?')
      .bind(site.id, desde, hasta)
      .all<DiaGsc>(),
    regex && ultimo?.d ? clicsDeMarca(env, site, desde, hasta, regex) : Promise.resolve({ filas: null, error: ultimo?.d ? null : 'sin-search-console' }),
    env.DB.prepare(
      `SELECT date((s.started_at + ?) / 1000, 'unixepoch') AS dia, s.source AS fuente, COUNT(*) AS visitas
       FROM sessions s WHERE s.site_id = ? AND s.channel = 'AI' AND s.started_at >= ? AND s.started_at < ?
       GROUP BY dia, fuente`,
    )
      .bind(offset, site.id, desdeMs, hastaMs)
      .all<DiaIa>(),
    anotacionesDe(env, site, desde, hasta),
  ]);

  const filas = armarSemanas(semanas, gsc.results, marca.filas, ia.results, anotaciones);
  return {
    sitio: { id: site.id, dominio: site.domain },
    marcas,
    errorMarca: marca.error,
    semanas: filas,
    comparacion: antesDespues(filas, Math.min(4, Math.floor(n / 2))),
    nota:
      'Semanas de lunes a domingo, solo completas. «Sin marca» es el total menos las búsquedas que contienen la marca: incluye las búsquedas anónimas de Google. Visitas de IA = sesiones con canal AI (ChatGPT, Gemini, Perplexity, Copilot, Claude…) por referrer o utm_source. Una actualización de Google en la ventana puede explicar el cambio: es tiempo, no causa.',
  };
}

const params = (c: Context<AppEnv>) => ({
  semanas: Number(c.req.query('semanas')) || 12,
  marcas: (c.req.query('marca') ?? '').split(',').map((m) => m.trim()).filter(Boolean),
});

export async function seoSemanas(c: Context<AppEnv>) {
  return c.json(await semanasDe(c.env, c.get('site'), params(c)));
}
