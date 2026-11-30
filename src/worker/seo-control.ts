/**
 * SEO con control (GRO-1093): what to touch, what changed and whether it worked, for any site.
 *
 * - GET  /api/v1/seo/oportunidades       Search Console opportunities (lib/oportunidades.ts), free.
 * - POST /api/v1/seo/oportunidades/descartar  {tipo, clave, nota}: never suggested again.
 * - GET|POST /api/v1/seo/cambios         Changes per page, measured 28 days before vs after.
 * - GET  /api/v1/seo/comparar            Before vs after a date, with Google's updates in between.
 * - GET  /api/v1/seo/indexacion          What Google says of each URL, labelled; POST …/revisar inspects now.
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { googleFetch, parseServiceAccount } from './lib/google';
import { analizar, marcasDe, type Fila } from './lib/oportunidades';
import { comparar, enVentana, juntar, type Incidente } from './lib/google-updates';
import { etiquetar, ultimas, type Etiqueta, type Inspeccion } from './lib/indexacion';
import { atoradas, resultado, sumarDias, ventanas, type Medida } from './lib/medir-cambios';
import { cacheGet, cacheSet, gscQuery, gscTop, isoDay, resolveProperty } from './seo';
import { resolveRange } from './lib/time';

const DAY = 86_400_000;
const quien = (c: Context<AppEnv>) => (c.req.header('x-quien') || c.req.query('quien') || 'api').slice(0, 40);
const hoyUtc = () => isoDay(Date.now());

type GscRows = { rows?: { keys: string[]; clicks: number; impressions: number; position: number }[] };

/** Query × page (or page only) rows for [desde, hasta], cached 12 h. */
async function filas(env: Env, site: Site, property: string, desde: string, hasta: string, dims: string[]): Promise<Fila[]> {
  const key = `gsc:filas:${site.id}:${dims.join('+')}:${desde}:${hasta}`;
  const hit = await cacheGet<Fila[]>(env.DB, key, 12 * 3_600_000);
  if (hit) return hit;
  const r = await gscQuery(env, property, { startDate: desde, endDate: hasta, dimensions: dims, rowLimit: 25000 }) as GscRows;
  const out: Fila[] = (r.rows ?? []).map((x) => ({
    query: dims[0] === 'query' ? x.keys[0] : '',
    page: rutaDe(dims[0] === 'query' ? x.keys[1] : x.keys[0]),
    clicks: x.clicks,
    impressions: x.impressions,
    position: x.position,
  }));
  await cacheSet(env.DB, key, out);
  return out;
}

const rutaDe = (u: string) => {
  try {
    const x = new URL(u);
    return x.pathname + x.search;
  } catch {
    return u;
  }
};

async function propiedad(c: Context<AppEnv>) {
  if (!parseServiceAccount(c.env.GSC_SERVICE_ACCOUNT)) return { error: 'Search Console no está configurado en Minilytics' };
  const p = await resolveProperty(c.env, c.get('site'));
  if (!p) return { error: `La cuenta de servicio no ve el Search Console de ${c.get('site').domain}: hay que darla de alta como usuario de la propiedad` };
  return { p };
}

// ---------- oportunidades

export async function seoOportunidades(c: Context<AppEnv>) {
  const site = c.get('site');
  const pr = await propiedad(c);
  if (!pr.p) return c.json({ error: pr.error }, 409);
  const dias = Math.min(90, Math.max(7, Number(c.req.query('dias')) || 28));
  const fin = Date.now() - 3 * DAY; // Search Console needs ~3 days
  const hasta = isoDay(fin);
  const desde = isoDay(fin - (dias - 1) * DAY);
  const aHasta = isoDay(fin - dias * DAY);
  const aDesde = isoDay(fin - (2 * dias - 1) * DAY);
  try {
    const [actual, anterior, pagA, pagB, desc] = await Promise.all([
      filas(c.env, site, pr.p, desde, hasta, ['query', 'page']),
      filas(c.env, site, pr.p, aDesde, aHasta, ['query', 'page']),
      filas(c.env, site, pr.p, desde, hasta, ['page']),
      filas(c.env, site, pr.p, aDesde, aHasta, ['page']),
      c.env.DB.prepare('SELECT clave FROM seo_descartes WHERE site_id = ?').bind(site.id).all<{ clave: string }>(),
    ]);
    const extra = (c.req.query('marca') ?? '').split(',').filter(Boolean);
    const r = analizar(actual, anterior, {
      marcas: marcasDe(site.domain, extra),
      minImpresiones: Number(c.req.query('min')) || undefined,
      limite: Math.min(100, Number(c.req.query('limite')) || 20),
      descartes: new Set(desc.results.map((d) => d.clave)),
    }, { actual: pagA, anterior: pagB });
    return c.json({
      sitio: { id: site.id, dominio: site.domain },
      periodo: { desde, hasta, anterior: { desde: aDesde, hasta: aHasta } },
      ...r,
      nota: 'clicsExtra es un estimado con la curva de CTR del propio sitio (o una genérica donde tiene pocos datos), no una promesa.',
    });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
}

export async function seoDescartar(c: Context<AppEnv>) {
  const b = await c.req.json<{ tipo?: string; clave?: string; nota?: string }>().catch(() => ({}) as Record<string, string>);
  if (!b.tipo || !b.clave || !b.nota?.trim()) return c.json({ error: 'tipo, clave y nota (la razón) son obligatorios' }, 400);
  await c.env.DB.prepare('INSERT OR REPLACE INTO seo_descartes (site_id, clave, nota, quien, creado) VALUES (?, ?, ?, ?, ?)')
    .bind(c.get('site').id, `${b.tipo}:${b.clave}`.slice(0, 500), b.nota.slice(0, 500), quien(c), Date.now())
    .run();
  return c.json({ ok: true });
}

export async function seoDescartes(c: Context<AppEnv>) {
  const r = await c.env.DB.prepare('SELECT clave, nota, quien, creado FROM seo_descartes WHERE site_id = ? ORDER BY creado DESC').bind(c.get('site').id).all();
  return c.json({ descartes: r.results });
}

// ---------- cambios medidos a 28 días

async function medirPagina(env: Env, property: string, dominio: string, url: string, desde: string, hasta: string): Promise<Medida> {
  const ruta = rutaDe(url);
  const r = (await gscQuery(env, property, {
    startDate: desde,
    endDate: hasta,
    dimensions: ['page'],
    dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'contains', expression: ruta === '/' ? dominio : ruta }] }],
    rowLimit: 50,
  })) as GscRows;
  // "contains" also catches /blog/x/otra; keep only the exact path (with or without the trailing slash).
  const limpia = (p: string) => p.replace(/\/$/, '') || '/';
  const rows = (r.rows ?? []).filter((x) => limpia(rutaDe(x.keys[0])) === limpia(ruta));
  let clics = 0;
  let impresiones = 0;
  let pos = 0;
  for (const x of rows) {
    clics += x.clicks;
    impresiones += x.impressions;
    pos += x.position * x.impressions;
  }
  return { clics, impresiones, posicion: impresiones ? Math.round((pos / impresiones) * 10) / 10 : null };
}

export async function seoNuevoCambio(c: Context<AppEnv>) {
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const url = typeof b.url === 'string' ? b.url.trim() : '';
  const que = typeof b.que === 'string' ? b.que.trim() : '';
  const dia = typeof b.dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.dia) ? b.dia : hoyUtc();
  if (!url || !que) return c.json({ error: 'url y que son obligatorios' }, 400);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    'INSERT INTO seo_cambios (id, site_id, url, dia, que, busqueda, tipo, quien, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, c.get('site').id, url.slice(0, 500), dia, que.slice(0, 1000), typeof b.busqueda === 'string' ? b.busqueda.slice(0, 200) : null, typeof b.tipo === 'string' ? b.tipo.slice(0, 30) : null, quien(c), Date.now())
    .run();
  return c.json({ id, seMideEl: ventanas(dia).listoEl }, 201);
}

interface CambioRow {
  id: string;
  url: string;
  dia: string;
  que: string;
  busqueda: string | null;
  tipo: string | null;
  quien: string | null;
  medicion: string | null;
  resultado: 'subio' | 'igual' | 'bajo' | null;
}

/** Measures the changes that are ready and not measured yet (at most 10 per call), then lists them all. */
export async function seoCambios(c: Context<AppEnv>) {
  const site = c.get('site');
  const hoy = hoyUtc();
  const lista = await c.env.DB.prepare('SELECT id, url, dia, que, busqueda, tipo, quien, medicion, resultado FROM seo_cambios WHERE site_id = ? ORDER BY dia DESC, creado DESC')
    .bind(site.id)
    .all<CambioRow>();
  const pendientes = lista.results.filter((x) => !x.resultado && ventanas(x.dia).listoEl <= hoy).slice(0, 10);
  let error: string | null = null;
  if (pendientes.length) {
    const pr = await propiedad(c);
    if (!pr.p) error = pr.error!;
    else {
      for (const x of pendientes) {
        try {
          const v = ventanas(x.dia);
          const [antes, despues] = await Promise.all([
            medirPagina(c.env, pr.p, site.domain, x.url, v.antes.desde, v.antes.hasta),
            medirPagina(c.env, pr.p, site.domain, x.url, v.despues.desde, v.despues.hasta),
          ]);
          const r = resultado(antes, despues);
          x.medicion = JSON.stringify({ antes, despues, ...r });
          x.resultado = r.resultado;
          await c.env.DB.prepare('UPDATE seo_cambios SET medicion = ?, resultado = ? WHERE id = ?').bind(x.medicion, x.resultado, x.id).run();
        } catch (e) {
          error = (e as Error).message;
          break;
        }
      }
    }
  }
  const atorada = new Set(atoradas(lista.results));
  return c.json({
    cambios: lista.results.map((x) => ({
      ...x,
      medicion: x.medicion ? JSON.parse(x.medicion) : null,
      seMideEl: x.resultado ? null : ventanas(x.dia).listoEl,
      atorada: atorada.has(x.url),
    })),
    atoradas: [...atorada],
    error,
  });
}

// ---------- antes y después de una fecha (¿fue la actualización de Google?)

async function actualizaciones(env: Env) {
  const hit = await cacheGet<Incidente[]>(env.DB, 'google:incidentes', DAY);
  if (hit) return juntar(hit);
  try {
    const r = await fetch('https://status.search.google.com/incidents.json', { signal: AbortSignal.timeout(8000) });
    const vivos = r.ok ? ((await r.json()) as Incidente[]) : [];
    await cacheSet(env.DB, 'google:incidentes', vivos);
    return juntar(vivos);
  } catch {
    return juntar([]);
  }
}

export async function seoComparar(c: Context<AppEnv>) {
  const site = c.get('site');
  const dias = Math.min(56, Math.max(7, Number(c.req.query('dias')) || 14));
  const lista = await actualizaciones(c.env);
  let fecha = c.req.query('fecha') ?? '';
  // Without a date: the latest core update that has at least `dias` days of data after it began.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    const tope = isoDay(Date.now() - (dias + 3) * DAY);
    fecha = lista.find((a) => a.tipo === 'core' && a.inicio <= tope)?.inicio ?? isoDay(Date.now() - (dias + 3) * DAY);
  }
  const serie = await c.env.DB.prepare('SELECT date, clicks, impressions FROM gsc_daily WHERE site_id = ? ORDER BY date')
    .bind(site.id)
    .all<{ date: string; clicks: number; impressions: number }>();
  const r = comparar(serie.results, fecha, dias);
  if (!r) return c.json({ error: 'Sin datos de Search Console para esa fecha' }, 404);
  return c.json({
    sitio: { id: site.id, dominio: site.domain },
    fecha,
    dias,
    ...r,
    actualizaciones: enVentana(lista, sumarDias(fecha, -dias), sumarDias(fecha, dias)),
    nota: 'Coincidir en fechas no prueba la causa. Si el cambio queda dentro de lo normal del sitio, no hay que buscarle explicación.',
  });
}

// ---------- indexación

const INSPECT = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

/** URLs worth checking: the top pages by impressions (28 days) and every page changed in 60 days. */
async function candidatas(env: Env, site: Site): Promise<{ url: string; importa: boolean }[]> {
  const range = resolveRange({ period: '30d' }, site.timezone, site.created_at);
  const [top, cambios] = await Promise.all([
    gscTop(env, site, range, 'page'),
    env.DB.prepare('SELECT DISTINCT url FROM seo_cambios WHERE site_id = ? AND dia >= ?').bind(site.id, isoDay(Date.now() - 60 * DAY)).all<{ url: string }>(),
  ]);
  const base = `https://${site.domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  const abs = (u: string) => (/^https?:\/\//.test(u) ? u : base + (u.startsWith('/') ? u : '/' + u));
  const m = new Map<string, boolean>();
  for (const r of top.rows.slice(0, 40)) m.set(abs(r.key), r.clicks > 0);
  for (const r of cambios.results) m.set(abs(r.url), true);
  return [...m].map(([url, importa]) => ({ url, importa }));
}

/** Inspects up to `limite` URLs of the site not checked in the last 6 days. */
export async function revisarIndexacion(env: Env, site: Site, limite = 20) {
  const sa = parseServiceAccount(env.GSC_SERVICE_ACCOUNT);
  if (!sa) return { revisadas: 0, error: 'Search Console no está configurado' };
  const property = await resolveProperty(env, site);
  if (!property) return { revisadas: 0, error: 'Sin propiedad de Search Console' };
  const recientes = await env.DB.prepare('SELECT DISTINCT url FROM seo_indexacion WHERE site_id = ? AND fecha >= ?').bind(site.id, isoDay(Date.now() - 6 * DAY)).all<{ url: string }>();
  const ya = new Set(recientes.results.map((r) => r.url));
  const lista = (await candidatas(env, site)).filter((u) => !ya.has(u.url)).slice(0, limite);
  const hoy = hoyUtc();
  let revisadas = 0;
  for (const u of lista) {
    try {
      const r = await googleFetch<{ inspectionResult?: { indexStatusResult?: Inspeccion } }>(sa, INSPECT, { inspectionUrl: u.url, siteUrl: property, languageCode: 'es-MX' });
      const s = r.inspectionResult?.indexStatusResult ?? {};
      const e = etiquetar(s, { importa: u.importa });
      await env.DB.prepare('INSERT OR REPLACE INTO seo_indexacion (site_id, url, fecha, etiqueta, razon, datos) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(site.id, u.url, hoy, e.etiqueta, e.razon, JSON.stringify(s))
        .run();
      revisadas++;
    } catch (err) {
      return { revisadas, error: (err as Error).message };
    }
  }
  return { revisadas, error: null };
}

/** Daily cron: the site with GSC whose newest check is the oldest gets one batch (keeps subrequests low). */
export async function revisarIndexacionDelDia(env: Env) {
  if (!parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return;
  const r = await env.DB.prepare(
    `SELECT s.*, (SELECT MAX(fecha) FROM seo_indexacion i WHERE i.site_id = s.id) AS ultima FROM sites s ORDER BY ultima IS NOT NULL, ultima LIMIT 5`,
  ).all<Site & { ultima: string | null }>();
  for (const site of r.results) {
    if (site.ultima && site.ultima >= isoDay(Date.now() - 6 * DAY)) return;
    const res = await revisarIndexacion(env, site, 20);
    if (res.revisadas || !res.error) return; // one site per day
  }
}

export async function seoIndexacion(c: Context<AppEnv>) {
  const r = await c.env.DB.prepare('SELECT url, fecha, etiqueta, razon FROM seo_indexacion WHERE site_id = ? AND fecha >= ? ORDER BY fecha DESC')
    .bind(c.get('site').id, isoDay(Date.now() - 120 * DAY))
    .all<{ url: string; fecha: string; etiqueta: Etiqueta; razon: string }>();
  const lista = ultimas(r.results);
  const cuenta = (e: Etiqueta) => lista.filter((x) => x.etiqueta === e).length;
  return c.json({
    resumen: { arreglar: cuenta('arreglar'), revisar: cuenta('revisar'), esperado: cuenta('esperado'), indexada: cuenta('indexada'), nuevas: lista.filter((x) => x.nuevo).length },
    urls: lista,
    nota: 'Un 404 o una redirección es normal: no se bloquea en robots.txt ni se manda a la página principal.',
  });
}

export async function seoRevisarIndexacion(c: Context<AppEnv>) {
  const limite = Math.min(40, Math.max(1, Number(c.req.query('limite')) || 20));
  return c.json(await revisarIndexacion(c.env, c.get('site'), limite));
}
