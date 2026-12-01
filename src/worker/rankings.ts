/**
 * Weekly Google positions of each site (in its market: Google México in Spanish unless the site says
 * otherwise), for the searches it already gets impressions for in Search Console plus the fixed
 * searches set in its settings (for a site without Search Console yet, or a client's target list). Uses the DataForSEO door (cached 7 days), so a
 * weekly run pays each search once. ~30 searches per site per week. The searches go through the
 * standard queue: Monday posts them, and each position is saved when its result is collected.
 */
import type { Env, Site } from './env';
import { dfsConfigurado, mercadoDe, recoger, serp, type Serp } from './lib/dataforseo';
import { gscTop, isoDay } from './seo';
import { parseServiceAccount } from './lib/google';

const DAY = 86_400_000;
export const BUSQUEDAS_POR_SITIO = 30;
/** Most fixed searches a site can track on top of Search Console's. */
export const BUSQUEDAS_FIJAS_MAX = 50;

/** The site's fixed searches: one per line, trimmed, lower-cased, no repeats. */
export function busquedasFijas(texto: string | null | undefined): string[] {
  const lineas = String(texto ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 200))
    .filter(Boolean);
  return [...new Set(lineas)].slice(0, BUSQUEDAS_FIJAS_MAX);
}

const mismoDominio = (dominio: string, sitio: string) => {
  const d = dominio.toLowerCase().replace(/^www\./, '');
  const s = sitio.toLowerCase().replace(/^www\./, '');
  return d === s || d.endsWith('.' + s);
};

async function guardarPosicion(env: Env, siteId: string, dominio: string, fecha: string, s: Serp) {
  const mio = s.organicos.find((o) => mismoDominio(o.dominio, dominio));
  await env.DB.prepare(`INSERT OR REPLACE INTO rankings (site_id, date, keyword, position, url, top3) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(siteId, fecha, s.keyword, mio?.posicion ?? null, mio?.url ?? null, JSON.stringify(s.organicos.slice(0, 3)))
    .run();
}

export async function syncRankings(env: Env, site: Site) {
  if (!(await dfsConfigurado(env))) return { omitido: true };
  const fijas = busquedasFijas(site.seo_busquedas);
  const conGsc = !!parseServiceAccount(env.GSC_SERVICE_ACCOUNT);
  if (!conGsc && !fijas.length) return { omitido: true };
  const now = Date.now();
  let deGsc: string[] = [];
  if (conGsc) {
    try {
      const top = await gscTop(env, site, { from: now - 28 * DAY, to: now, granularity: 'day' }, 'query');
      deGsc = [...top.rows].sort((a, b) => b.impressions - a.impressions).slice(0, BUSQUEDAS_POR_SITIO).map((r) => r.key);
    } catch {
      deGsc = []; // the site's Search Console isn't reachable: track the fixed searches anyway
    }
  }
  const busquedas = [...new Set([...fijas, ...deGsc])];
  const mercado = mercadoDe(site);
  const hoy = isoDay(now);
  let listas = 0;
  let enCola = 0;
  for (const b of busquedas) {
    try {
      const s = await serp(env, b, { quien: 'posiciones', profundidad: 30, mercado, alRecoger: { ranking: { siteId: site.id, dominio: site.domain, fecha: hoy } } });
      if ('pendiente' in s) enCola++;
      else {
        await guardarPosicion(env, site.id, site.domain, hoy, s);
        listas++;
      }
    } catch {
      break; // budget reached or DataForSEO down: stop for this run, the next one continues
    }
  }
  return { listas, enCola, de: busquedas.length };
}

/** Collects the queued DataForSEO tasks and saves the weekly positions that were waiting. */
export function recogerTodo(env: Env, fetcher?: typeof fetch) {
  return recoger(env, {
    fetcher,
    alListo: async (t, r) => {
      const rk = t.datos?.ranking;
      if (t.tipo === 'serp' && rk?.siteId) await guardarPosicion(env, rk.siteId, rk.dominio, rk.fecha, r as Serp);
    },
  });
}

/** Latest check per search, with the previous check's position to see if it went up or down. */
export async function posiciones(env: Env, site: Site) {
  const fechas = await env.DB.prepare('SELECT DISTINCT date FROM rankings WHERE site_id = ? ORDER BY date DESC LIMIT 2')
    .bind(site.id)
    .all<{ date: string }>();
  const [ultima, anterior] = fechas.results.map((f) => f.date);
  if (!ultima) return { fecha: null, anterior: null, busquedas: [] };
  const [a, b] = await env.DB.batch([
    env.DB.prepare('SELECT keyword, position, url, top3 FROM rankings WHERE site_id = ? AND date = ?').bind(site.id, ultima),
    env.DB.prepare('SELECT keyword, position FROM rankings WHERE site_id = ? AND date = ?').bind(site.id, anterior ?? ''),
  ]);
  const antes = new Map((b.results as { keyword: string; position: number | null }[]).map((r) => [r.keyword, r.position]));
  const busquedas = (a.results as { keyword: string; position: number | null; url: string | null; top3: string }[])
    .map((r) => ({
      keyword: r.keyword,
      posicion: r.position,
      antes: antes.has(r.keyword) ? antes.get(r.keyword)! : undefined,
      url: r.url,
      top3: (() => {
        try {
          return JSON.parse(r.top3);
        } catch {
          return [];
        }
      })(),
    }))
    .sort((x, y) => (x.posicion ?? 999) - (y.posicion ?? 999));
  return { fecha: ultima, anterior: anterior ?? null, busquedas };
}

/** Monday cron: positions for every site. */
export async function syncRankingsAll(env: Env) {
  const sites = await env.DB.prepare('SELECT * FROM sites ORDER BY created_at').all<Site>();
  for (const s of sites.results) await syncRankings(env, s).catch(() => {});
}
