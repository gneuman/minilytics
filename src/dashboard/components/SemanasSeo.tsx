import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SeoSemana, SeoSemanas } from '../lib/api';
import { useDash } from '../lib/context';
import { fmtNumber } from '../lib/format';
import { useApi } from '../lib/useApi';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const corto = (d: string) => `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]}`;
const IA = ['ChatGPT', 'Gemini', 'Perplexity', 'Copilot', 'Claude', 'Otras'];

function Cambio({ v }: { v: number | null }) {
  if (v === null) return <span className="text-stone-400">—</span>;
  const c = v > 0 ? 'text-emerald-600' : v < 0 ? 'text-red-600' : 'text-stone-500';
  return (
    <span className={c}>
      {v > 0 ? '+' : ''}
      {v.toFixed(1)}%
    </span>
  );
}

/**
 * Semanas completas de lunes a domingo: clics con y sin marca, visitas de asistentes de IA y,
 * en cada semana, los cambios publicados y las actualizaciones de Google. Sin créditos.
 */
export function SemanasSeo({ reload }: { reload: number }) {
  const { site } = useDash();
  const { data, loading } = useApi<SeoSemanas>(`/api/sites/${site.id}/seo/semanas?semanas=12`, reload);
  if (loading && !data) return <div className="m-5 h-[200px] animate-pulse rounded bg-stone-50" />;
  if (!data) return <div className="p-5 text-sm text-stone-500">No se pudo leer.</div>;
  const filas = data.semanas;
  const c = data.comparacion;
  const conIa = IA.filter((k) => filas.some((f) => f.ia.porFuente[k]));

  return (
    <div className="px-5 pb-5 pt-3">
      {c && (
        <div className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {(
            [
              ['Clics', c.clics],
              ['Sin marca', c.clicsSinMarca],
              ['Con marca', c.clicsMarca],
              ['Visitas de IA', c.visitasIa],
            ] as const
          ).map(([l, p]) => (
            <div key={l} className="rounded-lg border border-stone-100 px-3 py-2">
              <div className="text-xs text-stone-500">{l}</div>
              <div className="text-lg font-semibold">{p.despues === null ? '—' : fmtNumber(p.despues)}</div>
              <div className="text-xs">
                <Cambio v={p.cambio} /> <span className="text-stone-400">vs {p.antes === null ? '—' : fmtNumber(p.antes)}</span>
              </div>
            </div>
          ))}
          <div className="col-span-2 text-xs text-stone-500 sm:col-span-4">
            Últimas {c.semanas} semanas ({corto(c.despues.desde)} a {corto(c.despues.hasta)}) contra las {c.semanas} anteriores ({corto(c.antes.desde)} a {corto(c.antes.hasta)}), mismos días de la semana.
            {c.actualizacionesGoogle.length > 0 && <span className="text-amber-700"> Ojo: en la ventana hubo {c.actualizacionesGoogle.join(', ')}.</span>}
          </div>
        </div>
      )}

      <div className="h-[220px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={filas} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#efedea" strokeDasharray="4 4" />
            <XAxis dataKey="inicio" tickFormatter={corto} tick={{ fill: '#a8a29e', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={20} />
            <YAxis yAxisId="c" tick={{ fill: '#a8a29e', fontSize: 12 }} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => fmtNumber(v)} />
            <YAxis yAxisId="ia" orientation="right" tick={{ fill: '#a8a29e', fontSize: 12 }} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
            <Tooltip content={({ active, payload }) => (active && payload?.length ? <Tip s={payload[0].payload as SeoSemana} /> : null)} />
            <Bar yAxisId="c" stackId="c" dataKey={(f: SeoSemana) => f.clicsSinMarca ?? f.clics} name="Sin marca" fill="#8b5cf6" isAnimationActive={false} />
            <Bar yAxisId="c" stackId="c" dataKey={(f: SeoSemana) => f.clicsMarca ?? 0} name="Con marca" fill="#d8ccfb" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Line yAxisId="ia" type="monotone" dataKey={(f: SeoSemana) => f.ia.total} name="Visitas de IA" stroke="#10b981" strokeWidth={2} dot={false} isAnimationActive={false} />
            {filas
              .filter((f) => f.anotaciones.length)
              .map((f) => (
                <ReferenceLine
                  key={f.inicio}
                  yAxisId="c"
                  x={f.inicio}
                  stroke={f.anotaciones.some((a) => a.tipo === 'google') ? '#d97706' : '#8b5cf6'}
                  strokeDasharray="3 3"
                  strokeWidth={1.5}
                  ifOverflow="extendDomain"
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-4 pt-1 text-xs text-stone-500">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-violet-500" /> Clics sin marca</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-violet-200" /> Clics con marca</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-emerald-500" /> Visitas de IA</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 border-l-2 border-dashed border-violet-500" /> Cambio</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 border-l-2 border-dashed border-amber-600" /> Google</span>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="py-1.5 pr-3 font-medium">Semana</th>
              <th className="py-1.5 pr-3 text-right font-medium">Clics</th>
              <th className="py-1.5 pr-3 text-right font-medium">Sin marca</th>
              <th className="py-1.5 pr-3 text-right font-medium">Con marca</th>
              <th className="py-1.5 pr-3 text-right font-medium">Posición</th>
              <th className="py-1.5 pr-3 text-right font-medium">IA</th>
              <th className="py-1.5 font-medium">Cambios y Google</th>
            </tr>
          </thead>
          <tbody>
            {[...filas].reverse().map((f) => (
              <tr key={f.inicio} className="border-t border-stone-100 align-top">
                <td className="whitespace-nowrap py-1.5 pr-3">
                  {corto(f.inicio)} a {corto(f.fin)}
                  {f.dias < 7 && <span className="text-stone-400"> ({f.dias} días con datos)</span>}
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{fmtNumber(f.clics)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{f.clicsSinMarca === null ? '—' : fmtNumber(f.clicsSinMarca)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{f.clicsMarca === null ? '—' : fmtNumber(f.clicsMarca)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{f.posicion ?? '—'}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums" title={conIa.map((k) => `${k}: ${f.ia.porFuente[k] ?? 0}`).join(' · ')}>
                  {f.ia.total}
                </td>
                <td className="py-1.5 text-xs">
                  {f.anotaciones.slice(0, 4).map((a, i) => (
                    <div key={i} className={a.tipo === 'google' ? 'text-amber-700' : 'text-violet-700'}>
                      {a.tipo === 'google' ? 'Google: ' : `${corto(a.fecha)}: `}
                      {a.texto}
                    </div>
                  ))}
                  {f.anotaciones.length > 4 && <div className="text-stone-400">y {f.anotaciones.length - 4} más</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-stone-500">
        Marca: {data.marcas.join(', ') || '—'}
        {data.errorMarca && data.errorMarca !== 'sin-search-console' && <span className="text-red-600"> · No se pudo separar la marca: {data.errorMarca}</span>}. {data.nota}
      </p>
    </div>
  );
}

function Tip({ s }: { s: SeoSemana }) {
  const fuentes = Object.entries(s.ia.porFuente).sort((a, b) => b[1] - a[1]);
  return (
    <div className="card min-w-[200px] max-w-[320px] px-4 py-3 text-sm">
      <div className="mb-1 font-medium">
        {corto(s.inicio)} a {corto(s.fin)}
      </div>
      <div className="flex justify-between gap-4"><span className="text-stone-500">Clics</span><span>{fmtNumber(s.clics)}</span></div>
      <div className="flex justify-between gap-4"><span className="text-stone-500">Sin marca</span><span>{s.clicsSinMarca === null ? '—' : fmtNumber(s.clicsSinMarca)}</span></div>
      <div className="flex justify-between gap-4"><span className="text-stone-500">Con marca</span><span>{s.clicsMarca === null ? '—' : fmtNumber(s.clicsMarca)}</span></div>
      <div className="flex justify-between gap-4"><span className="text-stone-500">Visitas de IA</span><span>{s.ia.total}</span></div>
      {fuentes.length > 0 && <div className="text-xs text-stone-500">{fuentes.map(([k, v]) => `${k} ${v}`).join(' · ')}</div>}
      {s.anotaciones.length > 0 && (
        <div className="mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs">
          {s.anotaciones.slice(0, 5).map((a, i) => (
            <div key={i} className={a.tipo === 'google' ? 'text-amber-700' : 'text-violet-700'}>
              {a.tipo === 'google' ? 'Google: ' : 'Cambio: '}
              {a.texto}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
