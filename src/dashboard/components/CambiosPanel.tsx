import { useMemo, useState } from 'react';
import { qs } from '../lib/api';
import { useDash } from '../lib/context';
import { bucketLabel, fmtNumber } from '../lib/format';
import { useT } from '../lib/i18n';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

export interface CambioItem {
  id: number;
  ts: number;
  dia: string;
  titulo: string;
  area: string | null;
  origen: string | null;
  link: string | null;
  detalle: string | null;
  impacto: { antes: number; despues: number | null; diasDespues: number };
}

interface CambiosResponse {
  total: number;
  truncated: boolean;
  cambios: CambioItem[];
}

const PAGE = 50;

/** Label used to group and filter: the area if it has one, else where it came from. */
export const etiqueta = (c: CambioItem) => c.area ?? c.origen ?? '—';

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function cambiosCsv(rows: CambioItem[]): string {
  const head = ['fecha', 'titulo', 'area', 'origen', 'link', 'detalle', 'visitantes_dia_antes', 'visitantes_dia_despues', 'dias_despues'];
  const body = rows.map((c) =>
    [c.dia, c.titulo, c.area, c.origen, c.link, c.detalle, c.impacto.antes, c.impacto.despues, c.impacto.diasDespues].map(csvCell).join(','),
  );
  return [head.join(','), ...body].join('\n');
}

export function CambiosPanel() {
  const { site, q, reloadKey } = useDash();
  const t = useT();
  const esAdmin = useEsAdmin();
  const { data, error } = useApi<CambiosResponse>(`/api/sites/${site.id}/cambios?${qs({ ...q, filters: {} })}`, reloadKey);
  const [search, setSearch] = useState('');
  const [origen, setOrigen] = useState('');
  const [shown, setShown] = useState(PAGE);

  const origenes = useMemo(() => [...new Set((data?.cambios ?? []).map(etiqueta))].sort(), [data]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data?.cambios ?? []).filter(
      (c) =>
        (!origen || etiqueta(c) === origen) &&
        (!s || [c.titulo, c.detalle, c.area, c.origen].some((v) => v?.toLowerCase().includes(s))),
    );
  }, [data, search, origen]);

  const download = () => {
    const blob = new Blob([cambiosCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cambios-${site.domain}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="card p-3" id="cambios">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3">
        <div>
          <h2 className="text-base font-semibold">
            {t('cambios.title')}
            {data && <span className="ml-2 text-sm font-normal text-stone-400">{t('cambios.count', { n: fmtNumber(rows.length) })}</span>}
          </h2>
          <p className="text-xs text-stone-500">{t('cambios.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-auto max-w-[220px] py-1.5" placeholder={t('cambios.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input w-auto max-w-[200px] py-1.5" value={origen} onChange={(e) => setOrigen(e.target.value)}>
            <option value="">{t('cambios.allOrigins')}</option>
            {origenes.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <button className="btn py-1.5" onClick={download} disabled={!rows.length}>
            {t('cambios.csv')}
          </button>
        </div>
      </div>
      {error && <div className="p-6 text-center text-sm text-red-600">{error}</div>}
      {!data && !error && <div className="h-40 animate-pulse" />}
      {data && !rows.length && (
        <div className="p-8 text-center text-sm text-stone-500">
          {t('cambios.empty')}
          {esAdmin && <div className="mt-1 text-xs text-stone-400">{t('cambios.emptyHow')}</div>}
        </div>
      )}
      {data && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-stone-500">
                <th className="whitespace-nowrap px-3 pb-2 font-medium">{t('cambios.col.date')}</th>
                <th className="pb-2 font-medium">{t('cambios.col.change')}</th>
                <th className="px-3 pb-2 font-medium">{t('cambios.col.origin')}</th>
                <th className="whitespace-nowrap pb-2 text-right font-medium">{t('cambios.col.before')}</th>
                <th className="whitespace-nowrap px-3 pb-2 text-right font-medium">{t('cambios.col.after')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((c) => (
                <tr key={c.id} className="border-t border-stone-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-stone-500">{bucketLabel(c.dia, 'day')}</td>
                  <td className="py-2">
                    {c.link ? (
                      <a className="font-medium underline-offset-2 hover:underline" href={c.link} target="_blank" rel="noopener noreferrer">
                        {c.titulo}
                      </a>
                    ) : (
                      <span className="font-medium">{c.titulo}</span>
                    )}
                    {c.detalle && <div className="text-xs text-stone-500">{c.detalle}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <button className="rounded-md bg-stone-100 px-1.5 text-xs text-stone-600 hover:bg-stone-200" onClick={() => setOrigen(etiqueta(c))}>
                      {etiqueta(c)}
                    </button>
                  </td>
                  <td className="py-2 text-right tabular-nums">{fmtNumber(c.impacto.antes)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <Despues i={c.impacto} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown && (
            <div className="pt-3 text-center">
              <button className="btn py-1.5" onClick={() => setShown((s) => s + PAGE)}>
                {t('cambios.more', { n: fmtNumber(Math.min(PAGE, rows.length - shown)) })}
              </button>
            </div>
          )}
          {data.truncated && <p className="pt-3 text-center text-xs text-stone-400">{t('cambios.truncated')}</p>}
        </div>
      )}
    </div>
  );
}

function Despues({ i }: { i: CambioItem['impacto'] }) {
  const t = useT();
  if (i.despues === null) return <span className="text-stone-400">{t('cambios.noDays')}</span>;
  const pct = i.antes ? (i.despues - i.antes) / i.antes : null;
  return (
    <span>
      {fmtNumber(i.despues)}
      {pct !== null && (
        <span className={`ml-1.5 text-xs ${pct >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
          {pct >= 0 ? '+' : ''}
          {Math.round(pct * 100)}%
        </span>
      )}
      {i.diasDespues < 7 && <div className="text-xs text-stone-400">{t('cambios.partial', { n: i.diasDespues })}</div>}
    </span>
  );
}
