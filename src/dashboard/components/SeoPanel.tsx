import { Fragment, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { navigate } from '../App';
import { api, qs, type Seo, type SeoAnotacion, type SeoRedirect, type SeoTopRow } from '../lib/api';
import { useDash } from '../lib/context';
import { bucketLabel, fmtNumber, fmtPct } from '../lib/format';
import { useT } from '../lib/i18n';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';
import { Delta, DeltaAbs } from './Delta';
import { SemanasSeo } from './SemanasSeo';

type Metric = 'clicks' | 'impressions' | 'ctr' | 'position';
const COLORS: Record<Metric, string> = { clicks: '#8b5cf6', impressions: '#7cb1ea', ctr: '#10b981', position: '#e07b5f' };

/** Google Search Console + Ahrefs Domain Rating for this site, for the dashboard's period. */
export function SeoPanel() {
  const { site, q, reloadKey } = useDash();
  const t = useT();
  const [bump, setBump] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const esAdmin = useEsAdmin();
  const range = qs({ ...q, filters: {} });
  const { data } = useApi<Seo>(`/api/sites/${site.id}/seo?${range}`, reloadKey + bump);
  const [metric, setMetric] = useState<Metric>('clicks');
  const [tab, setTab] = useState<'query' | 'page' | 'semanas' | 'posiciones' | 'redirects'>('query');

  async function sync() {
    setSyncing(true);
    await api(`/api/sites/${site.id}/seo/sync`, { method: 'POST' }).catch(() => {});
    setSyncing(false);
    setBump((b) => b + 1);
  }

  if (!data) return <div className="card h-[120px] animate-pulse bg-stone-50" />;
  const g = data.gsc;
  const hasData = g.series.some((d) => d.impressions !== null);

  const tiles: { key: Metric; label: string; value: string; delta: React.ReactNode }[] = [
    { key: 'clicks', label: t('seo.clicks'), value: fmtNumber(g.current.clicks), delta: <Delta cur={g.current.clicks} prev={g.previous.clicks} /> },
    { key: 'impressions', label: t('seo.impressions'), value: fmtNumber(g.current.impressions), delta: <Delta cur={g.current.impressions} prev={g.previous.impressions} /> },
    { key: 'ctr', label: 'CTR', value: fmtPct(g.current.ctr, 2), delta: <DeltaAbs cur={g.current.ctr * 100} prev={g.previous.ctr * 100} digits={2} /> },
    {
      key: 'position',
      label: t('seo.avgPosition'),
      value: g.current.position ? g.current.position.toFixed(1) : '—',
      delta: <DeltaAbs cur={g.current.position || null} prev={g.previous.position || null} invert />,
    },
  ];

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 px-5 py-3">
        <GoogleG />
        <div className="font-semibold">{t('seo.title')}</div>
        {g.property && <span className="truncate text-xs text-stone-400">{g.property}</span>}
        <div className="flex-1" />
        {g.lastDate && (
          <span className="text-xs text-stone-400">
            {t('seo.dataUntil', { date: bucketLabel(g.lastDate, 'day', true) })}
            {g.firstDate && ` · ${t('seo.historyFrom', { date: bucketLabel(g.firstDate.slice(0, 7), 'month', true) })}`}
          </span>
        )}
        <button className="btn px-2.5 py-1 text-xs" onClick={() => navigate(`/site/${site.id}/seo/reportes`)}>
          Reportes SEO
        </button>
        {esAdmin && (g.configured || data.dr.configured) && (
          <button className="btn px-2.5 py-1 text-xs" onClick={sync} disabled={syncing}>
            {syncing ? t('seo.syncing') : t('seo.sync')}
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 border-stone-100 lg:border-r">
          {!g.configured ? (
            <Setup kind="gsc" />
          ) : g.error === 'no-property' ? (
            <div className="p-6 text-sm text-stone-600">
              {t('seo.noProperty', { domain: site.domain })}{' '}
              <button className="underline" onClick={() => navigate(`/site/${site.id}/settings`)}>
                {t('seo.chooseProperty')}
              </button>
            </div>
          ) : g.error && !hasData ? (
            <div className="p-6 text-sm text-red-600">{g.error}</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4">
                {tiles.map((k) => (
                  <button key={k.key} className={`border-b border-r border-stone-100 px-5 py-3 text-left hover:bg-stone-50 ${metric === k.key ? 'bg-stone-50/70' : ''}`} onClick={() => setMetric(k.key)}>
                    <div className="flex items-center gap-1.5 text-sm text-stone-500">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[k.key], opacity: metric === k.key ? 1 : 0.3 }} />
                      {k.label}
                    </div>
                    <div className="mt-0.5 text-2xl font-semibold tracking-tight">{k.value}</div>
                    {k.delta}
                  </button>
                ))}
              </div>
              <SeoChart data={data} metric={metric} />
            </>
          )}
        </div>
        <DrCard dr={data.dr} />
      </div>

      {g.configured && !g.error && (
        <div className="border-t border-stone-100">
          <div className="flex items-center justify-between px-5 pt-3">
            <div className="tabs">
              <button className={`tab ${tab === 'query' ? 'tab-active' : ''}`} onClick={() => setTab('query')}>
                {t('seo.queries')}
              </button>
              <button className={`tab ${tab === 'page' ? 'tab-active' : ''}`} onClick={() => setTab('page')}>
                {t('seo.pages')}
              </button>
              <button className={`tab ${tab === 'semanas' ? 'tab-active' : ''}`} onClick={() => setTab('semanas')}>
                Semana a semana
              </button>
              <button className={`tab ${tab === 'posiciones' ? 'tab-active' : ''}`} onClick={() => setTab('posiciones')}>
                Posiciones
              </button>
              <button className={`tab ${tab === 'redirects' ? 'tab-active' : ''}`} onClick={() => setTab('redirects')}>
                Redirects
              </button>
            </div>
          </div>
          {tab === 'semanas' ? (
            <SemanasSeo reload={reloadKey + bump} />
          ) : tab === 'posiciones' ? (
            <Posiciones reload={reloadKey + bump} />
          ) : tab === 'redirects' ? (
            <Redirects reload={reloadKey + bump} onCambio={() => setBump((b) => b + 1)} />
          ) : (
            <TopTable dim={tab} range={range} reload={reloadKey + bump} />
          )}
        </div>
      )}
    </div>
  );
}

function SeoChart({ data, metric }: { data: Seo; metric: Metric }) {
  const t = useT();
  const prevKey = metric === 'clicks' ? 'prevClicks' : metric === 'impressions' ? 'prevImpressions' : null;
  const fmt = (v: number) => (metric === 'ctr' ? fmtPct(v, 1) : metric === 'position' ? v.toFixed(1) : fmtNumber(v));
  const serie = data.gsc.series;
  const primero = serie[0]?.date ?? '';
  // Una línea por día con cambios o con el inicio de una actualización de Google (si empezó antes del periodo, en el primer día).
  const porDia = new Map<string, SeoAnotacion[]>();
  for (const a of data.anotaciones ?? []) {
    const d = a.fecha < primero ? primero : a.fecha;
    porDia.set(d, [...(porDia.get(d) ?? []), a]);
  }
  const marcas = [...porDia.entries()];
  return (
    <div className="px-2 pb-3 pt-4 sm:px-4">
    <div className="h-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data.gsc.series} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="seo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COLORS[metric]} stopOpacity={0.25} />
              <stop offset="100%" stopColor={COLORS[metric]} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#efedea" strokeDasharray="4 4" />
          <XAxis dataKey="date" tickFormatter={(b) => bucketLabel(b, 'day')} tick={{ fill: '#a8a29e', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis
            tick={{ fill: '#a8a29e', fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            width={44}
            reversed={metric === 'position'}
            domain={metric === 'position' ? ['dataMin', 'dataMax'] : [0, 'auto']}
            tickFormatter={(v) => fmt(v)}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as Seo['gsc']['series'][0];
              const notas = porDia.get(d.date) ?? [];
              return (
                <div className="card min-w-[190px] max-w-[320px] px-4 py-3 text-sm">
                  <div className="mb-1 font-medium">{bucketLabel(d.date, 'day', true)}</div>
                  <TipRow label={t('seo.clicks')} value={d.clicks === null ? '—' : fmtNumber(d.clicks)} prev={d.prevClicks} />
                  <TipRow label={t('seo.impressions')} value={d.impressions === null ? '—' : fmtNumber(d.impressions)} prev={d.prevImpressions} />
                  <TipRow label="CTR" value={d.ctr === null ? '—' : fmtPct(d.ctr, 2)} />
                  <TipRow label={t('seo.position')} value={d.position === null ? '—' : d.position.toFixed(1)} />
                  {notas.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs">
                      {notas.slice(0, 6).map((n, i) => (
                        <div key={i} className={n.tipo === 'google' ? 'text-amber-700' : 'text-violet-700'}>
                          {n.tipo === 'google' ? 'Google: ' : 'Cambio: '}
                          {n.texto}
                          {n.url && <span className="text-stone-400"> · {n.url.replace(/^https?:\/\/[^/]+/, '') || '/'}</span>}
                        </div>
                      ))}
                      {notas.length > 6 && <div className="text-stone-400">y {notas.length - 6} más</div>}
                    </div>
                  )}
                </div>
              );
            }}
          />
          {prevKey && <Line type="monotone" dataKey={prevKey} stroke="#a8a29e" strokeWidth={1.5} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />}
          <Area type="monotone" dataKey={metric} stroke={COLORS[metric]} strokeWidth={2.5} fill="url(#seo)" dot={false} connectNulls isAnimationActive={false} />
          {marcas.map(([dia, notas]) => (
            <ReferenceLine
              key={'nota-' + dia}
              x={dia}
              stroke={notas.some((n) => n.tipo === 'google') ? '#d97706' : '#8b5cf6'}
              strokeOpacity={0.9}
              strokeWidth={1.5}
              strokeDasharray="3 3"
              ifOverflow="extendDomain"
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
      {marcas.length > 0 && (
        <div className="flex gap-4 px-2 pt-1 text-xs text-stone-500">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 border-l-2 border-dashed border-violet-500" /> Cambio publicado
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 border-l-2 border-dashed border-amber-600" /> Actualización de Google
          </span>
        </div>
      )}
    </div>
  );
}

function TipRow({ label, value, prev }: { label: string; value: string; prev?: number | null }) {
  return (
    <div className="flex items-center justify-between gap-6 py-0.5">
      <span className="text-stone-500">{label}</span>
      <span className="font-medium">
        {value}
        {prev != null && <span className="ml-1.5 text-xs font-normal text-stone-400">({fmtNumber(prev)})</span>}
      </span>
    </div>
  );
}

function DrCard({ dr }: { dr: Seo['dr'] }) {
  const t = useT();
  const v = dr.dr4 ?? dr.dr3;
  return (
    <div className="flex flex-col border-t border-stone-100 p-5 lg:border-t-0">
      <div className="flex items-center justify-between text-sm text-stone-500">
        <span>{t('seo.drTitle')}</span>
        <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-500">Ahrefs</span>
      </div>
      {v === null ? (
        dr.error ? (
          <div className="mt-3 text-sm text-stone-600">
            <div className="text-amber-700">No se pudo leer el Domain Rating de Ahrefs.</div>
            <div className="mt-0.5 break-words text-xs text-stone-400">Ahrefs contestó: {dr.error}</div>
            {!dr.configured && <Setup kind="ahrefs" compact />}
          </div>
        ) : !dr.configured ? (
          <Setup kind="ahrefs" compact />
        ) : (
          <div className="mt-3 text-sm text-stone-400">{t('seo.drPending')}</div>
        )
      ) : (
        <>
          <div className="mt-2 flex items-end gap-4">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-orange-600">DR4</div>
              <div className="text-5xl font-semibold leading-none tracking-tight">{dr.dr4 ?? '—'}</div>
              <DeltaAbs cur={dr.dr4} prev={dr.dr4Before} digits={0} />
            </div>
            <div className="pb-1">
              <div className="text-[11px] font-medium uppercase tracking-wide text-stone-400">DR3</div>
              <div className="text-2xl font-semibold leading-none text-stone-500">{dr.dr3 ?? '—'}</div>
              <DeltaAbs cur={dr.dr3} prev={dr.dr3Before} digits={0} />
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-gradient-to-r from-orange-300 to-orange-500" style={{ width: `${Math.min(100, v)}%` }} />
          </div>
          {dr.history.length > 1 && (
            <div className="mt-3 h-[70px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dr.history} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
                  <YAxis hide domain={['dataMin - 2', 'dataMax + 2']} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as Seo['dr']['history'][0];
                      return (
                        <div className="card px-3 py-2 text-xs">
                          <div className="font-medium">{bucketLabel(d.date, 'day', true)}</div>
                          DR4 {d.dr4 ?? '—'} · DR3 {d.dr3 ?? '—'}
                        </div>
                      );
                    }}
                  />
                  <Line type="stepAfter" dataKey="dr3" stroke="#c4c0bb" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
                  <Line type="stepAfter" dataKey="dr4" stroke="#f97316" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="mt-3 text-xs leading-relaxed text-stone-500">{t('seo.drExplain')}</p>
          {dr.updated && <p className="mt-1 text-xs text-stone-400">{t('seo.drUpdated', { date: bucketLabel(dr.updated, 'day', true) })}</p>}
        </>
      )}
      <div className="flex-1" />
      <a className="mt-3 text-[11px] text-stone-400 underline-offset-2 hover:underline" href="https://ahrefs.com/website-authority-checker" target="_blank" rel="noreferrer">
        Domain Rating by Ahrefs
      </a>
    </div>
  );
}

function TopTable({ dim, range, reload }: { dim: 'query' | 'page'; range: string; reload: number }) {
  const { site, addFilter } = useDash();
  const t = useT();
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const { data, loading } = useApi<{ rows: SeoTopRow[]; error?: string; redirects?: number }>(`/api/sites/${site.id}/seo/top?dim=${dim}&${range}`, reload);
  const busca = search.toLowerCase();
  const rows = (data?.rows ?? []).filter((r) => !search || r.key.toLowerCase().includes(busca) || r.hijos?.some((h) => h.key.toLowerCase().includes(busca)));
  const abrir = (k: string) =>
    setAbiertas((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const shown = all ? rows : rows.slice(0, 12);
  const max = Math.max(1, ...rows.map((r) => r.clicks));
  return (
    <div className="px-5 pb-4">
      <div className="mt-3 flex items-center justify-between gap-3">
        <input className="input max-w-[260px] py-1.5" placeholder={t('portfolio.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="text-xs text-stone-400">
          {dim === 'page' ? t('seo.pageHint') : t('seo.queryHint')}
          {dim === 'page' && !!data?.redirects && ` · incluye ${fmtNumber(data.redirects)} redirects 301`}
        </span>
      </div>
      {data?.error && <div className="mt-3 text-sm text-red-600">{data.error}</div>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-stone-500">
            <tr>
              <th className="py-2 font-medium">{dim === 'query' ? t('seo.query') : t('seo.page')}</th>
              <th className="w-[110px] py-2 text-right font-medium">{t('seo.clicks')}</th>
              <th className="w-[110px] py-2 text-right font-medium">{t('seo.impr')}</th>
              <th className="w-[80px] py-2 text-right font-medium">CTR</th>
              <th className="w-[100px] py-2 text-right font-medium">{t('seo.position')}</th>
            </tr>
          </thead>
          <tbody className={loading ? 'opacity-50' : ''}>
            {shown.map((r) => (
              <Fragment key={r.key}>
              <tr
                className={`border-t border-stone-50 ${dim === 'page' ? 'cursor-pointer hover:bg-stone-50' : ''}`}
                onClick={() => dim === 'page' && addFilter('page', r.key.split('?')[0])}
                title={dim === 'page' ? t('seo.filterPage') : undefined}
              >
                <td className="relative py-1.5 pr-3">
                  <div className="absolute inset-y-1 left-0 rounded bg-violet-50" style={{ width: `${(r.clicks / max) * 100}%` }} />
                  <span className="relative block truncate px-1.5" style={{ maxWidth: 520 }}>
                    {!!r.hijos?.length && (
                      <button
                        className="mr-1.5 rounded bg-amber-50 px-1 text-[10px] font-medium text-amber-700 hover:bg-amber-100"
                        title="URLs viejas que redirigen aquí (301): ya están sumadas en esta fila"
                        onClick={(e) => {
                          e.stopPropagation();
                          abrir(r.key);
                        }}
                      >
                        {abiertas.has(r.key) ? '▾' : '▸'} +{r.hijos.length} 301
                      </button>
                    )}
                    {r.key}
                    {r.prevImpressions === 0 && <span className="ml-2 rounded bg-sky-50 px-1 text-[10px] font-medium text-sky-700">{t('seo.newBadge')}</span>}
                  </span>
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {fmtNumber(r.clicks)} <Delta cur={r.clicks} prev={r.prevClicks} className="ml-1 inline-block w-[46px]" />
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {fmtNumber(r.impressions)} <Delta cur={r.impressions} prev={r.prevImpressions} className="ml-1 inline-block w-[46px]" />
                </td>
                <td className="py-1.5 text-right tabular-nums">{fmtPct(r.ctr, 1)}</td>
                <td className="py-1.5 text-right tabular-nums">
                  {r.position.toFixed(1)} <span className="ml-1 inline-block w-[36px]"><DeltaAbs cur={r.position} prev={r.prevPosition} invert /></span>
                </td>
              </tr>
              {abiertas.has(r.key) && r.propia && (
                <tr className="bg-stone-50/60 text-xs text-stone-500">
                  <td className="py-1 pl-6 pr-3">esta URL sola</td>
                  <td className="py-1 text-right tabular-nums">{fmtNumber(r.propia.clicks)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtNumber(r.propia.impressions)}</td>
                  <td colSpan={2} />
                </tr>
              )}
              {abiertas.has(r.key) &&
                r.hijos?.map((h) => (
                  <tr key={h.key} className="bg-stone-50/60 text-xs text-stone-500">
                    <td className="py-1 pl-6 pr-3">
                      <span className="block truncate" style={{ maxWidth: 500 }} title={h.via.length ? `${h.key} → ${h.via.join(' → ')} → ${r.key}` : undefined}>
                        ↳ {h.key}
                        <span className="ml-2 text-stone-400">
                          301{h.dia ? ` desde el ${bucketLabel(h.dia, 'day', true)}` : ''}
                          {h.via.length ? ` · vía ${h.via.join(' → ')}` : ''}
                        </span>
                      </span>
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {fmtNumber(h.clicks)} <span className="ml-1 inline-block w-[46px] text-stone-400">{h.prevClicks ? `antes ${fmtNumber(h.prevClicks)}` : ''}</span>
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {fmtNumber(h.impressions)} <span className="ml-1 inline-block w-[46px] text-stone-400">{h.prevImpressions ? `antes ${fmtNumber(h.prevImpressions)}` : ''}</span>
                    </td>
                    <td className="py-1 text-right tabular-nums">{h.impressions ? fmtPct(h.clicks / h.impressions, 1) : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{h.impressions ? h.position.toFixed(1) : '—'}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {data && !rows.length && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-stone-400">
                  {t('seo.noRows')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > 12 && (
        <button className="mt-2 w-full text-center text-xs font-medium uppercase tracking-wide text-stone-500 hover:text-ink" onClick={() => setAll((a) => !a)}>
          {all ? t('seo.showLess') : t('seo.showAll', { n: rows.length })}
        </button>
      )}
    </div>
  );
}

/** The site's 301s (old URL → new URL, since when). Pasting a `_redirects` file adds them in bulk. */
function Redirects({ reload, onCambio }: { reload: number; onCambio: () => void }) {
  const { site } = useDash();
  const esAdmin = useEsAdmin();
  const [bump, setBump] = useState(0);
  const [texto, setTexto] = useState('');
  const [dia, setDia] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const { data } = useApi<{ total: number; redirects: SeoRedirect[] }>(`/api/sites/${site.id}/seo/redirects`, reload + bump);

  async function guardar() {
    setMsg(null);
    const r = await api<{ guardados: number; ignorados: unknown[]; ignoradosDelArchivo?: unknown[] }>(`/api/sites/${site.id}/seo/redirects`, {
      method: 'POST',
      json: { archivo: texto, dia: dia || undefined, fuente: 'pegado en el dashboard' },
    }).catch((e) => ({ error: (e as Error).message }) as any);
    if (r.error) return setMsg(r.error);
    const fuera = (r.ignorados?.length ?? 0) + (r.ignoradosDelArchivo?.length ?? 0);
    setMsg(`${r.guardados} guardados${fuera ? ` · ${fuera} fuera (sin 301, comodín o ciclo)` : ''}`);
    setTexto('');
    setBump((b) => b + 1);
    onCambio();
  }

  async function quitar(desde: string) {
    await api(`/api/sites/${site.id}/seo/redirects?desde=${encodeURIComponent(desde)}`, { method: 'DELETE' }).catch(() => {});
    setBump((b) => b + 1);
    onCambio();
  }

  if (!data) return <div className="px-5 py-6 text-sm text-stone-400">Cargando…</div>;
  return (
    <div className="px-5 pb-4">
      <p className="mt-3 text-xs leading-relaxed text-stone-500">
        Search Console mide la URL vieja y la nueva por separado. Con cada 301 aquí, la pestaña Páginas suma la vieja dentro de la nueva (una cadena A → B → C cuenta en C) y las
        oportunidades dejan de verlas como dos páginas peleando.
      </p>
      {esAdmin && (
        <div className="mt-3 rounded-lg border border-stone-100 p-3">
          <textarea
            className="input h-24 w-full font-mono text-xs"
            placeholder={'Pega líneas de _redirects:\n/post-viejo/ /post-nuevo/ 301'}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-stone-500">
            <label>
              Redirige desde <input type="date" className="input ml-1 py-1 text-xs" value={dia} onChange={(e) => setDia(e.target.value)} />
            </label>
            <span>(vacío = hoy)</span>
            <div className="flex-1" />
            {msg && <span>{msg}</span>}
            <button className="btn px-2.5 py-1 text-xs" disabled={!texto.trim()} onClick={guardar}>
              Agregar
            </button>
          </div>
        </div>
      )}
      {data.redirects.length > 0 ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-stone-500">
              <tr>
                <th className="py-2 font-medium">URL vieja</th>
                <th className="py-2 font-medium">Cuenta en</th>
                <th className="w-[120px] py-2 text-right font-medium">Desde</th>
                {esAdmin && <th className="w-[40px]" />}
              </tr>
            </thead>
            <tbody>
              {data.redirects.map((r) => (
                <tr key={r.desde} className="border-t border-stone-50" title={r.fuente ?? undefined}>
                  <td className="truncate py-1.5 pr-3" style={{ maxWidth: 320 }}>
                    {r.desde}
                  </td>
                  <td className="truncate py-1.5 pr-3" style={{ maxWidth: 320 }} title={r.cadena ? r.cadena.join(' → ') : undefined}>
                    {r.destino}
                    {r.cadena && <span className="ml-1.5 text-[10px] text-stone-400">{r.cadena.length - 1} saltos</span>}
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-stone-500">{bucketLabel(r.dia, 'day', true)}</td>
                  {esAdmin && (
                    <td className="py-1.5 text-right">
                      <button className="text-xs text-stone-400 hover:text-red-600" title="Quitar" onClick={() => quitar(r.desde)}>
                        ✕
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="py-6 text-center text-sm text-stone-400">Aún no hay redirects de este sitio.</div>
      )}
    </div>
  );
}

interface PosicionesData {
  fecha: string | null;
  anterior: string | null;
  busquedas: { keyword: string; posicion: number | null; antes?: number | null; url: string | null; top3: { posicion: number; dominio: string; url: string }[]; enGsc?: number | null; dudosa?: boolean }[];
  dudosas?: number;
  confiable?: boolean;
  gasto: { configurado: boolean; presupuesto: number; gasto: number; llamadas: number; deCache: number };
}

/** Weekly Google México position for the searches the site already shows up for (DataForSEO, Mondays). */
function Posiciones({ reload }: { reload: number }) {
  const { site } = useDash();
  const { data } = useApi<PosicionesData>(`/api/sites/${site.id}/seo/posiciones`, reload);
  if (!data) return <div className="px-5 py-6 text-sm text-stone-400">Cargando…</div>;
  const g = data.gasto;
  return (
    <div className="px-5 pb-4">
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
        <span>
          {data.fecha
            ? `Revisado el ${bucketLabel(data.fecha, 'day', true)} en Google México${data.anterior ? ` · comparado con el ${bucketLabel(data.anterior, 'day', true)}` : ''}`
            : g.configurado
              ? 'La primera revisión corre el lunes con las búsquedas que ya te dan impresiones.'
              : 'Falta conectar DataForSEO (DATAFORSEO_LOGIN y DATAFORSEO_PASSWORD como Secret en Runtime).'}
        </span>
        {g.configurado && (
          <span>
            DataForSEO este mes: {g.gasto.toFixed(2)} de {g.presupuesto} USD · {g.deCache} de {g.llamadas} respuestas sin costo (caché)
          </span>
        )}
      </div>
      {(data.dudosas ?? 0) > 0 && (
        <p className={`mt-2 rounded-md px-3 py-2 text-xs ${data.confiable === false ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
          {data.confiable === false
            ? `No confíes en esta revisión: en ${data.dudosas} búsquedas Google le dio a DataForSEO resultados que no cuadran con Search Console (SERP contaminado). Usa la posición de Search Console.`
            : `${data.dudosas} búsqueda${data.dudosas === 1 ? '' : 's'} no cuadra${data.dudosas === 1 ? '' : 'n'} con Search Console: márcala${data.dudosas === 1 ? '' : 's'} como dudosa${data.dudosas === 1 ? '' : 's'}.`}
        </p>
      )}
      {data.busquedas.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-stone-500">
              <tr>
                <th className="py-2 font-medium">{'Búsqueda'}</th>
                <th className="w-[110px] py-2 text-right font-medium">Posición</th>
                <th className="w-[110px] py-2 text-right font-medium">Search Console</th>
                <th className="py-2 pl-4 font-medium">Arriba de ti</th>
              </tr>
            </thead>
            <tbody>
              {data.busquedas.map((b) => {
                const delta = b.antes != null && b.posicion != null ? b.antes - b.posicion : null;
                return (
                  <tr key={b.keyword} className="border-t border-stone-50">
                    <td className="py-1.5 pr-3">
                      <span className="block truncate" style={{ maxWidth: 420 }} title={b.url ?? undefined}>
                        {b.keyword}
                      </span>
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {b.dudosa && (
                        <span className="mr-1 text-amber-600" title="No cuadra con Search Console: puede ser un SERP contaminado">
                          ⚠
                        </span>
                      )}
                      {b.posicion ?? <span className="text-stone-400">+30</span>}
                      {delta !== null && delta !== 0 && (
                        <span className={`ml-1.5 text-xs font-medium ${delta > 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                          {delta > 0 ? '↑' : '↓'}
                          {Math.abs(delta)}
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-stone-500">{b.enGsc ?? '—'}</td>
                    <td className="truncate py-1.5 pl-4 text-xs text-stone-500" style={{ maxWidth: 360 }}>
                      {b.top3
                        .filter((o) => o.posicion !== b.posicion)
                        .map((o) => o.dominio)
                        .join(' · ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Setup({ kind, compact = false }: { kind: 'gsc' | 'ahrefs'; compact?: boolean }) {
  const t = useT();
  if (kind === 'ahrefs') {
    return (
      <div className={`${compact ? 'mt-3' : 'p-6'} text-sm text-stone-600`}>
        <p>{t('seo.setupAhrefs')}</p>
        <code className="code mt-2 text-[12px]">npx wrangler secret put AHREFS_API_KEY</code>
      </div>
    );
  }
  return (
    <div className="p-6 text-sm text-stone-600">
      <p className="font-medium text-ink">{t('seo.setupGscTitle')}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>{t('seo.setupGsc1')}</li>
        <li>{t('seo.setupGsc2')}</li>
        <li>{t('seo.setupGsc3')}</li>
      </ol>
      <code className="code mt-3 text-[12px]">npx wrangler secret put GSC_SERVICE_ACCOUNT &lt; service-account.json</code>
      <p className="mt-2 text-xs text-stone-400">{t('seo.setupGscNote')}</p>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
