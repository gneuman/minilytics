import { useEffect, useState } from 'react';
import { navigate } from '../App';
import { Favicon } from '../components/Icons';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';

interface AgenteSitio {
  id: string;
  nombre: string;
  que: string;
  activo: boolean;
  tope: number;
  precio: number;
}
interface Ficha {
  icp: string | null;
  oferta: string | null;
  temas: string | null;
  competidores: string[];
}
interface Sitio {
  id: string;
  name: string;
  domain: string;
  client_id: string | null;
  ficha: Ficha;
  agentes: AgenteSitio[];
}
interface Trabajo {
  id: string;
  site_id: string;
  sitio: string;
  dominio: string;
  agente: string;
  agenteNombre: string;
  mes: string;
  estado: string;
  costo_estimado: number | null;
  costo_real: number | null;
  costo_agente: number | null;
  precio_usd: number | null;
  reporte_id: string | null;
  nota: string | null;
}
interface Costo {
  mes: string;
  site_id: string;
  sitio: string;
  agenteNombre: string;
  corridas: number;
  dataforseo: number;
  claude: number;
  sin_costo_agente: number;
  total: number;
  otros?: number;
  cobrado: number;
  margen: number;
}
interface Datos {
  sitios: Sitio[];
  trabajos: Trabajo[];
  costos: Costo[];
  llave: boolean;
  mes: string;
}

const usd = (n: number | null | undefined) => (n == null ? '—' : '$' + n.toFixed(2));
const ESTADO: Record<string, [string, string]> = {
  propuesto: ['Por aprobar', 'bg-amber-50 text-amber-700'],
  aprobado: ['Aprobado', 'bg-emerald-50 text-emerald-700'],
  corriendo: ['Corriendo', 'bg-sky-50 text-sky-700'],
  listo: ['Listo', 'bg-stone-100 text-stone-700'],
  descartado: ['Descartado', 'bg-stone-100 text-stone-400'],
  error: ['Error', 'bg-red-50 text-red-700'],
};

/**
 * Agentes: the monthly agents (SEO plan, backlinks…) of every site. Nothing runs by itself: each
 * month a job is proposed per site and active agent, and only what Gabriel approves here runs.
 */
export function Agentes() {
  const [reload, setReload] = useState(0);
  const { data } = useApi<Datos>('/api/agentes', reload);
  const [llave, setLlave] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const refrescar = () => setReload((r) => r + 1);

  async function hacer(fn: () => Promise<unknown>, ok?: string) {
    setMsg('');
    try {
      await fn();
      if (ok) setMsg(ok);
      refrescar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const porAprobar = data?.trabajos.filter((t) => t.estado === 'propuesto') ?? [];
  const otros = data?.trabajos.filter((t) => t.estado !== 'propuesto') ?? [];
  const totalPorAprobar = porAprobar.reduce((s, t) => s + (t.costo_estimado ?? 0), 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:py-12">
      <div>
        <h1 className="text-2xl font-semibold">Agentes</h1>
        <p className="mt-1 text-sm text-stone-500">
          Los trabajos de cada mes por sitio: plan SEO, backlinks y los que se sumen. Nada corre solo: cada mes se propone un trabajo por sitio y agente
          prendido, y solo corre lo que apruebes aquí.
        </p>
      </div>
      {msg && <div className="card p-3 text-sm">{msg}</div>}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Por aprobar</h2>
            {porAprobar.length > 0 && <p className="text-sm text-stone-500">Hasta {usd(totalPorAprobar)} USD en DataForSEO si apruebas todo.</p>}
          </div>
          <button className="btn text-xs" onClick={() => hacer(() => api('/api/agentes/proponer', { method: 'POST' }), 'Listo: propuestos los del mes.')}>
            Proponer los de este mes
          </button>
        </div>
        <div className="card divide-y divide-stone-100">
          {porAprobar.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <Favicon domain={t.dominio} size={16} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {t.agenteNombre} · {t.sitio}
                </div>
                <div className="text-xs text-stone-500">
                  {t.mes} · hasta {usd(t.costo_estimado)} USD en DataForSEO ·{' '}
                  {t.precio_usd ? `se cobra ${usd(t.precio_usd)} USD de sus créditos al terminar` : 'sin cobro (sitio propio o incluido)'}
                </div>
              </div>
              <button className="btn-dark text-xs" onClick={() => hacer(() => api(`/api/agentes/trabajos/${t.id}/decidir`, { method: 'POST', json: { aprobar: true } }))}>
                Aprobar
              </button>
              <button className="btn text-xs" onClick={() => hacer(() => api(`/api/agentes/trabajos/${t.id}/decidir`, { method: 'POST', json: { aprobar: false } }))}>
                Descartar
              </button>
              <button
                className="text-xs text-stone-500 underline"
                title="Si ya lo hiciste por fuera: lo marca como listo y lo liga al último plan del sitio"
                onClick={() => {
                  const c = window.prompt('¿Cuánto costó en DataForSEO (USD)? Déjalo vacío si no sabes.', '');
                  if (c === null) return;
                  const costo = c.trim() ? Number(c.replace(',', '.')) : undefined;
                  hacer(() => api(`/api/agentes/trabajos/${t.id}/hecho`, { method: 'POST', json: { costo_real: costo } }), 'Marcado como listo.');
                }}
              >
                Ya está hecho
              </button>
            </div>
          ))}
          {data && !porAprobar.length && <div className="p-5 text-sm text-stone-500">No hay nada por aprobar.</div>}
          {!data && <div className="h-16 animate-pulse bg-stone-50" />}
        </div>
      </section>

      {otros.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Trabajos</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-100 text-left text-xs uppercase tracking-wide text-stone-500">
                  <th className="px-4 py-2.5 font-medium">Mes</th>
                  <th className="px-4 py-2.5 font-medium">Sitio</th>
                  <th className="px-4 py-2.5 font-medium">Agente</th>
                  <th className="px-4 py-2.5 font-medium">Estado</th>
                  <th className="px-4 py-2.5 text-right font-medium">DataForSEO</th>
                  <th className="px-4 py-2.5 text-right font-medium">Agente</th>
                </tr>
              </thead>
              <tbody>
                {otros.map((t) => (
                  <tr key={t.id} className="border-b border-stone-50 last:border-0">
                    <td className="px-4 py-2.5 tabular-nums text-stone-500">{t.mes}</td>
                    <td className="px-4 py-2.5">{t.sitio}</td>
                    <td className="px-4 py-2.5">
                      {t.reporte_id ? (
                        <button className="underline" onClick={() => navigate(`/site/${t.site_id}/seo/reportes/${t.reporte_id}`)}>
                          {t.agenteNombre}
                        </button>
                      ) : (
                        t.agenteNombre
                      )}
                      {t.nota && <div className="text-xs text-stone-500">{t.nota}</div>}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO[t.estado]?.[1] ?? ''}`}>{ESTADO[t.estado]?.[0] ?? t.estado}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{usd(t.costo_real ?? t.costo_estimado)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{usd(t.costo_agente)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Lo que cuesta cada sitio</h2>
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-100 text-left text-xs uppercase tracking-wide text-stone-500">
                <th className="px-4 py-2.5 font-medium">Mes</th>
                <th className="px-4 py-2.5 font-medium">Sitio</th>
                <th className="px-4 py-2.5 font-medium">Agente</th>
                <th className="px-4 py-2.5 text-right font-medium">DataForSEO</th>
                <th className="px-4 py-2.5 text-right font-medium">Agente (Claude)</th>
                <th className="px-4 py-2.5 text-right font-medium">Costo total</th>
                <th className="px-4 py-2.5 text-right font-medium">Cobrado</th>
                <th className="px-4 py-2.5 text-right font-medium">Margen</th>
              </tr>
            </thead>
            <tbody>
              {data?.costos.map((x, i) => (
                <tr key={i} className="border-b border-stone-50 last:border-0">
                  <td className="px-4 py-2.5 tabular-nums text-stone-500">{x.mes}</td>
                  <td className="px-4 py-2.5">{x.sitio}</td>
                  <td className="px-4 py-2.5">{x.agenteNombre}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{usd(x.dataforseo)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{x.sin_costo_agente ? 'sin medir' : usd(x.claude)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{usd(x.total)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{usd(x.cobrado)}</td>
                  <td className={`px-4 py-2.5 text-right font-medium tabular-nums ${x.margen < 0 ? 'text-red-600' : ''}`}>{x.cobrado ? usd(x.margen) : '—'}</td>
                </tr>
              ))}
              {data && !data.costos.length && (
                <tr>
                  <td className="px-4 py-4 text-sm text-stone-500" colSpan={8}>
                    Todavía no termina ningún trabajo.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sitios</h2>
        {data?.sitios.map((s) => <SitioAgentes key={s.id} s={s} onChange={refrescar} setMsg={setMsg} />)}
      </section>

      <section className="card space-y-2 p-5 text-sm">
        <div className="font-medium">Llave de agentes</div>
        <p className="text-stone-500">
          Una sola llave para que el agente trabaje en cualquier sitio (con el sitio en el encabezado <code>x-sitio</code>). Se guarda en n8n como
          credencial; aquí no se vuelve a mostrar. {data?.llave ? 'Ya hay una: generar otra reemplaza la anterior.' : 'Todavía no hay.'}
        </p>
        {llave && <pre className="whitespace-pre-wrap break-all rounded-lg bg-stone-50 p-3 font-mono text-xs">{llave}</pre>}
        <button
          className="btn text-xs"
          onClick={() =>
            (!data?.llave || window.confirm('¿Reemplazar la llave de agentes? La anterior deja de servir.')) &&
            hacer(async () => setLlave((await api<{ llave: string }>('/api/agentes/llave', { method: 'POST' })).llave), 'Copia la llave ahora: no se vuelve a mostrar.')
          }
        >
          {data?.llave ? 'Generar otra llave' : 'Generar la llave'}
        </button>
      </section>
    </div>
  );
}

function SitioAgentes({ s, onChange, setMsg }: { s: Sitio; onChange: () => void; setMsg: (m: string) => void }) {
  const [f, setF] = useState({ icp: '', oferta: '', temas: '', competidores: '' });
  const [ag, setAg] = useState(s.agentes);
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    setF({ icp: s.ficha.icp ?? '', oferta: s.ficha.oferta ?? '', temas: s.ficha.temas ?? '', competidores: s.ficha.competidores.join('\n') });
    setAg(s.agentes);
  }, [s]);
  const prendidos = s.agentes.filter((a) => a.activo).map((a) => a.nombre);

  async function guardar() {
    setMsg('');
    try {
      await api(`/api/agentes/sitios/${s.id}`, { method: 'PUT', json: { ficha: f, agentes: ag.map((a) => ({ id: a.id, activo: a.activo, tope: a.tope, precio: a.precio })) } });
      setMsg(`Guardado: ${s.name}.`);
      onChange();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="card p-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Favicon domain={s.domain} size={18} />
        <span className="font-semibold">{s.name}</span>
        {s.client_id && <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600">Cliente</span>}
        <span className="flex-1 truncate text-stone-500">{prendidos.length ? prendidos.join(' · ') : 'Sin agentes'}</span>
        <button className="text-xs text-stone-500 underline" onClick={() => setAbierto(!abierto)}>
          {abierto ? 'Cerrar' : 'Configurar'}
        </button>
      </div>
      {abierto && (
        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            {ag.map((a, i) => (
              <div key={a.id} className="flex flex-wrap items-center gap-3">
                <label className="flex min-w-0 flex-1 items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={a.activo} onChange={(e) => setAg(ag.map((x, j) => (j === i ? { ...x, activo: e.target.checked } : x)))} />
                  <span>
                    <span className="font-medium">{a.nombre}</span>
                    <span className="block text-xs text-stone-500">{a.que}</span>
                  </span>
                </label>
                <label className="flex items-center gap-1 text-xs text-stone-500" title="Lo que se le cobra al cliente al mes. En tus sitios o si lo tiene incluido no se cobra.">
                  Precio USD/mes
                  <input
                    className="input w-20"
                    inputMode="decimal"
                    value={a.precio}
                    onChange={(e) => setAg(ag.map((x, j) => (j === i ? { ...x, precio: Number(e.target.value) || 0 } : x)))}
                  />
                </label>
                <label className="flex items-center gap-1 text-xs text-stone-500" title="Lo más que puede gastar en DataForSEO por corrida">
                  Tope USD
                  <input
                    className="input w-20"
                    inputMode="decimal"
                    value={a.tope}
                    onChange={(e) => setAg(ag.map((x, j) => (j === i ? { ...x, tope: Number(e.target.value) || 0 } : x)))}
                  />
                </label>
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">A quién le habla (cliente ideal)</label>
              <textarea className="input h-24" value={f.icp} onChange={(e) => setF({ ...f, icp: e.target.value })} />
            </div>
            <div>
              <label className="label">Qué se le vende al final</label>
              <textarea className="input h-24" value={f.oferta} onChange={(e) => setF({ ...f, oferta: e.target.value })} />
            </div>
            <div>
              <label className="label">Temas por trabajar o explorar</label>
              <textarea className="input h-24" value={f.temas} onChange={(e) => setF({ ...f, temas: e.target.value })} />
            </div>
            <div>
              <label className="label">Competidores (un dominio por línea, máximo 5)</label>
              <textarea className="input h-24 font-mono text-xs" value={f.competidores} onChange={(e) => setF({ ...f, competidores: e.target.value })} />
            </div>
          </div>
          <button className="btn-dark" onClick={guardar}>
            Guardar
          </button>
        </div>
      )}
    </div>
  );
}
