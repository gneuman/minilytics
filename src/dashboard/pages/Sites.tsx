import { useEffect, useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { navigate } from '../App';
import { Delta, DeltaAbs } from '../components/Delta';
import { Favicon } from '../components/Icons';
import { Logo } from '../components/Logo';
import { Modal } from '../components/Modal';
import { api, type Pair, type Portfolio, type PortfolioPoint, type PortfolioSite, type Site, type Trend } from '../lib/api';
import { bucketLabel, fmtMoney, fmtNumber, fmtPct } from '../lib/format';
import { useT } from '../lib/i18n';
import { useApi } from '../lib/useApi';

const PERIODS = ['7d', '28d', '90d', '12m'] as const;
type View = 'cards' | 'table';
type TrendFilter = 'all' | 'growing' | 'steady' | 'declining';
type Sort = 'visitors' | 'growth' | 'clicks' | 'dr' | 'name';

function stored<T extends string>(key: string, fallback: T, allowed: readonly string[]): T {
  try {
    const v = localStorage.getItem(key);
    if (v && allowed.includes(v)) return v as T;
  } catch {
    // private mode
  }
  return fallback;
}
function remember(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    // ignore
  }
}

const growth = (p: Pair) => (p.prev ? (p.cur - p.prev) / p.prev : p.cur ? 1 : 0);

export function Sites() {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [period, setPeriod] = useState<string>(() => stored('ml_portfolio_period', '28d', PERIODS));
  const [view, setView] = useState<View>(() => stored('ml_portfolio_view', 'cards', ['cards', 'table']));
  const [trend, setTrend] = useState<TrendFilter>('all');
  const [sort, setSort] = useState<Sort>(() => stored('ml_portfolio_sort', 'visitors', ['visitors', 'growth', 'clicks', 'dr', 'name']));
  const [search, setSearch] = useState('');
  const [dismissed, setDismissed] = useState<string[]>([]);
  const { data, loading } = useApi<Portfolio>(`/api/portfolio?period=${period}`);

  useEffect(() => {
    if (data && !data.sites.length) setAdding(true);
  }, [data]);

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    window.dispatchEvent(new Event('ml:logout'));
  }

  const counts = useMemo(() => {
    const c = { all: 0, growing: 0, steady: 0, declining: 0 };
    for (const s of data?.sites ?? []) {
      c.all++;
      if (s.trend === 'growing' || s.trend === 'new') c.growing++;
      else c[s.trend]++;
    }
    return c;
  }, [data]);

  const sites = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.sites ?? []).filter(
      (s) =>
        (!q || s.domain.includes(q) || s.name.toLowerCase().includes(q)) &&
        (trend === 'all' || s.trend === trend || (trend === 'growing' && s.trend === 'new')),
    );
    const by: Record<Sort, (s: PortfolioSite) => number | string> = {
      visitors: (s) => -s.visitors.cur,
      growth: (s) => -growth(s.mainMetric === 'visitors' ? s.visitors : { cur: s.gsc?.current.clicks ?? 0, prev: s.gsc?.previous.clicks ?? 0 }),
      clicks: (s) => -(s.gsc?.current.clicks ?? -1),
      dr: (s) => -(s.dr?.dr4 ?? s.dr?.dr3 ?? -1),
      name: (s) => s.name.toLowerCase(),
    };
    return [...list].sort((a, b) => {
      const x = by[sort](a);
      const y = by[sort](b);
      return x < y ? -1 : x > y ? 1 : 0;
    });
  }, [data, search, trend, sort]);

  // Things worth a look: big drops and sites whose tracking went quiet.
  const attention = useMemo(() => {
    const out: { site: PortfolioSite; reason: string }[] = [];
    for (const s of data?.sites ?? []) {
      if (dismissed.includes(s.id)) continue;
      if (s.trackingSilent) out.push({ site: s, reason: t('portfolio.attn.silent') });
      else if (s.visitors.prev >= 20 && growth(s.visitors) <= -0.2) out.push({ site: s, reason: t('portfolio.attn.visitorsFell', { pct: Math.round(-growth(s.visitors) * 100) }) });
      else if (s.gsc && s.gsc.previous.clicks >= 20 && growth({ cur: s.gsc.current.clicks, prev: s.gsc.previous.clicks }) <= -0.2)
        out.push({ site: s, reason: t('portfolio.attn.clicksFell', { pct: Math.round(-growth({ cur: s.gsc.current.clicks, prev: s.gsc.previous.clicks }) * 100) }) });
      else if (s.dr?.dr4 != null && s.dr.dr4First != null && s.dr.dr4 - s.dr.dr4First <= -3)
        out.push({ site: s, reason: t('portfolio.attn.drFell', { from: s.dr.dr4First, to: s.dr.dr4 }) });
    }
    return out;
  }, [data, dismissed, t]);

  return (
    <div className="mx-auto max-w-[1480px] px-3 py-6 sm:px-6 lg:py-10">
      <div className="flex items-center justify-between gap-3">
        <Logo />
        <div className="flex shrink-0 gap-2 whitespace-nowrap">
          <button className="btn" onClick={logout}>
            {t('sites.logOut')}
          </button>
          <button className="btn-dark" onClick={() => setAdding(true)}>
            {t('sites.addWebsiteBtn')}
          </button>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('sites.yourWebsites')}</h1>
        <div className="tabs">
          {PERIODS.map((p) => (
            <button
              key={p}
              className={`tab ${period === p ? 'tab-active' : ''}`}
              onClick={() => {
                setPeriod(p);
                remember('ml_portfolio_period', p);
              }}
            >
              {t(`portfolio.period.${p}`)}
            </button>
          ))}
        </div>
      </div>

      <PortfolioChart data={data} loading={loading} />

      {attention.length > 0 && (
        <div className="card mt-5 p-4 sm:p-5">
          <div className="text-sm font-medium text-stone-600">{t('portfolio.needsAttention')}</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {attention.slice(0, 8).map(({ site, reason }) => (
              <div key={site.id} className="rounded-xl border border-stone-200 p-3">
                <div className="flex items-center gap-2">
                  <Favicon domain={site.domain} size={18} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{site.domain}</span>
                  <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-600">{t('portfolio.needsLook')}</span>
                </div>
                <div className="mt-2 text-sm">{reason}</div>
                <div className="mt-2 flex justify-between text-xs">
                  <button className="text-stone-600 hover:text-ink" onClick={() => navigate(`/site/${site.id}`)}>
                    {t('portfolio.open')} →
                  </button>
                  <button className="text-stone-400 hover:text-ink" onClick={() => setDismissed((d) => [...d, site.id])}>
                    {t('portfolio.dismiss')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <input className="input max-w-[240px]" placeholder={t('portfolio.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex-1" />
        <div className="tabs">
          {(['all', 'growing', 'steady', 'declining'] as const).map((k) => (
            <button key={k} className={`tab ${trend === k ? 'tab-active' : ''}`} onClick={() => setTrend(k)}>
              {t(`portfolio.trend.${k}`)} <span className="text-stone-400">{counts[k]}</span>
            </button>
          ))}
        </div>
        <select
          className="input w-auto"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as Sort);
            remember('ml_portfolio_sort', e.target.value);
          }}
        >
          {(['visitors', 'growth', 'clicks', 'dr', 'name'] as const).map((k) => (
            <option key={k} value={k}>
              {t('portfolio.sort')}: {t(`portfolio.sort.${k}`)}
            </option>
          ))}
        </select>
        <div className="tabs">
          {(['cards', 'table'] as const).map((v) => (
            <button
              key={v}
              className={`tab ${view === v ? 'tab-active' : ''}`}
              onClick={() => {
                setView(v);
                remember('ml_portfolio_view', v);
              }}
            >
              {t(`portfolio.view.${v}`)}
            </button>
          ))}
        </div>
      </div>

      {view === 'cards' ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {sites.map((s) => (
            <SiteCard key={s.id} s={s} data={data!} />
          ))}
          {!data && Array.from({ length: 6 }, (_, i) => <div key={i} className="card h-[260px] animate-pulse bg-stone-50" />)}
        </div>
      ) : (
        <SitesTable sites={sites} />
      )}
      {data && !data.sites.length && <div className="card mt-4 p-10 text-center text-stone-500">{t('sites.empty')}</div>}
      {data && data.sites.length > 0 && !sites.length && <div className="card mt-4 p-10 text-center text-stone-500">{t('portfolio.noMatch')}</div>}

      {data?.sites.some((s) => s.dr) && (
        <p className="mt-8 text-center text-xs text-stone-400">
          <a className="underline-offset-2 hover:underline" href="https://ahrefs.com/website-authority-checker" target="_blank" rel="noreferrer">
            Domain Rating by Ahrefs
          </a>
        </p>
      )}
      <AddSite open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function rangeText(data: Portfolio) {
  const f = (d: string) => bucketLabel(d, 'day');
  return { cur: `${f(data.range.from)} – ${f(data.range.to)}`, prev: `${f(data.range.prevFrom)} – ${f(data.range.prevTo)}` };
}

function PortfolioChart({ data, loading }: { data: Portfolio | null; loading: boolean }) {
  const t = useT();
  const [metric, setMetric] = useState<'visitors' | 'clicks'>('visitors');
  const m = data?.totals.hasGsc ? metric : 'visitors';
  const g = data?.granularity ?? 'day';
  const tiles = data
    ? [
        { key: 'visitors', label: t('metric.visitors'), pair: data.totals.visitors, dot: 'bg-visitors', metric: 'visitors' as const },
        { key: 'pageviews', label: t('common.pageviews'), pair: data.totals.pageviews },
        ...(data.totals.hasGsc
          ? [
              { key: 'clicks', label: t('seo.clicks'), pair: data.totals.clicks, dot: 'bg-violet-500', metric: 'clicks' as const },
              { key: 'impressions', label: t('seo.impressions'), pair: data.totals.impressions },
            ]
          : []),
      ]
    : [];
  return (
    <div className={`card mt-4 overflow-hidden transition-opacity ${loading && data ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-stretch border-b border-stone-100">
        {tiles.map((k) => (
          <button
            key={k.key}
            className={`min-w-[150px] flex-1 border-r border-stone-100 px-5 py-4 text-left ${k.metric ? 'hover:bg-stone-50' : 'cursor-default'} ${k.metric && m === k.metric ? 'bg-stone-50/70' : ''}`}
            onClick={() => k.metric && setMetric(k.metric)}
          >
            <div className="flex items-center gap-1.5 text-sm text-stone-500">
              {k.dot && <span className={`h-2.5 w-2.5 rounded-sm ${k.dot} ${k.metric && m !== k.metric ? 'opacity-30' : ''}`} />}
              {k.label}
            </div>
            <div className="mt-1 text-[28px] font-semibold leading-tight tracking-tight">{fmtNumber(k.pair.cur)}</div>
            <div className="flex items-center gap-1.5">
              <Delta cur={k.pair.cur} prev={k.pair.prev} />
              <span className="text-xs text-stone-400">
                {t('portfolio.vs')} {fmtNumber(k.pair.prev)}
              </span>
            </div>
          </button>
        ))}
        {data && (
          <div className="min-w-[120px] px-5 py-4">
            <div className="flex items-center gap-1.5 text-sm text-stone-500">
              {t('overview.online')} <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
            </div>
            <div className="mt-1 text-[28px] font-semibold leading-tight">{data.totals.online}</div>
          </div>
        )}
        {!data && <div className="h-[98px] w-full animate-pulse bg-stone-50" />}
      </div>
      {data && (
        <div className="flex flex-wrap items-center justify-end gap-4 px-5 pt-3 text-xs text-stone-500">
          <span className="flex items-center gap-1.5">
            <span className={`h-0.5 w-4 ${m === 'clicks' ? 'bg-violet-500' : 'bg-[#7cb1ea]'}`} /> {rangeText(data).cur}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-stone-400" /> {rangeText(data).prev}
          </span>
        </div>
      )}
      <div className="h-[280px] px-2 pb-3 pt-2 sm:px-4">
        {data && (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.series} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="pf" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={m === 'clicks' ? '#8b5cf6' : '#8dbdf0'} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={m === 'clicks' ? '#8b5cf6' : '#8dbdf0'} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#efedea" strokeDasharray="4 4" />
              <XAxis dataKey="date" tickFormatter={(b) => bucketLabel(b, 'day')} tick={{ fill: '#a8a29e', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={28} />
              <YAxis tick={{ fill: '#a8a29e', fontSize: 12 }} axisLine={false} tickLine={false} width={44} allowDecimals={false} tickFormatter={(v) => fmtNumber(v)} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as PortfolioPoint;
                  const cur = m === 'clicks' ? d.clicks ?? 0 : d.visitors;
                  const prev = m === 'clicks' ? d.prevClicks ?? 0 : d.prevVisitors;
                  return (
                    <div className="card min-w-[180px] px-4 py-3 text-sm">
                      <div className="mb-1 font-medium">{bucketLabel(d.date, g, true)}</div>
                      <div className="flex justify-between gap-6">
                        <span className="text-stone-500">{m === 'clicks' ? t('seo.clicks') : t('common.visitors')}</span>
                        <span className="font-medium">{fmtNumber(cur)}</span>
                      </div>
                      <div className="flex justify-between gap-6">
                        <span className="text-stone-500">{t('portfolio.previous')}</span>
                        <span className="font-medium text-stone-500">{fmtNumber(prev)}</span>
                      </div>
                      <div className="mt-1 text-right">
                        <Delta cur={cur} prev={prev} />
                      </div>
                    </div>
                  );
                }}
              />
              <Line type="monotone" dataKey={m === 'clicks' ? 'prevClicks' : 'prevVisitors'} stroke="#a8a29e" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              <Area
                type="monotone"
                dataKey={m}
                stroke={m === 'clicks' ? '#8b5cf6' : '#7cb1ea'}
                strokeWidth={2.5}
                fill="url(#pf)"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

const TREND_STYLE: Record<Trend, string> = {
  growing: 'bg-emerald-50 text-emerald-700',
  new: 'bg-sky-50 text-sky-700',
  steady: 'bg-stone-100 text-stone-600',
  declining: 'bg-amber-50 text-amber-700',
};

function TrendBadge({ trend }: { trend: Trend }) {
  const t = useT();
  return <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${TREND_STYLE[trend]}`}>{t(`portfolio.trend.${trend}`)}</span>;
}

function DrBadge({ dr }: { dr: PortfolioSite['dr'] }) {
  const t = useT();
  if (!dr || (dr.dr4 === null && dr.dr3 === null)) return null;
  const v = dr.dr4 ?? dr.dr3!;
  return (
    <span
      className="rounded-md bg-orange-50 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-orange-700"
      title={`Domain Rating by Ahrefs · DR4 ${dr.dr4 ?? '—'} · DR3 ${dr.dr3 ?? '—'}`}
    >
      {t('seo.dr')} {Math.round(v)}
    </span>
  );
}

function Sparkline({ s, height = 70 }: { s: PortfolioSite; height?: number }) {
  // One metric per sparkline (visitors, or Google clicks for sites without the script), with the
  // previous period dashed behind it. Search Console numbers are in the row below.
  const [cur, prev] = s.mainMetric === 'visitors' ? ['visitors', 'prevVisitors'] : ['clicks', 'prevClicks'];
  const color = s.mainMetric === 'visitors' ? '#7cb1ea' : '#8b5cf6';
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={s.series} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
          <YAxis hide domain={[0, 'dataMax']} />
          <Line type="monotone" dataKey={prev} stroke="#c4c0bb" strokeWidth={1.25} strokeDasharray="4 3" dot={false} connectNulls isAnimationActive={false} />
          <Line type="monotone" dataKey={cur} stroke={color} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function SiteCard({ s, data }: { s: PortfolioSite; data: Portfolio }) {
  const t = useT();
  const main = s.mainMetric === 'visitors' ? s.visitors : { cur: s.gsc?.current.clicks ?? 0, prev: s.gsc?.previous.clicks ?? 0 };
  return (
    <button onClick={() => navigate(`/site/${s.id}`)} className="card flex flex-col p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex w-full items-center gap-2.5">
        <Favicon domain={s.domain} size={22} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold leading-tight">{s.name}</div>
          {s.name !== s.domain && <div className="truncate text-xs text-stone-500">{s.domain}</div>}
        </div>
        <DrBadge dr={s.dr} />
        <TrendBadge trend={s.trend} />
      </div>
      <div className="mt-4 flex w-full items-end justify-between gap-2">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-[28px] font-semibold leading-none tracking-tight">{fmtNumber(main.cur)}</span>
            <Delta cur={main.cur} prev={main.prev} />
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {s.mainMetric === 'visitors' ? t('common.visitors') : t('seo.clicks')} · {t('portfolio.vs')} {fmtNumber(main.prev)}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-stone-500">
          <span className={`h-2 w-2 rounded-full ${s.online ? 'animate-pulse bg-green-500' : 'bg-stone-300'}`} />
          {t('sites.online', { n: s.online })}
        </div>
      </div>
      <div className="mt-1 text-xs text-stone-400">{t('portfolio.better', { n: s.better })}</div>
      <div className="mt-2 w-full">
        <Sparkline s={s} />
      </div>
      <div className="mt-3 grid w-full grid-cols-4 gap-2 border-t border-stone-100 pt-3 text-xs">
        {s.gsc ? (
          <>
            <Mini label={t('seo.clicks')} value={fmtNumber(s.gsc.current.clicks)} delta={<Delta cur={s.gsc.current.clicks} prev={s.gsc.previous.clicks} />} />
            <Mini label={t('seo.impr')} value={fmtNumber(s.gsc.current.impressions)} delta={<Delta cur={s.gsc.current.impressions} prev={s.gsc.previous.impressions} />} />
            <Mini label="CTR" value={fmtPct(s.gsc.current.ctr, 2)} delta={<DeltaAbs cur={s.gsc.current.ctr * 100} prev={s.gsc.previous.ctr * 100} digits={2} />} />
            <Mini label={t('seo.position')} value={s.gsc.current.position ? s.gsc.current.position.toFixed(1) : '—'} delta={<DeltaAbs cur={s.gsc.current.position} prev={s.gsc.previous.position} invert />} />
          </>
        ) : (
          <>
            <Mini label={t('common.pageviews')} value={fmtNumber(s.pageviews.cur)} delta={<Delta cur={s.pageviews.cur} prev={s.pageviews.prev} />} />
            <Mini label={t('common.revenue')} value={fmtMoney(s.revenue.cur, s.currency, s.decimals, true)} delta={<Delta cur={s.revenue.cur} prev={s.revenue.prev} />} />
            <div className="col-span-2 self-center text-right text-[11px] text-stone-400">{t('portfolio.noGsc')}</div>
          </>
        )}
      </div>
      <span className="sr-only">{data.period}</span>
    </button>
  );
}

function Mini({ label, value, delta }: { label: string; value: string; delta?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-stone-400">{label}</div>
      <div className="truncate font-medium tabular-nums text-ink">{value}</div>
      <div>{delta}</div>
    </div>
  );
}

function SitesTable({ sites }: { sites: PortfolioSite[] }) {
  const t = useT();
  return (
    <div className="card mt-4 overflow-x-auto">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="text-left text-xs text-stone-500">
          <tr className="border-b border-stone-100">
            <th className="px-4 py-3 font-medium">{t('portfolio.site')}</th>
            <th className="px-3 py-3 font-medium">{t('portfolio.trendCol')}</th>
            <th className="px-3 py-3 text-right font-medium">{t('common.visitors')}</th>
            <th className="px-3 py-3 text-right font-medium">{t('common.revenue')}</th>
            <th className="px-3 py-3 text-right font-medium">{t('seo.clicks')}</th>
            <th className="px-3 py-3 text-right font-medium">{t('seo.impr')}</th>
            <th className="px-3 py-3 text-right font-medium">CTR</th>
            <th className="px-3 py-3 text-right font-medium">{t('seo.position')}</th>
            <th className="px-3 py-3 text-right font-medium">DR4 / DR3</th>
            <th className="w-[140px] px-4 py-3 font-medium" />
          </tr>
        </thead>
        <tbody>
          {sites.map((s) => (
            <tr key={s.id} className="cursor-pointer border-b border-stone-50 hover:bg-stone-50" onClick={() => navigate(`/site/${s.id}`)}>
              <td className="px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Favicon domain={s.domain} size={16} />
                  <span className="truncate font-medium">{s.domain}</span>
                  {s.online > 0 && <span className="h-1.5 w-1.5 rounded-full bg-green-500" title={t('sites.online', { n: s.online })} />}
                </div>
              </td>
              <td className="px-3 py-2.5">
                <TrendBadge trend={s.trend} />
              </td>
              <Num v={fmtNumber(s.visitors.cur)} d={<Delta cur={s.visitors.cur} prev={s.visitors.prev} />} />
              <Num v={fmtMoney(s.revenue.cur, s.currency, s.decimals, true)} d={<Delta cur={s.revenue.cur} prev={s.revenue.prev} />} />
              {s.gsc ? (
                <>
                  <Num v={fmtNumber(s.gsc.current.clicks)} d={<Delta cur={s.gsc.current.clicks} prev={s.gsc.previous.clicks} />} />
                  <Num v={fmtNumber(s.gsc.current.impressions)} d={<Delta cur={s.gsc.current.impressions} prev={s.gsc.previous.impressions} />} />
                  <Num v={fmtPct(s.gsc.current.ctr, 2)} />
                  <Num v={s.gsc.current.position ? s.gsc.current.position.toFixed(1) : '—'} d={<DeltaAbs cur={s.gsc.current.position} prev={s.gsc.previous.position} invert />} />
                </>
              ) : (
                <td colSpan={4} className="px-3 py-2.5 text-right text-xs text-stone-400">
                  {t('portfolio.noGsc')}
                </td>
              )}
              <Num v={s.dr ? `${s.dr.dr4 ?? '—'} / ${s.dr.dr3 ?? '—'}` : '—'} />
              <td className="px-4 py-1">
                <Sparkline s={s} height={34} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Num({ v, d }: { v: string; d?: React.ReactNode }) {
  return (
    <td className="px-3 py-2.5 text-right tabular-nums">
      <div>{v}</div>
      {d && <div className="leading-none">{d}</div>}
    </td>
  );
}

const CURRENCIES = ['MXN', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'SGD', 'JPY', 'BRL'];

function AddSite({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [domain, setDomain] = useState('');
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const site = await api<Site>('/api/sites', { method: 'POST', json: { domain, name, timezone, currency } });
      navigate(`/site/${site.id}/settings`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('sites.addWebsite')} width="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label">{t('sites.domain')}</label>
          <input className="input" placeholder={t('sites.domainPlaceholder')} value={domain} onChange={(e) => setDomain(e.target.value)} autoFocus />
          <p className="mt-1 text-xs text-stone-500">{t('sites.subdomainsNote')}</p>
        </div>
        <div>
          <label className="label">{t('sites.name')}</label>
          <input className="input" placeholder={t('sites.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{t('sites.timezone')}</label>
            <input className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
          </div>
          <div>
            <label className="label">{t('sites.currency')}</label>
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-dark w-full" disabled={!domain}>
          {t('sites.addWebsiteSubmit')}
        </button>
      </form>
    </Modal>
  );
}
