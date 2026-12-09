/**
 * SEO data next to the analytics: Google Search Console (clicks, impressions, CTR, position,
 * top queries and pages) and the Ahrefs Domain Rating (free API, DR3 and the new DR4).
 *
 * Search Console daily totals are stored in `gsc_daily` (backfilled 16 months on the first sync),
 * so the charts show search history from before Minilytics was installed. Top queries/pages are
 * fetched on demand and cached in `seo_cache` for a few hours.
 */
import type { Env, Site } from './env';
import { googleFetch, parseServiceAccount } from './lib/google';
import { tzOffset, type Range } from './lib/time';
import { agrupar, type FilaAgrupada } from './lib/redirects';
import { redirectsDe, versionRedirects } from './redirects';

const DAY = 86_400_000;
const GSC = 'https://www.googleapis.com/webmasters/v3';
const SYNC_EVERY = 6 * 3_600_000;
const TOP_TTL = 6 * 3_600_000;
const BACKFILL_DAYS = 485; // Search Console keeps 16 months

export const isoDay = (ts: number, offset = 0) => new Date(ts + offset).toISOString().slice(0, 10);

// ---------- small cache table

export async function cacheGet<T>(db: D1Database, key: string, ttl: number): Promise<T | null> {
  const row = await db.prepare('SELECT value, fetched_at FROM seo_cache WHERE key = ?').bind(key).first<{ value: string; fetched_at: number }>();
  if (!row || Date.now() - row.fetched_at > ttl) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export async function cacheSet(db: D1Database, key: string, value: unknown) {
  await db
    .prepare('INSERT INTO seo_cache (key, value, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at')
    .bind(key, JSON.stringify(value), Date.now())
    .run();
}

// ---------- Search Console

export interface GscProperty {
  siteUrl: string;
  permissionLevel: string;
}

/** Properties the service account can read (cached 1h). */
export async function gscProperties(env: Env, force = false): Promise<GscProperty[]> {
  const sa = parseServiceAccount(env.GSC_SERVICE_ACCOUNT);
  if (!sa) return [];
  if (!force) {
    const hit = await cacheGet<GscProperty[]>(env.DB, 'gsc:properties', 3_600_000);
    if (hit) return hit;
  }
  const data = await googleFetch<{ siteEntry?: GscProperty[] }>(sa, `${GSC}/sites`);
  const list = (data.siteEntry ?? []).filter((p) => p.permissionLevel !== 'siteUnverifiedUser');
  await cacheSet(env.DB, 'gsc:properties', list);
  return list;
}

/** The site's own property, or the best match for its domain among the readable ones. */
export function matchProperty(domain: string, props: GscProperty[]): string | null {
  const d = domain.toLowerCase().replace(/^www\./, '');
  const prefs = [`sc-domain:${d}`, `https://${d}/`, `https://www.${d}/`, `http://${d}/`, `http://www.${d}/`];
  for (const p of prefs) if (props.some((x) => x.siteUrl === p)) return p;
  return null;
}

export async function resolveProperty(env: Env, site: Site & { gsc_property?: string | null }): Promise<string | null> {
  if (site.gsc_property) return site.gsc_property;
  return matchProperty(site.domain, await gscProperties(env));
}

export function gscQuery(env: Env, property: string, body: Record<string, unknown>) {
  const sa = parseServiceAccount(env.GSC_SERVICE_ACCOUNT)!;
  return googleFetch<{ rows?: { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[] }>(
    sa,
    `${GSC}/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { dataState: 'all', ...body },
  );
}

interface SyncState {
  at: number;
  property: string | null;
  error: string | null;
}

/**
 * Pull daily totals into gsc_daily. The first run backfills 16 months; later runs re-read the
 * last 10 days (Search Console revises recent days). Skipped if synced in the last 6 hours.
 */
export async function syncGsc(env: Env, site: Site, force = false): Promise<SyncState> {
  const key = `gsc:sync:${site.id}`;
  if (!parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return { at: Date.now(), property: null, error: null };
  if (!force) {
    const hit = await cacheGet<SyncState>(env.DB, key, SYNC_EVERY);
    if (hit) return hit;
  }
  let state: SyncState;
  try {
    const property = await resolveProperty(env, site);
    if (!property) {
      state = { at: Date.now(), property: null, error: 'no-property' };
    } else {
      const has = await env.DB.prepare('SELECT COUNT(*) AS n FROM gsc_daily WHERE site_id = ?').bind(site.id).first<{ n: number }>();
      const days = has?.n ? 10 : BACKFILL_DAYS;
      const now = Date.now();
      const data = await gscQuery(env, property, {
        startDate: isoDay(now - days * DAY),
        endDate: isoDay(now),
        dimensions: ['date'],
        rowLimit: 25000,
      });
      const rows = data.rows ?? [];
      const stmt = env.DB.prepare(
        `INSERT INTO gsc_daily (site_id, date, clicks, impressions, position) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(site_id, date) DO UPDATE SET clicks = excluded.clicks, impressions = excluded.impressions, position = excluded.position`,
      );
      for (let i = 0; i < rows.length; i += 50) {
        await env.DB.batch(rows.slice(i, i + 50).map((r) => stmt.bind(site.id, r.keys[0], r.clicks, r.impressions, r.position)));
      }
      state = { at: Date.now(), property, error: null };
    }
  } catch (e) {
    state = { at: Date.now(), property: null, error: (e as Error).message.slice(0, 300) };
  }
  await cacheSet(env.DB, key, state);
  return state;
}

export interface GscKpis {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

function sumKpis(rows: { clicks: number; impressions: number; position: number }[]): GscKpis {
  let clicks = 0;
  let impressions = 0;
  let pos = 0;
  for (const r of rows) {
    clicks += r.clicks;
    impressions += r.impressions;
    pos += r.position * r.impressions;
  }
  return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? pos / impressions : 0 };
}

/** Day labels from..to (exclusive) in site time. */
function dayLabels(from: number, to: number, offset: number): string[] {
  const out: string[] = [];
  for (let t = from; t < to; t += DAY) {
    const l = isoDay(t, offset);
    if (out[out.length - 1] !== l) out.push(l);
  }
  return out;
}

export async function drSummary(env: Env, site: Site) {
  const res = await env.DB.prepare('SELECT date, version, dr FROM domain_ratings WHERE site_id = ? ORDER BY date')
    .bind(site.id)
    .all<{ date: string; version: string; dr: number }>();
  const byDate = new Map<string, { date: string; dr3: number | null; dr4: number | null }>();
  for (const r of res.results) {
    const e = byDate.get(r.date) ?? { date: r.date, dr3: null, dr4: null };
    if (r.version === 'dr3') e.dr3 = r.dr;
    if (r.version === 'dr4') e.dr4 = r.dr;
    byDate.set(r.date, e);
  }
  const history = [...byDate.values()];
  const last = (v: 'dr3' | 'dr4') => [...history].reverse().find((h) => h[v] !== null) ?? null;
  const l4 = last('dr4');
  const l3 = last('dr3');
  // Reading about 30 days before the latest one, to show the trend.
  const before = (v: 'dr3' | 'dr4', date?: string) => {
    if (!date) return null;
    const cutoff = isoDay(Date.parse(date) - 28 * DAY);
    return [...history].reverse().find((h) => h.date <= cutoff && h[v] !== null)?.[v] ?? history.find((h) => h[v] !== null)?.[v] ?? null;
  };
  const state = await cacheGet<{ error: string | null }>(env.DB, `dr:state:${site.id}`, 7 * DAY);
  return {
    configured: !!env.AHREFS_API_KEY,
    error: state?.error ?? null,
    dr4: l4?.dr4 ?? null,
    dr3: l3?.dr3 ?? null,
    dr4Before: before('dr4', l4?.date),
    dr3Before: before('dr3', l3?.date),
    updated: l4?.date ?? l3?.date ?? null,
    history,
  };
}

/** Everything the site dashboard's SEO section shows, for the dashboard's range. */
export async function seoSummary(env: Env, site: Site, range: Range) {
  const offset = tzOffset(site.timezone, range.to);
  const span = range.to - range.from;
  const cur = dayLabels(range.from, range.to, offset);
  const prev = dayLabels(range.from - span, range.from, offset);
  const state = await cacheGet<SyncState>(env.DB, `gsc:sync:${site.id}`, 30 * DAY);
  const res = await env.DB.prepare('SELECT date, clicks, impressions, position FROM gsc_daily WHERE site_id = ? AND date >= ? AND date <= ? ORDER BY date')
    .bind(site.id, prev[0] ?? cur[0], cur[cur.length - 1])
    .all<{ date: string; clicks: number; impressions: number; position: number }>();
  const by = new Map(res.results.map((r) => [r.date, r]));
  const curRows = cur.map((d) => by.get(d)).filter(Boolean) as typeof res.results;
  const prevRows = prev.map((d) => by.get(d)).filter(Boolean) as typeof res.results;
  const lastDate = await env.DB.prepare('SELECT MAX(date) AS d, MIN(date) AS f FROM gsc_daily WHERE site_id = ?').bind(site.id).first<{ d: string | null; f: string | null }>();
  // Align the previous period by position so the chart can draw it as a dashed line.
  const shift = prev.length - cur.length;
  const series = cur.map((d, i) => {
    const r = by.get(d);
    const p = by.get(prev[i + shift] ?? '');
    return {
      date: d,
      clicks: r?.clicks ?? null,
      impressions: r?.impressions ?? null,
      ctr: r && r.impressions ? r.clicks / r.impressions : null,
      position: r && r.impressions ? r.position : null,
      prevClicks: p?.clicks ?? null,
      prevImpressions: p?.impressions ?? null,
    };
  });
  return {
    gsc: {
      configured: !!parseServiceAccount(env.GSC_SERVICE_ACCOUNT),
      property: state?.property ?? (site as any).gsc_property ?? null,
      error: state?.error ?? null,
      syncedAt: state?.at ?? null,
      firstDate: lastDate?.f ?? null,
      lastDate: lastDate?.d ?? null,
      current: sumKpis(curRows),
      previous: sumKpis(prevRows),
      series,
    },
    dr: await drSummary(env, site),
  };
}

export interface TopRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  prevClicks: number;
  prevImpressions: number;
  prevPosition: number | null;
}

/**
 * Top queries or pages for the range, with the previous period next to each row (cached).
 * Pages: if the site has 301s in `seo_redirects`, each old URL adds up inside the page its chain
 * ends on and shows as one of its `hijos` (src/worker/lib/redirects.ts). `agrupar: false` skips it.
 */
export async function gscTop(env: Env, site: Site, range: Range, dim: 'query' | 'page', o: { agrupar?: boolean } = {}): Promise<{ rows: FilaAgrupada<TopRow>[]; error?: string; redirects?: number }> {
  if (!parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return { rows: [], error: 'not-configured' };
  const offset = tzOffset(site.timezone, range.to);
  const span = range.to - range.from;
  const start = isoDay(range.from, offset);
  const end = isoDay(range.to - 1, offset);
  const pStart = isoDay(range.from - span, offset);
  const pEnd = isoDay(range.from - 1, offset);
  // With redirects, read every page (old URLs are rarely in the top 250) and cut after joining them.
  const version = dim === 'page' && o.agrupar !== false ? await versionRedirects(env.DB, site.id) : '0-0';
  const juntar = version !== '0-0';
  const key = `gsc:top:${site.id}:${dim}:${start}:${end}${juntar ? `:r${version}` : ''}`;
  const hit = await cacheGet<FilaAgrupada<TopRow>[]>(env.DB, key, TOP_TTL);
  if (hit) return juntar ? { rows: hit, redirects: Number(version.split('-')[0]) } : { rows: hit };
  try {
    const property = await resolveProperty(env, site);
    if (!property) return { rows: [], error: 'no-property' };
    const [a, b] = await Promise.all([
      gscQuery(env, property, { startDate: start, endDate: end, dimensions: [dim], rowLimit: juntar ? 25000 : 250 }),
      gscQuery(env, property, { startDate: pStart, endDate: pEnd, dimensions: [dim], rowLimit: juntar ? 25000 : 1000 }),
    ]);
    const clean = (k: string) => {
      if (dim !== 'page') return k;
      try {
        const u = new URL(k);
        return u.pathname + u.search;
      } catch {
        return k;
      }
    };
    const prev = new Map((b.rows ?? []).map((r) => [clean(r.keys[0]), r]));
    let rows: FilaAgrupada<TopRow>[] = (a.rows ?? []).map((r) => {
      const k = clean(r.keys[0]);
      const p = prev.get(k);
      return {
        key: k,
        clicks: r.clicks,
        impressions: r.impressions,
        ctr: r.ctr,
        position: r.position,
        prevClicks: p?.clicks ?? 0,
        prevImpressions: p?.impressions ?? 0,
        prevPosition: p ? p.position : null,
      };
    });
    if (juntar) {
      // An old URL that only had impressions in the previous period still counts there.
      const vistas = new Set(rows.map((r) => r.key));
      for (const [k, p] of prev) {
        if (!vistas.has(k)) rows.push({ key: k, clicks: 0, impressions: 0, ctr: 0, position: 0, prevClicks: p.clicks, prevImpressions: p.impressions, prevPosition: p.position });
      }
      rows = agrupar(rows, await redirectsDe(env.DB, site.id))
        .filter((r) => r.impressions > 0)
        .slice(0, 250);
    }
    await cacheSet(env.DB, key, rows);
    return juntar ? { rows, redirects: Number(version.split('-')[0]) } : { rows };
  } catch (e) {
    return { rows: [], error: (e as Error).message };
  }
}

// ---------- Ahrefs Domain Rating (free endpoint; requests don't use API units)

const AHREFS_DR = 'https://api.ahrefs.com/v3/public/domain-rating-free';

export async function fetchDr(apiKey: string | undefined, domain: string, version: 'dr3' | 'dr4'): Promise<number> {
  const url = `${AHREFS_DR}?${new URLSearchParams({ target: domain, output: 'json', version })}`;
  const res = await fetch(url, { headers: { Accept: 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) } });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Ahrefs: ${data.error || data.message || res.status}`);
  const v = data?.domain_rating?.domain_rating ?? data?.domain_rating ?? data?.dr;
  if (typeof v !== 'number') throw new Error('Ahrefs: unexpected response');
  return v;
}

/** Save today's DR3 and DR4 for the site, once a day. */
export async function syncDr(env: Env, site: Site, force = false) {
  const today = isoDay(Date.now());
  if (!force) {
    const have = await env.DB.prepare("SELECT COUNT(*) AS n FROM domain_ratings WHERE site_id = ? AND date = ? AND version = 'dr4'")
      .bind(site.id, today)
      .first<{ n: number }>();
    if (have?.n) return;
    const tried = await cacheGet<{ error: string | null; conKey?: boolean }>(env.DB, `dr:state:${site.id}`, 12 * 3_600_000);
    // Don't hammer the API after a failure, unless the API key was added or changed since.
    if (tried?.error && tried.conKey === !!env.AHREFS_API_KEY) return;
  }
  const results = await Promise.allSettled((['dr3', 'dr4'] as const).map((v) => fetchDr(env.AHREFS_API_KEY, site.domain, v)));
  const ok = results
    .map((r, i) => (r.status === 'fulfilled' ? { v: i ? 'dr4' : 'dr3', dr: r.value } : null))
    .filter(Boolean) as { v: string; dr: number }[];
  if (ok.length) {
    await env.DB.batch(
      ok.map((o) =>
        env.DB.prepare('INSERT OR REPLACE INTO domain_ratings (site_id, date, version, dr) VALUES (?, ?, ?, ?)').bind(site.id, today, o.v, o.dr),
      ),
    );
  }
  const err = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
  await cacheSet(env.DB, `dr:state:${site.id}`, { error: ok.length ? null : (err?.reason as Error)?.message ?? 'error', conKey: !!env.AHREFS_API_KEY });
}

/** Daily cron: refresh every site's Search Console data and Domain Rating. */
export async function syncAll(env: Env) {
  const sites = await env.DB.prepare('SELECT * FROM sites ORDER BY created_at').all<Site>();
  for (const site of sites.results) {
    await syncGsc(env, site).catch(() => {});
    await syncDr(env, site).catch(() => {});
  }
}
