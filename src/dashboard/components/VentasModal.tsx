import { useState } from 'react';
import { qs, type Venta } from '../lib/api';
import { useDash } from '../lib/context';
import { bucketLabel, currencyDecimals, fmtMoney } from '../lib/format';
import { useApi } from '../lib/useApi';
import { Editor, LtvLinea } from '../pages/Atribuir';
import { Modal } from './Modal';

/**
 * The sales behind a revenue bar (or the whole period): who paid, their lifetime value, and where
 * the sale came from. Sales with no visit can be attributed right here.
 */
export function VentasModal({ bucket, granularity, onClose, onChanged }: { bucket: string | null | undefined; granularity: string; onClose: () => void; onChanged: () => void }) {
  const { site, q, openVisitor } = useDash();
  const [reload, setReload] = useState(0);
  const [abierta, setAbierta] = useState<string | null>(null);
  const open = bucket !== undefined;
  const url = open ? `/api/sites/${site.id}/ventas?${qs({ ...q, filters: {} }, bucket ? { bucket } : {})}` : null;
  const { data, loading } = useApi<{ canales: string[]; referidos: string[]; total: number; ventas: Venta[] }>(url, reload);
  const money = (v: number, cur = site.currency) => fmtMoney(v, cur, currencyDecimals(cur));

  return (
    <Modal open={open} onClose={onClose} width="max-w-3xl" title={bucket ? `Ventas · ${bucketLabel(bucket, granularity, true)}` : 'Ventas del periodo'}>
      {data && (
        <div className="mb-4 text-sm text-stone-500">
          {data.ventas.length} {data.ventas.length === 1 ? 'venta' : 'ventas'} · <span className="font-medium text-ink">{money(data.total)}</span>
        </div>
      )}
      <div className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
        {data?.ventas.map((v) => (
          <div key={v.id} className="overflow-hidden rounded-xl border border-stone-200">
            <div className="flex items-start gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{v.cliente?.nombre || v.name || v.email || 'Sin nombre'}</div>
                {v.cliente && <LtvLinea cliente={v.cliente} currency={v.currency} />}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  <Fuente v={v} />
                  {v.visitor_id && (
                    <button className="text-stone-500 underline-offset-2 hover:underline" onClick={() => openVisitor(v.visitor_id!)}>
                      Ver recorrido
                    </button>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="font-semibold tabular-nums">{money(v.amount, v.currency)}</div>
                <button className="text-xs text-stone-500 hover:text-ink" onClick={() => setAbierta(abierta === v.id ? null : v.id)}>
                  {abierta === v.id ? 'Cerrar' : v.status ? 'Editar fuente' : v.visitor_id ? 'Cambiar fuente' : 'Poner fuente →'}
                </button>
              </div>
            </div>
            {abierta === v.id && (
              <Editor
                c={v}
                canales={data.canales}
                referidos={data.referidos}
                siteId={site.id}
                onDone={() => {
                  setAbierta(null);
                  setReload((r) => r + 1);
                  onChanged();
                }}
              />
            )}
          </div>
        ))}
        {data && !data.ventas.length && <div className="py-6 text-center text-stone-400">No hay ventas aquí.</div>}
        {!data && <div className="h-20 animate-pulse rounded-xl bg-stone-50" />}
      </div>
    </Modal>
  );
}

function Fuente({ v }: { v: Venta }) {
  // What you set by hand wins over the visit; the visit stays visible, crossed out.
  if (v.visitor_id && !v.status) {
    return (
      <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-700" title={v.matched_by ? `Ligada por ${v.matched_by}` : undefined}>
        Visita · {v.visit_source ?? v.visit_channel ?? 'Directo'}
        {v.visit_campaign ? ` · ${v.visit_campaign}` : ''}
        {v.referido_auto ? ` · referido por ${v.referido_auto}` : ''}
      </span>
    );
  }
  const visita = v.visitor_id && (
    <span className="rounded-md bg-stone-50 px-1.5 py-0.5 text-stone-400 line-through" title="La visita ligada; la corregiste a mano">
      Visita · {v.visit_source ?? v.visit_channel ?? 'Directo'}
    </span>
  );
  if (!v.status) return <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-700">Sin fuente</span>;
  if (v.status === 'unknown')
    return (
      <>
        {visita}
        <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-stone-600">No sé</span>
      </>
    );
  return (
    <>
      {visita}
      {v.via === 'cliente' && <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-700">Por cliente</span>}
      {v.channel && (
        <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-violet-700">
          {v.channel}
          {v.referido ? ` · ${v.referido}` : ''}
        </span>
      )}
      {v.pieces?.map((p) => (
        <span key={p.ref} className="max-w-[240px] truncate rounded-md bg-orange-50 px-1.5 py-0.5 text-orange-700" title={p.titulo}>
          {p.titulo}
        </span>
      ))}
    </>
  );
}
