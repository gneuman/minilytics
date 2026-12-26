/**
 * All websites at a glance: visitors, revenue and Search Console per site for a period,
 * each against the previous period of the same length, with a small daily (or weekly) series.
 * Days are UTC so sites in different timezones line up on one chart.
 */
import type { Env, Site } from './env';
import { currencyDecimals } from './payments';
import { isoDay, type GscKpis } from './seo';
import { sinBotsSql } from './lib/bots-probables';

const DAY = 86_400_000;
const PERIOD_DAYS: Record<string, number> = { '7d': 7, '28d': 28, '90d': 90, '12m': 364 };

type Pair = { cur: number; prev: number };

function gscKpis(rows: { clicks: number; impressions: number; position: number }[]): GscKpis {
  let clicks = 0, impressions = 0, pos = 0;
  for (const r of rows) {
    clicks += r.clicks;
    impressions += r.impressions;
    pos += r.position * r.impressions;
  }
  return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: impressions ? pos / impressions : 0 };
}

export function trendOf(p: Pair): 'growing' | 'steady' | 'declining' | 'new' {
  if (!p.prev) return p.cur ? 'new' : 'steady';
  const pct = (p.cur - p.prev) / p.prev;
  return pct > 0.05 ? 'growing' : pct < -0.05 ? 'declining' : 'steady';
}

/**
 * grupo: 'mios' (the admin's own sites, the default: client sites never add up here),
 * 'clientes' (every client site), 'todos', or a client id (that client's sites only).
 */
export async function portfolio(env: Env, period: string, grupo = 'mios') {
  const days = PERIOD_DAYS[period] ?? 28;
  const now = Date.now();
  const today = Date.parse(isoDay(now));
  const from = today - (days - 1) * DAY;
  const prevFrom = from - days * DAY;
  const labels = Array.from({ length: days }, (_, i) => isoDay(from + i * DAY));
  const prevLabels = Array.from({ length: days }, (_, i) => isoDay(prevFrom + i * DAY));
  const db = env.DB;
  const day = "strftime('%Y-%m-%d', started_at / 1000, 'unixepoch')";

  const payDay = "strftime('%Y-%m-%d', ts / 1000, 'unixepoch')";
  const [sites, tCur, tPrev, daily, rCur, rPrev, online, gsc, dr, rDaily] = await db.batch([
    db
      .prepare(
        `SELECT * FROM sites WHERE ${
          // every branch uses ?1, so the one binding always matches
          grupo === 'mios' ? 'client_id IS NULL AND ?1 IS NOT NULL' : grupo === 'clientes' ? 'client_id IS NOT NULL AND ?1 IS NOT NULL' : grupo === 'todos' ? '?1 IS NOT NULL' : 'client_id = ?1'
        } ORDER BY pinned DESC, position IS NULL, position, created_at`,
      )
      .bind(grupo),
    db.prepare(`SELECT site_id, COUNT(DISTINCT visitor_id) AS v, COALESCE(SUM(pageviews), 0) AS pv FROM sessions WHERE started_at >= ? AND started_at < ? AND ${sinBotsSql('')} GROUP BY site_id`).bind(from, now),
    db.prepare(`SELECT site_id, COUNT(DISTINCT visitor_id) AS v, COALESCE(SUM(pageviews), 0) AS pv FROM sessions WHERE started_at >= ? AND started_at < ? AND ${sinBotsSql('')} GROUP BY site_id`).bind(prevFrom, from),
    db.prepare(`SELECT site_id, ${day} AS d, COUNT(DISTINCT visitor_id) AS v FROM sessions WHERE started_at >= ? AND started_at < ? AND ${sinBotsSql('')} GROUP BY site_id, d`).bind(prevFrom, now),
    db.prepare('SELECT site_id, COALESCE(SUM(amount), 0) AS r FROM payments WHERE ts >= ? AND ts < ? GROUP BY site_id').bind(from, now),
    db.prepare('SELECT site_id, COALESCE(SUM(amount), 0) AS r FROM payments WHERE ts >= ? AND ts < ? GROUP BY site_id').bind(prevFrom, from),
    db.prepare('SELECT site_id, COUNT(DISTINCT visitor_id) AS n FROM sessions WHERE started_at > ? AND last_seen_at > ? GROUP BY site_id').bind(now - 6 * 3_600_000, now - 5 * 60_000),
    db.prepare('SELECT site_id, date, clicks, impressions, position FROM gsc_daily WHERE date >= ? AND date <= ?').bind(prevLabels[0], labels[labels.length - 1]),
    db.prepare("SELECT site_id, date, version, dr FROM domain_ratings WHERE date >= ? ORDER BY date").bind(isoDay(now - 120 * DAY)),
    db.prepare(`SELECT site_id, ${payDay} AS d, SUM(amount) AS r FROM payments WHERE ts >= ? AND ts < ? GROUP BY site_id, d`).bind(prevFrom, now),
  ]);
  const revDaily = new Map<string, number>();
  for (const r of rDaily.results as { site_id: string; d: string; r: number }[]) revDaily.set(`${r.site_id}|${r.d}`, r.r);

  const byId = <T extends { site_id: string }>(rows: unknown[]) => new Map((rows as T[]).map((r) => [r.site_id, r]));
  const cur = byId<{ site_id: string; v: number; pv: number }>(tCur.results);
  const prev = byId<{ site_id: string; v: number; pv: number }>(tPrev.results);
  const revCur = byId<{ site_id: string; r: number }>(rCur.results);
  const revPrev = byId<{ site_id: string; r: number }>(rPrev.results);
  const onl = byId<{ site_id: string; n: number }>(online.results);
  const dailyBy = new Map<string, number>();
  for (const r of daily.results as { site_id: string; d: string; v: number }[]) dailyBy.set(`${r.site_id}|${r.d}`, r.v);
  const gscBy = new Map<string, { clicks: number; impressions: number; position: number }>();
  const gscSites = new Set<string>();
  for (const r of gsc.results as { site_id: string; date: string; clicks: number; impressions: number; position: number }[]) {
    gscBy.set(`${r.site_id}|${r.date}`, r);
    gscSites.add(r.site_id);
  }
  const drBy = new Map<string, { date: string; version: string; dr: number }[]>();
  for (const r of dr.results as { site_id: string; date: string; version: string; dr: number }[]) {
    const list = drBy.get(r.site_id) ?? [];
    list.push(r);
    drBy.set(r.site_id, list);
  }

  // Long periods are summed into weeks so a sparkline has ~52 points, not 364.
  const step = days > 120 ? 7 : 1;
  const bucket = <T>(arr: T[], sum: (chunk: T[]) => T) => {
    if (step === 1) return arr;
    const out: T[] = [];
    for (let i = 0; i < arr.length; i += step) out.push(sum(arr.slice(i, i + step)));
    return out;
  };
  type Point = {
    date: string;
    visitors: number;
    prevVisitors: number;
    clicks: number | null;
    prevClicks: number | null;
    impressions: number | null;
    revenue: number;
    prevRevenue: number;
  };
  const sumPoints = (c: Point[]): Point => ({
    date: c[0].date,
    revenue: c.reduce((a, p) => a + p.revenue, 0),
    prevRevenue: c.reduce((a, p) => a + p.prevRevenue, 0),
    visitors: c.reduce((a, p) => a + p.visitors, 0),
    prevVisitors: c.reduce((a, p) => a + p.prevVisitors, 0),
    clicks: c.some((p) => p.clicks !== null) ? c.reduce((a, p) => a + (p.clicks ?? 0), 0) : null,
    prevClicks: c.some((p) => p.prevClicks !== null) ? c.reduce((a, p) => a + (p.prevClicks ?? 0), 0) : null,
    impressions: c.some((p) => p.impressions !== null) ? c.reduce((a, p) => a + (p.impressions ?? 0), 0) : null,
  });

  const siteRows = (sites.results as unknown as Site[]).map((s) => {
    const points: Point[] = labels.map((d, i) => {
      const g = gscBy.get(`${s.id}|${d}`);
      const pg = gscBy.get(`${s.id}|${prevLabels[i]}`);
      return {
        date: d,
        visitors: dailyBy.get(`${s.id}|${d}`) ?? 0,
        prevVisitors: dailyBy.get(`${s.id}|${prevLabels[i]}`) ?? 0,
        clicks: g ? g.clicks : null,
        prevClicks: pg ? pg.clicks : null,
        impressions: g ? g.impressions : null,
        revenue: revDaily.get(`${s.id}|${d}`) ?? 0,
        prevRevenue: revDaily.get(`${s.id}|${prevLabels[i]}`) ?? 0,
      };
    });
    const visitors = { cur: cur.get(s.id)?.v ?? 0, prev: prev.get(s.id)?.v ?? 0 };
    const pageviews = { cur: cur.get(s.id)?.pv ?? 0, prev: prev.get(s.id)?.pv ?? 0 };
    const revenue = { cur: revCur.get(s.id)?.r ?? 0, prev: revPrev.get(s.id)?.r ?? 0 };
    const hasGsc = gscSites.has(s.id);
    const gscCur = gscKpis(labels.map((d) => gscBy.get(`${s.id}|${d}`)).filter(Boolean) as any);
    const gscPrev = gscKpis(prevLabels.map((d) => gscBy.get(`${s.id}|${d}`)).filter(Boolean) as any);
    // How many of the 4 quarters of the period beat the same quarter of the previous one.
    const main = visitors.cur || visitors.prev ? 'visitors' : 'clicks';
    const q = Math.max(1, Math.floor(points.length / 4));
    let better = 0;
    for (let i = 0; i < 4; i++) {
      const chunk = points.slice(i * q, i === 3 ? points.length : (i + 1) * q);
      const a = chunk.reduce((x, p) => x + (main === 'visitors' ? p.visitors : p.clicks ?? 0), 0);
      const b = chunk.reduce((x, p) => x + (main === 'visitors' ? p.prevVisitors : p.prevClicks ?? 0), 0);
      if (a > b) better++;
    }
    const drs = drBy.get(s.id) ?? [];
    const lastOf = (v: string) => [...drs].reverse().find((r) => r.version === v) ?? null;
    const firstOf = (v: string) => drs.find((r) => r.version === v) ?? null;
    const recent = points.slice(-3).reduce((a, p) => a + p.visitors, 0);
    return {
      id: s.id,
      name: s.name,
      domain: s.domain,
      currency: s.currency,
      decimals: currencyDecimals(s.currency),
      pinned: !!s.pinned,
      seoActivo: s.seo_activo !== 0,
      online: onl.get(s.id)?.n ?? 0,
      visitors,
      pageviews,
      revenue,
      trend: trendOf(main === 'visitors' ? visitors : { cur: gscCur.clicks, prev: gscPrev.clicks }),
      mainMetric: main,
      better,
      trackingSilent: visitors.prev > 20 && recent === 0,
      gsc: hasGsc ? { current: gscCur, previous: gscPrev } : null,
      dr: drs.length
        ? { dr4: lastOf('dr4')?.dr ?? null, dr3: lastOf('dr3')?.dr ?? null, dr4First: firstOf('dr4')?.dr ?? null, date: lastOf('dr4')?.date ?? lastOf('dr3')?.date ?? null }
        : null,
      series: bucket(points, sumPoints),
    };
  });

  // Revenue per currency (sites can bill in different currencies; amounts are never mixed).
  const byCurrency = new Map<string, { currency: string; decimals: number; cur: number; prev: number; sites: number }>();
  for (const s of siteRows) {
    const e = byCurrency.get(s.currency) ?? { currency: s.currency, decimals: s.decimals, cur: 0, prev: 0, sites: 0 };
    e.cur += s.revenue.cur;
    e.prev += s.revenue.prev;
    e.sites++;
    byCurrency.set(s.currency, e);
  }
  const revenueTotals = [...byCurrency.values()].sort((a, b) => b.cur - a.cur || b.prev - a.prev || b.sites - a.sites);
  const primary = revenueTotals[0]?.currency ?? 'USD';

  // Whole portfolio, per day. The chart's revenue bars use the main currency only.
  const total: Point[] = labels.map((d, i) => {
    const p: Point = { date: d, visitors: 0, prevVisitors: 0, clicks: null, prevClicks: null, impressions: null, revenue: 0, prevRevenue: 0 };
    for (const s of siteRows) {
      if (s.currency === primary) {
        p.revenue += revDaily.get(`${s.id}|${d}`) ?? 0;
        p.prevRevenue += revDaily.get(`${s.id}|${prevLabels[i]}`) ?? 0;
      }
      p.visitors += dailyBy.get(`${s.id}|${d}`) ?? 0;
      p.prevVisitors += dailyBy.get(`${s.id}|${prevLabels[i]}`) ?? 0;
      const g = gscBy.get(`${s.id}|${d}`);
      const pg = gscBy.get(`${s.id}|${prevLabels[i]}`);
      if (g) {
        p.clicks = (p.clicks ?? 0) + g.clicks;
        p.impressions = (p.impressions ?? 0) + g.impressions;
      }
      if (pg) p.prevClicks = (p.prevClicks ?? 0) + pg.clicks;
    }
    return p;
  });
  const sumPair = (f: (s: (typeof siteRows)[0]) => Pair) => siteRows.reduce((a, s) => ({ cur: a.cur + f(s).cur, prev: a.prev + f(s).prev }), { cur: 0, prev: 0 });

  return {
    period,
    grupo,
    days,
    range: { from: labels[0], to: labels[labels.length - 1], prevFrom: prevLabels[0], prevTo: prevLabels[prevLabels.length - 1] },
    granularity: step === 7 ? 'week' : 'day',
    totals: {
      visitors: sumPair((s) => s.visitors),
      pageviews: sumPair((s) => s.pageviews),
      clicks: sumPair((s) => ({ cur: s.gsc?.current.clicks ?? 0, prev: s.gsc?.previous.clicks ?? 0 })),
      impressions: sumPair((s) => ({ cur: s.gsc?.current.impressions ?? 0, prev: s.gsc?.previous.impressions ?? 0 })),
      online: siteRows.reduce((a, s) => a + s.online, 0),
      /** One entry per currency, biggest first; the first one is the chart's currency. */
      revenue: revenueTotals.filter((r) => r.cur || r.prev),
      hasGsc: siteRows.some((s) => s.gsc),
    },
    series: bucket(total, sumPoints),
    sites: siteRows,
  };
}
