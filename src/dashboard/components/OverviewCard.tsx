import { useState } from 'react';
import { usePref } from '../lib/prefs';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Kpis, Overview } from '../lib/api';
import { useDash } from '../lib/context';
import { bucketLabel, fmtDuration, fmtNumber, fmtPct } from '../lib/format';
import { useT } from '../lib/i18n';

type Metric = 'visitors' | 'revenue';

function Change({ cur, prev, invert = false }: { cur: number; prev: number; invert?: boolean }) {
  if (!prev) return <span className="text-xs text-stone-400">—</span>;
  const pct = (cur - prev) / prev;
  if (!Number.isFinite(pct)) return null;
  const up = pct >= 0;
  const good = invert ? !up : up;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs ${good ? 'text-emerald-600' : 'text-red-500'}`}>
      {Math.abs(Math.round(pct * 100))}% {up ? '↑' : '↓'}
    </span>
  );
}

export function OverviewCard({ data, onBucketClick, onLive }: { data: Overview | null; onBucketClick?: (bucket: string) => void; onLive?: () => void }) {
  const { money } = useDash();
  const t = useT();
  const [hidden, setHidden] = usePref<Record<Metric, boolean>>('ml_chart_hidden', { visitors: false, revenue: false });
  const [compare, setCompare] = useState(() => {
    try {
      return localStorage.getItem('ml_compare') !== '0';
    } catch {
      return true;
    }
  });
  const toggleCompare = () => {
    setCompare((v) => {
      try {
        localStorage.setItem('ml_compare', v ? '0' : '1');
      } catch {
        // ignore
      }
      return !v;
    });
  };
  const c = data?.current;
  const p = data?.previous;

  const kpis: { key: keyof Kpis | 'online'; label: string; value: string; invert?: boolean; metric?: Metric; dot?: string }[] = c
    ? [
        { key: 'visitors', label: t('metric.visitors'), value: fmtNumber(c.visitors), metric: 'visitors', dot: 'bg-visitors' },
        { key: 'revenue', label: t('metric.revenue'), value: money(c.revenue, true), metric: 'revenue', dot: 'bg-revenue' },
        { key: 'conversionRate', label: t('metric.conversionRate'), value: fmtPct(c.conversionRate, c.conversionRate >= 0.1 ? 0 : 2) },
        { key: 'revenuePerVisitor', label: t('overview.revenuePerVisitor'), value: money(c.revenuePerVisitor) },
        { key: 'bounceRate', label: t('metric.bounceRate'), value: fmtPct(c.bounceRate), invert: true },
        { key: 'avgDuration', label: t('metric.sessionTime'), value: fmtDuration(c.avgDuration) },
      ]
    : [];

  const g = data?.range.granularity ?? 'day';

  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-2 border-b border-stone-100 sm:grid-cols-4 lg:grid-cols-7">
        {kpis.map((k) => (
          <button
            key={k.key}
            className={`border-stone-100 px-5 py-4 text-left lg:border-r ${k.metric ? 'hover:bg-stone-50' : 'cursor-default'}`}
            onClick={() => k.metric && setHidden((h) => ({ ...h, [k.metric!]: !h[k.metric!] }))}
            title={k.metric ? t('overview.showHide') : undefined}
          >
            <div className="flex items-center gap-1.5 text-sm text-stone-500">
              {k.dot && <span className={`h-2.5 w-2.5 rounded-sm ${k.dot} ${hidden[k.metric!] ? 'opacity-25' : ''}`} />}
              {k.label}
            </div>
            <div className="mt-1 text-[28px] font-semibold leading-tight tracking-tight">{k.value}</div>
            <Change cur={c![k.key as keyof Kpis]} prev={p![k.key as keyof Kpis]} invert={k.invert} />
          </button>
        ))}
        {data && (
          <button className="px-5 py-4 text-left hover:bg-stone-50" onClick={onLive} title={t('overview.openLiveMap')}>
            <div className="flex items-center gap-1.5 text-sm text-stone-500">
              {t('overview.online')} <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
            </div>
            <div className="mt-1 text-[28px] font-semibold leading-tight">{data.online}</div>
            <div className="text-xs text-stone-400">{t('overview.viewOnMap')}</div>
          </button>
        )}
        {!data && <div className="col-span-full h-[98px] animate-pulse bg-stone-50" />}
      </div>

      {data && (
        <div className="flex justify-end px-5 pt-3">
          <button className="flex items-center gap-2 text-xs text-stone-500 hover:text-ink" onClick={toggleCompare}>
            <span className={`w-5 border-t-2 border-dashed ${compare ? 'border-stone-400' : 'border-stone-200'}`} />
            {compare ? t('overview.hidePrevious') : t('overview.showPrevious')}
          </button>
        </div>
      )}
      <div className="h-[340px] px-2 pb-3 pt-2 sm:px-4">
        {data && (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data.series}
              margin={{ top: 5, right: 5, left: 0, bottom: 0 }}
              style={{ cursor: onBucketClick ? 'pointer' : undefined }}
              onClick={(e: any) => {
                const b = e?.activeLabel ?? e?.activePayload?.[0]?.payload?.bucket;
                if (b && onBucketClick) onBucketClick(String(b));
              }}
            >
              <defs>
                <linearGradient id="vis" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8dbdf0" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#8dbdf0" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#efedea" strokeDasharray="4 4" />
              <XAxis
                dataKey="bucket"
                tickFormatter={(b) => bucketLabel(b, g)}
                tick={{ fill: '#a8a29e', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                yAxisId="v"
                tick={{ fill: '#a8a29e', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={44}
                allowDecimals={false}
                tickFormatter={(v) => fmtNumber(v)}
              />
              <YAxis
                yAxisId="r"
                orientation="right"
                tick={{ fill: '#a8a29e', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={(v) => money(v, true)}
                hide={hidden.revenue}
                // Headroom keeps revenue bars in the lower part of the chart, under the visitors line.
                domain={[0, (max: number) => Math.max(1, Math.ceil(max * 1.6))]}
              />
              <Tooltip
                cursor={{ fill: 'rgba(28,25,23,0.03)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as Overview['series'][0];
                  return (
                    <div className="card min-w-[180px] px-4 py-3 text-sm">
                      <div className="mb-2 font-medium">{bucketLabel(d.bucket, g, true)}</div>
                      <Row color="bg-visitors" label={t('common.visitors')} value={fmtNumber(d.visitors)} />
                      {compare && d.prevVisitors !== undefined && (
                        <Row color="bg-stone-300" label={t('overview.previousPeriod')} value={fmtNumber(d.prevVisitors)} />
                      )}
                      <Row color="bg-stone-300" label={t('common.pageviews')} value={fmtNumber(d.pageviews)} />
                      <Row color="bg-revenue" label={t('common.revenue')} value={money(d.revenue)} />
                      {d.payments > 0 && <Row color="bg-revenueSoft" label={t('visitor.payments')} value={String(d.payments)} />}
                      {d.payments > 0 && onBucketClick && <div className="mt-1 text-xs text-stone-400">Clic para ver quién pagó</div>}
                      {!!d.cambios?.length && (
                        <div className="mt-2 max-w-[280px] border-t border-stone-100 pt-2">
                          <div className="mb-1 text-xs font-medium text-violet-600">
                            {d.cambios.length === 1 ? '1 cambio' : `${d.cambios.length} cambios`}
                          </div>
                          {d.cambios.slice(0, 5).map((c) => (
                            <div key={c.ts + c.titulo} className="truncate text-xs text-stone-600">
                              {c.area ? `${c.area} · ` : ''}
                              {c.titulo}
                            </div>
                          ))}
                          {d.cambios.length > 5 && <div className="text-xs text-stone-400">+{d.cambios.length - 5} más</div>}
                        </div>
                      )}
                    </div>
                  );
                }}
              />
              {data.series
                .filter((d) => d.cambios?.length)
                .map((d) => (
                  <ReferenceLine
                    key={'cambio-' + d.bucket}
                    x={d.bucket}
                    yAxisId="v"
                    stroke="#8b5cf6"
                    strokeOpacity={0.9}
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                    ifOverflow="extendDomain"
                  />
                ))}
              {!hidden.revenue && (
                <Bar yAxisId="r" dataKey="revenue" fill="#e07b5f" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              )}
              {!hidden.visitors && compare && (
                <Line
                  yAxisId="v"
                  type="monotone"
                  dataKey="prevVisitors"
                  stroke="#a8a29e"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
              {!hidden.visitors && (
                <Area
                  yAxisId="v"
                  type="monotone"
                  dataKey="visitors"
                  stroke="#7cb1ea"
                  strokeWidth={2.5}
                  fill="url(#vis)"
                  dot={false}
                  activeDot={{ r: 4, fill: '#7cb1ea', stroke: '#fff', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function Row({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-6 py-0.5">
      <span className="flex items-center gap-2 text-stone-500">
        <span className={`h-2.5 w-2.5 rounded-sm ${color}`} />
        {label}
      </span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
