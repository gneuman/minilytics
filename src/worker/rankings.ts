/**
 * Weekly Google México positions of each site, for the searches it already gets impressions for
 * in Search Console (no invented keyword lists). Uses the DataForSEO door (cached 7 days), so a
 * weekly run pays each search once. ~30 searches per site per week. The searches go through the
 * standard queue: Monday posts them, and each position is saved when its result is collected.
 */
import type { Env, Site } from './env';
import { dfsConfigurado, recoger, serp, type Serp } from './lib/dataforseo';
import { gscTop, isoDay } from './seo';
import { parseServiceAccount } from './lib/google';

const DAY = 86_400_000;
export const BUSQUEDAS_POR_SITIO = 30;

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
  if (!(await dfsConfigurado(env)) || !parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return { omitido: true };
  const now = Date.now();
  const top = await gscTop(env, site, { from: now - 28 * DAY, to: now, granularity: 'day' }, 'query');
  const busquedas = [...top.rows].sort((a, b) => b.impressions - a.impressions).slice(0, BUSQUEDAS_POR_SITIO);
  const hoy = isoDay(now);
  let listas = 0;
  let enCola = 0;
  for (const b of busquedas) {
    try {
      const s = await serp(env, b.key, { quien: 'posiciones', profundidad: 30, alRecoger: { ranking: { siteId: site.id, dominio: site.domain, fecha: hoy } } });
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

/**
 * DataForSEO's SERP can come back "poisoned" (Google's anti-scraper answer: HTTP 200, a full page of
 * results, the real sites missing). Seen 2026-12-11: "gabriel neuman" out of the top 30 while Search
 * Console said 3.6; "backblaze" out while it said 9.5. Idea from Illyism/seo-skills (MIT), dataforseo-serp.
 * A search is `dudosa` when DataForSEO says out (or 10+ places off) and Search Console's average says
 * top 20. Pure.
 */
export function marcarDudosas<T extends { keyword: string; posicion: number | null }>(busquedas: T[], gsc: Map<string, number>) {
  const marcadas = busquedas.map((b) => {
    const g = gsc.get(b.keyword.toLowerCase());
    const enGsc = g != null ? Math.round(g * 10) / 10 : null;
    const dudosa = enGsc != null && enGsc <= 20 && (b.posicion == null || Math.abs(b.posicion - enGsc) > 10);
    return { ...b, enGsc, dudosa };
  });
  const comparables = marcadas.filter((b) => b.enGsc != null && b.enGsc <= 20).length;
  const dudosas = marcadas.filter((b) => b.dudosa).length;
  // Most comparable searches disagree → the whole check is not to be trusted this week.
  return { busquedas: marcadas, dudosas, confiable: comparables === 0 || dudosas * 3 < comparables };
}

/** Latest check per search, with the previous check's position to see if it went up or down. */
export async function posiciones(env: Env, site: Site) {
  const fechas = await env.DB.prepare('SELECT DISTINCT date FROM rankings WHERE site_id = ? ORDER BY date DESC LIMIT 2')
    .bind(site.id)
    .all<{ date: string }>();
  const [ultima, anterior] = fechas.results.map((f) => f.date);
  if (!ultima) return { fecha: null, anterior: null, busquedas: [], dudosas: 0, confiable: true };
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
  // Search Console's average position (last 28 days, cached) to catch poisoned SERPs. Free.
  const now = Date.now();
  const top = await gscTop(env, site, { from: now - 28 * DAY, to: now, granularity: 'day' }, 'query').catch(() => ({ rows: [] as { key: string; position: number }[] }));
  const gsc = new Map(top.rows.map((r) => [r.key.toLowerCase(), r.position]));
  return { fecha: ultima, anterior: anterior ?? null, ...marcarDudosas(busquedas, gsc) };
}

/** Monday cron: positions for every site. */
export async function syncRankingsAll(env: Env) {
  const sites = await env.DB.prepare('SELECT * FROM sites ORDER BY created_at').all<Site>();
  for (const s of sites.results) await syncRankings(env, s).catch(() => {});
}
