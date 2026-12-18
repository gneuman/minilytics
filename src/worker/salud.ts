/**
 * Salud del sitio (INT-2287): junta los datos del reporte mensual. Rastrea hasta 20 páginas (gratis),
 * sigue sus redirecciones y revisa los enlaces internos que no rastreó, dentro de un tope de pedidos;
 * mide 3 páginas clave con Lighthouse y lee los backlinks (DataForSEO, con tope y créditos).
 * Las reglas viven en lib/salud.ts. n8n lo dispara el día 2 de cada mes (POST /api/v1/flujos/salud_mes/correr).
 */
import type { Env, Site } from './env';
import { DfsError, enVivo, type Owner } from './lib/dataforseo';
import {
  MAX_PAGINAS,
  MAX_VELOCIDAD,
  canonicalDeCabecera,
  controlSalud,
  destinosPorRevisar,
  enlacesInternos,
  escogerPaginas,
  leerBacklinks,
  leerLighthouse,
  leerPagina,
  leerSitemap,
  reporteSalud,
  tareaBacklinks,
  tareaLighthouse,
  type Backlinks,
  type DestinoRevisado,
  type PaginaRevisada,
  type Velocidad,
} from './lib/salud';
import { nombreMes } from './lib/flujos';
import { prepagar } from './creditos';
import { cacheGet, cacheSet } from './seo';
import { breakdown } from './stats';
import { tzOffset } from './lib/time';

const DAY = 86_400_000;
/** Worst case of one run in DataForSEO: 3 Lighthouse (~$0.005) + 1 backlinks summary (~$0.02–0.05). */
export const MAXIMO_SALUD_USD = 0.08;
const UA = 'Mozilla/5.0 (compatible; Minilytics-Salud/1.0; +https://minilytics.gneuman.workers.dev)';
const ownerDe = (site: Site): Owner => (site.client_id ? `client:${site.client_id}` : 'admin');
/**
 * Extra requests per run, beyond the 20 pages: redirect hops first, then internal links not crawled.
 * The free Workers plan allows 50 subrequests: sitemap (≤3) + 20 pages + 3 Lighthouse + 1 backlinks
 * + these 15 = 42 at most, with room to spare.
 */
export const MAX_EXTRA = 15;
/** Hops followed per redirect before calling it a chain and stopping. */
const MAX_SALTOS = 4;

interface Respuesta {
  estado: number;
  destino: string | null;
  html: string | null;
  ms: number;
  link: string | null;
  xRobots: string | null;
}

async function pedir(url: string, manual = true): Promise<Respuesta> {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { redirect: manual ? 'manual' : 'follow', headers: { 'User-Agent': UA, Accept: 'text/html,application/xml' }, signal: AbortSignal.timeout(10_000) });
    const ms = Date.now() - t0;
    const destino = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    const tipo = r.headers.get('content-type') ?? '';
    const html = r.status < 300 && /html|xml/i.test(tipo) ? (await r.text()).slice(0, 600_000) : null;
    if (!html) await r.body?.cancel();
    return { estado: r.status, destino: destino ? new URL(destino, url).toString() : null, html, ms, link: r.headers.get('link'), xRobots: r.headers.get('x-robots-tag') };
  } catch {
    return { estado: 0, destino: null, html: null, ms: Date.now() - t0, link: null, xRobots: null };
  }
}

/** Shared count of the extra requests of one run. */
const tope = (max: number) => {
  let quedan = max;
  return { hay: () => quedan > 0, usar: () => quedan-- };
};

/** Follows a redirect hop by hop (within the cap) to find chains and loops. */
async function seguir(inicio: string, primero: string, extra: ReturnType<typeof tope>) {
  const saltos = [primero];
  const vistas = new Set([inicio]);
  let estado: number | undefined;
  let actual = primero;
  while (extra.hay() && saltos.length <= MAX_SALTOS) {
    if (vistas.has(actual)) return { saltos, estadoFinal: estado, bucle: true };
    vistas.add(actual);
    extra.usar();
    const r = await pedir(actual);
    estado = r.estado;
    if (!r.destino) return { saltos, estadoFinal: estado, bucle: false };
    saltos.push(r.destino);
    actual = r.destino;
  }
  return { saltos, estadoFinal: estado, bucle: vistas.has(actual) };
}

/** The pages to check: the sitemap's (following one level of index), or the links on the home page. */
async function paginasDelSitio(dominio: string): Promise<{ urls: string[]; origen: 'sitemap' | 'portada'; base: string }> {
  let base = `https://${dominio}`;
  const sm = await pedir(`${base}/sitemap.xml`, false);
  if (sm.html) {
    let { indice, urls } = leerSitemap(sm.html);
    if (indice) {
      // Up to 2 child sitemaps: the first ones are usually pages and posts.
      const hijos = await Promise.all(urls.slice(0, 2).map((u) => pedir(u, false)));
      urls = hijos.flatMap((h) => (h.html ? leerSitemap(h.html).urls : []));
    }
    // The home in the form the site itself uses (www or not), so it isn't reported as a redirect.
    const propia = escogerPaginas(urls, dominio, 1)[0];
    if (propia) base = new URL(propia).origin;
    const escogidas = escogerPaginas([base + '/', ...urls], dominio);
    if (escogidas.length > 1) return { urls: escogidas, origen: 'sitemap', base };
  }
  const home = await pedir(base + '/', false);
  return { urls: escogerPaginas([base + '/', ...(home.html ? enlacesInternos(home.html, base + '/') : [])], dominio), origen: 'portada', base };
}

async function rastrear(urls: string[], extra: ReturnType<typeof tope>): Promise<PaginaRevisada[]> {
  const out: PaginaRevisada[] = [];
  // 5 at a time: fast, without hammering the site.
  for (let i = 0; i < urls.length; i += 5) {
    const lote = await Promise.all(
      urls.slice(i, i + 5).map(async (url): Promise<PaginaRevisada> => {
        const r = await pedir(url);
        return {
          url,
          estado: r.estado,
          destino: r.destino,
          ms: r.ms,
          canonicalHttp: canonicalDeCabecera(r.link, url),
          noindexHttp: /noindex/i.test(r.xRobots ?? ''),
          lectura: r.html ? leerPagina(r.html, url) : null,
        };
      }),
    );
    out.push(...lote);
  }
  // Redirects one by one, so the cap is respected.
  for (const p of out) if (p.destino && p.estado >= 300 && p.estado < 400 && extra.hay()) Object.assign(p, await seguir(p.url, p.destino, extra));
  return out;
}

/** Internal links the crawl didn't reach, the most linked first, while the cap allows. */
async function revisarDestinos(paginas: PaginaRevisada[], extra: ReturnType<typeof tope>): Promise<DestinoRevisado[]> {
  const urls: string[] = [];
  for (const u of destinosPorRevisar(paginas, MAX_EXTRA)) {
    if (!extra.hay()) break;
    extra.usar();
    urls.push(u);
  }
  const out: DestinoRevisado[] = [];
  for (let i = 0; i < urls.length; i += 5) out.push(...(await Promise.all(urls.slice(i, i + 5).map(async (url) => ({ url, estado: (await pedir(url)).estado })))));
  return out;
}

/** Key pages for Lighthouse: home plus the most visited of the month (Minilytics), among the ones that answered 200. */
async function paginasClave(env: Env, site: Site, base: string, sanas: string[]): Promise<string[]> {
  const to = Date.now();
  const from = to - 28 * DAY;
  let top: string[] = [];
  try {
    const rows = await breakdown({ db: env.DB, site, range: { from, to, granularity: 'day' }, filters: {}, offset: tzOffset(site.timezone, from) }, 'page', 10);
    top = rows.map((r) => r.label).filter((l): l is string => !!l);
  } catch {
    /* no visits yet: home and the first pages */
  }
  const deTop = top.map((p) => new URL(p, base).toString()).filter((u) => sanas.includes(u));
  // Only pages that answered 200: Lighthouse on a broken page is money spent on nothing.
  return [...new Set([base + '/', ...deTop, ...sanas])].filter((u) => sanas.includes(u)).slice(0, MAX_VELOCIDAD);
}

const mesAnterior = (mes: string) => {
  const [y, m] = mes.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

export async function correrSalud(env: Env, site: Site, hoy: string) {
  const owner = ownerDe(site);
  const mes = hoy.slice(0, 7);
  // Antes de cobrar y de rastrear: si los chequeos no marcan la página rota de control, no hay corrida.
  controlSalud();
  // Prepaid: the maximum leaves the client's credits before any fetch; what isn't used comes back.
  const pago = await prepagar(env, site, MAXIMO_SALUD_USD, 'Salud del sitio', `salud:${site.id}:${mes}`);
  let costo = 0;
  try {
    const r = await medirSalud(env, site, hoy, owner, (c) => (costo += c));
    await pago.cerrar(costo);
    return r;
  } catch (e) {
    // No report, no charge: everything goes back.
    await pago.cerrar(0);
    throw e;
  }
}

async function medirSalud(env: Env, site: Site, hoy: string, owner: Owner, gasto: (usd: number) => void) {
  const { urls, origen, base } = await paginasDelSitio(site.domain);
  const extra = tope(MAX_EXTRA);
  const paginas = await rastrear(urls.slice(0, MAX_PAGINAS), extra);
  const destinos = await revisarDestinos(paginas, extra);
  const sanas = paginas.filter((p) => p.estado >= 200 && p.estado < 300).map((p) => p.url);

  let costo = 0;
  const velocidad: Velocidad[] = [];
  let velocidadError: string | null = null;
  for (const url of await paginasClave(env, site, base, sanas)) {
    try {
      const r = await enVivo(env, 'on_page/lighthouse/live/json', tareaLighthouse(url), { quien: 'salud', owner, maximoUsd: 0.01 });
      costo += r.costo;
      gasto(r.costo);
      velocidad.push(leerLighthouse(r.resultado, url));
    } catch (e) {
      velocidadError = (e as Error).message;
      if (e instanceof DfsError && (e.status === 503 || e.status === 429)) break; // no key or over the cap: don't keep trying
    }
  }

  const mes = hoy.slice(0, 7);
  let backlinks: Backlinks | null = null;
  let backlinksError: string | null = null;
  try {
    const r = await enVivo(env, 'backlinks/summary/live', tareaBacklinks(site.domain), { quien: 'salud', owner, maximoUsd: 0.06 });
    costo += r.costo;
    gasto(r.costo);
    backlinks = leerBacklinks(r.resultado);
    await cacheSet(env.DB, `salud:backlinks:${site.id}:${mes}`, backlinks);
  } catch (e) {
    backlinksError = (e as Error).message;
  }
  const backlinksAntes = await cacheGet<Backlinks>(env.DB, `salud:backlinks:${site.id}:${mesAnterior(mes)}`, 400 * DAY);

  return reporteSalud({ hoy, mesNombre: nombreMes(mes), dominio: site.domain, origen, paginas, destinos, velocidad, velocidadError: velocidad.length ? null : velocidadError, backlinks, backlinksAntes, backlinksError, costoUsd: costo });
}
