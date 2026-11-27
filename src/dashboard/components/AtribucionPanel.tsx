import { navigate } from '../App';
import { qs, type ReporteAtribucion } from '../lib/api';
import { useDash } from '../lib/context';
import { useApi } from '../lib/useApi';

/** Where the period's revenue came from: linked to a visit, attributed by hand (channel and piece), unknown, pending. */
export function AtribucionPanel({ onVerVentas }: { onVerVentas?: () => void }) {
  const { site, q, reloadKey, money } = useDash();
  const { data } = useApi<ReporteAtribucion>(`/api/sites/${site.id}/atribucion/reporte?${qs({ ...q, filters: {} })}`, reloadKey);
  if (!data) return null;
  const r = data.resumen;
  const total = r.ligado + r.atribuido + r.desconocido + r.pendiente;
  if (!total) return null;
  const partes = [
    { k: 'Ligado a una visita', v: r.ligado, c: 'bg-visitors' },
    { k: 'Atribuido a mano', v: r.atribuido, c: 'bg-violet-500' },
    { k: 'No sé', v: r.desconocido, c: 'bg-stone-300' },
    { k: 'Por atribuir', v: r.pendiente, c: 'bg-amber-400' },
  ];
  const maxCanal = Math.max(1, ...data.porCanal.map((x) => x.ingresos));
  const maxPieza = Math.max(1, ...data.porPieza.map((x) => x.ingresos));
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold">¿De dónde salieron los ingresos?</div>
          <div className="text-xs text-stone-500">Ventas del periodo que no se ligaron a una visita, atribuidas por ti a un canal y a piezas de D100.</div>
        </div>
        <div className="flex flex-wrap gap-2">
        {onVerVentas && (
          <button className="btn" onClick={onVerVentas}>
            Ver ventas y clientes
          </button>
        )}
        {r.pendientes > 0 && (
          <button className="btn-dark" onClick={() => navigate(`/site/${site.id}/atribuir`)}>
            {r.pendientes} {r.pendientes === 1 ? 'venta' : 'ventas'} por atribuir →
          </button>
        )}
        {!r.pendientes && (
          <button className="btn" onClick={() => navigate(`/site/${site.id}/atribuir`)}>
            Ver atribuciones
          </button>
        )}
        </div>
      </div>

      <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-stone-100">
        {partes.map((p) => p.v > 0 && <div key={p.k} className={p.c} style={{ width: `${(p.v / total) * 100}%` }} title={`${p.k}: ${money(p.v)}`} />)}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-stone-600">
        {partes.map((p) => (
          <span key={p.k} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${p.c}`} />
            {p.k} <span className="font-medium text-ink">{money(p.v, true)}</span>
          </span>
        ))}
      </div>

      {data.porReferido.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 text-sm text-stone-500">Quién te refiere ventas</div>
          <div className="grid gap-x-5 lg:grid-cols-2">
            {data.porReferido.map((r) => (
              <Fila
                key={r.referido}
                label={r.referido}
                value={money(r.ingresos, true)}
                sub={`${r.ventas} ${r.ventas === 1 ? 'venta' : 'ventas'}${r.auto ? ` · ${r.auto} por ?ref= o UTM` : ''}`}
                pct={r.ingresos / Math.max(1, ...data.porReferido.map((x) => x.ingresos))}
                color="bg-emerald-100"
              />
            ))}
          </div>
        </div>
      )}

      {(data.porCanal.length > 0 || data.porPieza.length > 0) && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div>
            <div className="mb-2 text-sm text-stone-500">Por canal (a mano)</div>
            {data.porCanal.map((c) => (
              <Fila key={c.canal} label={c.canal} value={money(c.ingresos, true)} sub={`${c.ventas} ${c.ventas === 1 ? 'venta' : 'ventas'}`} pct={c.ingresos / maxCanal} color="bg-violet-100" />
            ))}
          </div>
          <div>
            <div className="mb-2 text-sm text-stone-500">Por pieza de contenido (partes iguales)</div>
            {data.porPieza.slice(0, 12).map((p) => (
              <Fila
                key={p.ref}
                label={p.titulo}
                link={p.link}
                value={money(p.ingresos, true)}
                sub={`${p.canal ?? ''} · ${p.ventas} ${p.ventas === 1 ? 'venta' : 'ventas'}`}
                pct={p.ingresos / maxPieza}
                color="bg-orange-100"
              />
            ))}
            {!data.porPieza.length && <div className="text-sm text-stone-400">Aún no eliges piezas en ninguna venta.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function Fila({ label, value, sub, pct, color, link }: { label: string; value: string; sub: string; pct: number; color: string; link?: string | null }) {
  return (
    <div className="relative mb-1 flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm">
      <div className={`absolute inset-y-0 left-0 rounded-lg ${color}`} style={{ width: `${Math.max(2, pct * 100)}%` }} />
      <span className="relative min-w-0 flex-1">
        <span className="block truncate">
          {link ? (
            <a className="hover:underline" href={link} target="_blank" rel="noreferrer">
              {label}
            </a>
          ) : (
            label
          )}
        </span>
        <span className="text-xs text-stone-500">{sub}</span>
      </span>
      <span className="relative font-medium tabular-nums">{value}</span>
    </div>
  );
}
