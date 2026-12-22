/**
 * SEO con control (GRO-1093): what to touch, what changed and whether it worked, for any site.
 *
 * - GET  /api/v1/seo/oportunidades       Search Console opportunities (lib/oportunidades.ts), free.
 * - POST /api/v1/seo/oportunidades/descartar  {tipo, clave, nota}: never suggested again.
 * - GET|PUT /api/v1/seo/comprador      Who buys here (lib/comprador.ts): orders the opportunities.
 * - GET|POST /api/v1/seo/cambios         Changes per page, measured 28 days before vs after.
 * - GET  /api/v1/seo/comparar            Before vs after a date, with Google's updates in between.
 * - GET  /api/v1/seo/indexacion          What Google says of each URL, labelled; POST …/revisar inspects now.
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { googleFetch, parseServiceAccount } from './lib/google';
import { limpiarComprador, type Comprador } from './lib/comprador';
import { analizar, marcasDe, type Fila } from './lib/oportunidades';
import { comparar, enVentana, juntar, type Incidente } from './lib/google-updates';
import { etiquetar, ultimas, type Etiqueta, type Inspeccion } from './lib/indexacion';
import { atoradas, juzgar, resultado, sumarDias, ventanas, type Medida, type Resultado } from './lib/medir-cambios';
import { cacheGet, cacheSet, gscQuery, isoDay, resolveProperty } from './seo';
import { resolver } from './lib/redirects';
import { redirectsDe } from './redirects';

const DAY = 86_400_000;
const quien = (c: Context<AppEnv>) => (c.req.header('x-quien') || c.req.query('quien') || 'api').slice(0, 40);
const hoyUtc = () => isoDay(Date.now());

type GscRows = { rows?: { keys: string[]; clicks: number; impressions: number; position: number }[] };

/** Query × page (or page only) rows for [desde, hasta], cached 12 h. */
export async function filas(env: Env, site: Site, property: string, desde: string, hasta: string, dims: string[]): Promise<Fila[]> {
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

/** The site's Search Console property, or why there isn't one (in words a person can act on). */
export async function propiedadDe(env: Env, site: Site): Promise<{ p?: string; error?: string }> {
  if (!parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return { error: 'Search Console no está configurado en Minilytics' };
  const p = await resolveProperty(env, site);
  if (!p) return { error: `La cuenta de servicio no ve el Search Console de ${site.domain}: hay que darla de alta como usuario de la propiedad` };
  return { p };
}
const propiedad = (c: Context<AppEnv>) => propiedadDe(c.env, c.get('site'));

// ---------- quién compra

/** Who buys on the site, or null when nobody has set it (or the table isn't there yet). */
export async function compradorDe(env: Env, siteId: string): Promise<Comprador | null> {
  const r = await env.DB.prepare('SELECT datos FROM seo_comprador WHERE site_id = ?').bind(siteId).first<{ datos: string }>().catch(() => null);
  return r ? limpiarComprador(JSON.parse(r.datos)) : null;
}

export async function seoComprador(c: Context<AppEnv>) {
  return c.json({ comprador: await compradorDe(c.env, c.get('site').id) });
}

/** Replaces the whole list. Empty lists turn it off (order by clicks again). */
export async function seoGuardarComprador(c: Context<AppEnv>) {
  const b = await c.req.json<unknown>().catch(() => null);
  if (!b || typeof b !== 'object' || !['venta', 'temas', 'fuera'].some((k) => Array.isArray((b as Record<string, unknown>)[k])))
    return c.json({ error: 'Manda venta (rutas de las páginas que venden), temas y fuera (palabras): al menos una lista' }, 400);
  const comprador = limpiarComprador(b);
  const id = c.get('site').id;
  if (!comprador) await c.env.DB.prepare('DELETE FROM seo_comprador WHERE site_id = ?').bind(id).run();
  else
    await c.env.DB.prepare('INSERT OR REPLACE INTO seo_comprador (site_id, datos, actualizado, quien) VALUES (?, ?, ?, ?)')
      .bind(id, JSON.stringify(comprador), Date.now(), quien(c))
      .run();
  return c.json({ ok: true, comprador });
}

// ---------- oportunidades

/**
 * Search Console opportunities of a site for the last `dias` days against the `dias` before. Shared by
 * the API and the flujos (plan del mes, reporte semanal). Throws with Google's own words if it fails.
 */
export async function oportunidadesDe(env: Env, site: Site, property: string, o: { dias?: number; marcas?: string[]; min?: number; limite?: number } = {}) {
  const dias = Math.min(90, Math.max(7, o.dias || 28));
  const fin = Date.now() - 3 * DAY; // Search Console needs ~3 days
  const hasta = isoDay(fin);
  const desde = isoDay(fin - (dias - 1) * DAY);
  const aHasta = isoDay(fin - dias * DAY);
  const aDesde = isoDay(fin - (2 * dias - 1) * DAY);
  const [actual, anterior, pagA, pagB, desc, redirects, comprador] = await Promise.all([
    filas(env, site, property, desde, hasta, ['query', 'page']),
    filas(env, site, property, aDesde, aHasta, ['query', 'page']),
    filas(env, site, property, desde, hasta, ['page']),
    filas(env, site, property, aDesde, aHasta, ['page']),
    env.DB.prepare('SELECT clave FROM seo_descartes WHERE site_id = ?').bind(site.id).all<{ clave: string }>(),
    redirectsDe(env.DB, site.id),
    compradorDe(env, site.id),
  ]);
  // A 301'd URL counts inside the page it lands on: the old and new URL are not cannibalizing each
  // other, and the old one "fading" is the redirect working.
  const mapa = new Map(redirects.map((x) => [x.desde, x.hacia]));
  const destino = (fs: Fila[]) => (mapa.size ? fs.map((f) => ({ ...f, page: resolver(mapa, f.page).destino })) : fs);
  const r = analizar(destino(actual), destino(anterior), {
    marcas: marcasDe(site.domain, o.marcas ?? []),
    minImpresiones: o.min,
    limite: Math.min(100, o.limite || 20),
    descartes: new Set(desc.results.map((d) => d.clave)),
    comprador,
  }, { actual: destino(pagA), anterior: destino(pagB) });
  return { periodo: { desde, hasta, anterior: { desde: aDesde, hasta: aHasta } }, dias, orden: comprador ? ('comprador' as const) : ('clics' as const), ...r };
}

export async function seoOportunidades(c: Context<AppEnv>) {
  const site = c.get('site');
  const pr = await propiedad(c);
  if (!pr.p) return c.json({ error: pr.error }, 409);
  try {
    const { dias: _d, ...r } = await oportunidadesDe(c.env, site, pr.p, {
      dias: Number(c.req.query('dias')) || 28,
      marcas: (c.req.query('marca') ?? '').split(',').filter(Boolean),
      min: Number(c.req.query('min')) || undefined,
      limite: Number(c.req.query('limite')) || 20,
    });
    return c.json({
      sitio: { id: site.id, dominio: site.domain },
      ...r,
      nota: 'clicsExtra es un estimado con la curva de CTR del propio sitio (o una genérica donde tiene pocos datos), no una promesa. nivel: 3 página que vende, 2 tema del cliente ideal, 1 neutral, 0 no compra aquí; se configura en PUT /api/v1/seo/comprador.',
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
    rowLimit: 1000,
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
  resultado: Resultado | null;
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
  const juzgados = lista.results.map((x) => ({ ...x, ...juzgar(x.medicion, x.resultado) }));
  const atorada = new Set(atoradas(juzgados));
  const google = juzgados.some((x) => x.resultado) ? await actualizaciones(c.env) : [];
  return c.json({
    cambios: juzgados.map((x) => {
      const v = ventanas(x.dia);
      return {
        ...x,
        seMideEl: x.resultado ? null : v.listoEl,
        atorada: atorada.has(x.url),
        // Google's updates between the first and last measured day: the result may be theirs, not the change's.
        actualizaciones: x.resultado ? enVentana(google, v.antes.desde, v.despues.hasta).map(({ nombre, tipo, inicio, fin }) => ({ nombre, tipo, inicio, fin })) : [],
      };
    }),
    atoradas: [...atorada],
    error,
    nota: 'poco_trafico = menos de 10 clics entre las dos ventanas: no se puede decir si funcionó. Con actualizaciones de Google en las fechas, el resultado puede ser de Google y no del cambio.',
  });
}

// ---------- antes y después de una fecha (¿fue la actualización de Google?)

export async function actualizaciones(env: Env) {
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
async function candidatas(env: Env, site: Site, property: string, limite: number): Promise<{ url: string; importa: boolean }[]> {
  const fin = Date.now() - 3 * DAY;
  // Full URLs as Search Console has them, so each one is inside the property (www or not).
  const [top, cambios] = await Promise.all([
    gscQuery(env, property, { startDate: isoDay(fin - 27 * DAY), endDate: isoDay(fin), dimensions: ['page'], rowLimit: 40 }) as Promise<GscRows>,
    env.DB.prepare('SELECT DISTINCT url FROM seo_cambios WHERE site_id = ? AND dia >= ?').bind(site.id, isoDay(Date.now() - 60 * DAY)).all<{ url: string }>(),
  ]);
  const filas = top.rows ?? [];
  // The origin for paths: the property's own (URL-prefix), else the one Search Console uses most.
  let base = /^https?:\/\//.test(property) ? new URL(property).origin : '';
  if (!base) {
    const cuenta = new Map<string, number>();
    for (const r of filas) {
      try {
        const o = new URL(r.keys[0]).origin;
        cuenta.set(o, (cuenta.get(o) ?? 0) + 1);
      } catch {
        /* skip */
      }
    }
    base = [...cuenta].sort((a, b) => b[1] - a[1])[0]?.[0] ?? `https://${site.domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  }
  const abs = (u: string) => (/^https?:\/\//.test(u) ? u : base + (u.startsWith('/') ? u : '/' + u));
  const m = new Map<string, boolean>();
  // Changed pages first: they matter most and are fewer.
  for (const r of cambios.results) m.set(abs(r.url), true);
  for (const r of filas) if (!m.has(r.keys[0])) m.set(r.keys[0], r.clicks > 0);
  return [...m].slice(0, Math.max(limite * 3, 60)).map(([url, importa]) => ({ url, importa }));
}

/** Inspects up to `limite` URLs of the site not checked in the last 6 days. */
export async function revisarIndexacion(env: Env, site: Site, limite = 20) {
  const sa = parseServiceAccount(env.GSC_SERVICE_ACCOUNT);
  if (!sa) return { revisadas: 0, error: 'Search Console no está configurado' };
  const property = await resolveProperty(env, site);
  if (!property) return { revisadas: 0, error: 'Sin propiedad de Search Console' };
  const recientes = await env.DB.prepare('SELECT DISTINCT url FROM seo_indexacion WHERE site_id = ? AND fecha >= ?').bind(site.id, isoDay(Date.now() - 6 * DAY)).all<{ url: string }>();
  const ya = new Set(recientes.results.map((r) => r.url));
  const lista = (await candidatas(env, site, property, limite)).filter((u) => !ya.has(u.url)).slice(0, limite);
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

/**
 * Daily cron: one site per day, the one tried longest ago (a site without Search Console also gets
 * its attempt recorded, so it moves to the back and never blocks the rest). A small batch (8) keeps
 * the run under the free plan's 50 subrequests next to the daily sync.
 */
export async function revisarIndexacionDelDia(env: Env, limite = 8) {
  if (!parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return;
  const [sitios, intentos] = await Promise.all([
    env.DB.prepare('SELECT * FROM sites').all<Site>(),
    env.DB.prepare("SELECT key, value FROM seo_cache WHERE key LIKE 'idx:intento:%'").all<{ key: string; value: string }>(),
  ]);
  const ultimo = new Map(intentos.results.map((r) => [r.key.slice('idx:intento:'.length), JSON.parse(r.value) as string]));
  const hace6 = isoDay(Date.now() - 6 * DAY);
  const site = sitios.results
    .map((s) => ({ s, u: ultimo.get(s.id) ?? '' }))
    .filter((x) => x.u < hace6)
    .sort((a, b) => (a.u < b.u ? -1 : a.u > b.u ? 1 : 0))[0]?.s;
  if (!site) return;
  await cacheSet(env.DB, `idx:intento:${site.id}`, hoyUtc());
  await revisarIndexacion(env, site, limite);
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
