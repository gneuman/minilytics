/**
 * Weekly Google México positions of each site, for the searches it already gets impressions for
 * in Search Console (no invented keyword lists). Uses the DataForSEO door (cached 7 days), so a
 * weekly run pays each search once. ~30 searches per site per week.
 */
import type { Env, Site } from './env';
import { dfsConfigurado, serp } from './lib/dataforseo';
import { gscTop, isoDay } from './seo';
import { parseServiceAccount } from './lib/google';

const DAY = 86_400_000;
export const BUSQUEDAS_POR_SITIO = 30;

const mismoDominio = (dominio: string, sitio: string) => {
  const d = dominio.toLowerCase().replace(/^www\./, '');
  const s = sitio.toLowerCase().replace(/^www\./, '');
  return d === s || d.endsWith('.' + s);
};

export async function syncRankings(env: Env, site: Site) {
  if (!dfsConfigurado(env) || !parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return { omitido: true };
  const now = Date.now();
  const top = await gscTop(env, site, { from: now - 28 * DAY, to: now, granularity: 'day' }, 'query');
  const busquedas = [...top.rows].sort((a, b) => b.impressions - a.impressions).slice(0, BUSQUEDAS_POR_SITIO);
  const hoy = isoDay(now);
  let revisadas = 0;
  for (const b of busquedas) {
    try {
      const s = await serp(env, b.key, { quien: 'posiciones', profundidad: 30 });
      const mio = s.organicos.find((o) => mismoDominio(o.dominio, site.domain));
      await env.DB.prepare(
        `INSERT OR REPLACE INTO rankings (site_id, date, keyword, position, url, top3) VALUES (?, ?, ?, ?, ?, ?)`,
      )
        .bind(site.id, hoy, s.keyword, mio?.posicion ?? null, mio?.url ?? null, JSON.stringify(s.organicos.slice(0, 3)))
        .run();
      revisadas++;
    } catch {
      break; // budget reached or DataForSEO down: stop for this run, the next one continues
    }
  }
  return { revisadas, de: busquedas.length };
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
