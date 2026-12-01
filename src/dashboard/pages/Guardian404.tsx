import { useState } from 'react';
import { api, type Site } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

type Situacion = 'contando' | 'ruido' | 'avisar' | 'avisada' | 'ignorar' | 'atendida' | 'patron';
interface Fila {
  ruta: string;
  visitas: number;
  personas: number;
  externas: number;
  referers: string[];
  ultima: number;
  situacion: Situacion;
  issue: string | null;
}
interface Umbral {
  personas: number;
  externas: number;
  dias: number;
}
interface Datos {
  dias: number;
  umbral: Umbral;
  filas: Fila[];
  patrones: { clave: string; estado: string; issue: string | null }[];
}

const ETIQUETA: Record<Situacion, [string, string]> = {
  contando: ['Contando', 'bg-stone-100 text-stone-600'],
  ruido: ['Ruido de bots', 'bg-stone-100 text-stone-400'],
  avisar: ['Por avisar', 'bg-amber-50 text-amber-700'],
  avisada: ['Te pregunté', 'bg-sky-50 text-sky-700'],
  ignorar: ['Dejada pasar', 'bg-stone-100 text-stone-500'],
  atendida: ['Se crea o redirige', 'bg-emerald-50 text-emerald-700'],
  patron: ['Dejada pasar (patrón)', 'bg-stone-100 text-stone-500'],
};
const PATRON: Record<string, string> = { propuesta: 'Te pregunté', aceptada: 'Se deja pasar', rechazada: 'No se deja pasar' };
const enPalabras = (clave: string) => (clave.startsWith('ext:') ? `Todo lo que termina en ${clave.slice(4)}` : `Todo lo que empieza con ${clave.slice(4)}`);
const fecha = (ts: number) => new Date(ts).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });

/**
 * Guardián de 404 (GRO-1099): cada página que no existe y cuántas personas la buscaron. Solo lo que
 * cruza el umbral llega como pregunta a Slack y Linear; lo demás se queda aquí, contando.
 */
export function Guardian404({ siteId }: { siteId: string }) {
  const esAdmin = useEsAdmin();
  const [dias, setDias] = useState(30);
  const [recarga, setRecarga] = useState(0);
  const { data: sites } = useApi<Site[]>('/api/sites');
  const site = sites?.find((s) => s.id === siteId);
  const { data, error, loading } = useApi<Datos>(`/api/sites/${siteId}/guardian404?dias=${dias}`, recarga);
  const [verRuido, setVerRuido] = useState(false);

  async function cambiarUmbral() {
    if (!data) return;
    const p = window.prompt('¿Cuántas personas distintas tienen que buscar una página para preguntarte?', String(data.umbral.personas));
    if (p === null) return;
    const e = window.prompt('¿Y cuántas si llegan desde otro sitio (un enlace roto afuera)?', String(data.umbral.externas));
    if (e === null) return;
    const d = window.prompt('¿En cuántos días?', String(data.umbral.dias));
    if (d === null) return;
    try {
      await api(`/api/sites/${siteId}/guardian404/umbral`, { method: 'PUT', json: { personas: Number(p), externas: Number(e), dias: Number(d) } });
      setRecarga((x) => x + 1);
    } catch (err) {
      window.alert((err as Error).message);
    }
  }

  const filas = (data?.filas ?? []).filter((f) => verRuido || f.situacion !== 'ruido');
  const ruido = (data?.filas ?? []).filter((f) => f.situacion === 'ruido').length;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:py-12">
      <div>
        <h1 className="text-2xl font-semibold">Páginas que no existen</h1>
        <p className="mt-1 text-sm text-stone-600">
          Cada vez que alguien llega a una página que no existe en {site?.domain ?? 'el sitio'}, se cuenta aquí. Solo te pregunto (en Slack y Linear) cuando una
          ruta junta muchas visitas, y lo que dejas pasar no vuelve a preguntarse.
        </p>
      </div>

      {data && (
        <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 p-4 text-sm">
          <div>
            <span className="text-stone-500">Te pregunto con </span>
            <b>{data.umbral.personas} personas</b>
            <span className="text-stone-500"> en {data.umbral.dias} días, o </span>
            <b>{data.umbral.externas}</b>
            <span className="text-stone-500"> si llegan desde otro sitio.</span>
          </div>
          {esAdmin && (
            <button className="text-sm font-medium text-[#c4583c] hover:underline" onClick={cambiarUmbral}>
              Cambiar
            </button>
          )}
          <label className="ml-auto flex items-center gap-2 text-stone-500">
            Mostrar
            <select className="rounded-lg bg-white px-2 py-1 ring-1 ring-stone-200" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
              {[7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d} días
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {error && <div className="card p-4 text-sm text-red-700">{error}</div>}
      {loading && !data && <div className="text-sm text-stone-500">Cargando…</div>}

      {data && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-stone-500">
              <tr className="border-b border-stone-100">
                <th className="px-4 py-3 font-medium">Página</th>
                <th className="px-3 py-3 text-right font-medium">Personas</th>
                <th className="px-3 py-3 text-right font-medium">Visitas</th>
                <th className="px-3 py-3 font-medium">Desde otro sitio</th>
                <th className="px-3 py-3 font-medium">Última</th>
                <th className="px-4 py-3 font-medium">Qué pasa</th>
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                    Nadie ha llegado a una página que no existe en estos {data.dias} días.
                  </td>
                </tr>
              )}
              {filas.map((f) => {
                const [texto, color] = ETIQUETA[f.situacion];
                return (
                  <tr key={f.ruta} className="border-b border-stone-50 last:border-0">
                    <td className="max-w-[22rem] px-4 py-2.5" title={f.ruta}>
                      <div className="truncate font-mono text-[13px]">{f.ruta}</div>
                      {/* En el celular la tabla no cabe: qué pasa va debajo de la ruta. */}
                      <div className="mt-1 sm:hidden">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>{texto}</span>
                        {f.issue && <span className="ml-2 text-xs text-stone-500">{f.issue}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{f.personas}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-stone-500">{f.visitas}</td>
                    <td className="max-w-[14rem] truncate px-3 py-2.5 text-stone-500" title={f.referers.join('\n')}>
                      {f.externas ? `${f.externas} · ${f.referers[0] ?? ''}` : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-stone-500">{fecha(f.ultima)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>{texto}</span>
                      {f.issue && <span className="ml-2 text-xs text-stone-500">{f.issue}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {ruido > 0 && (
            <button className="w-full border-t border-stone-100 px-4 py-2.5 text-left text-xs text-stone-500 hover:text-ink" onClick={() => setVerRuido((x) => !x)}>
              {verRuido ? 'Esconder' : 'Ver'} {ruido} {ruido === 1 ? 'ruta' : 'rutas'} de bots (nunca te pregunto por estas)
            </button>
          )}
        </div>
      )}

      {data && data.patrones.length > 0 && (
        <div className="card p-4">
          <h2 className="text-sm font-semibold">Lo que el guardián aprendió</h2>
          <ul className="mt-2 space-y-1.5 text-sm">
            {data.patrones.map((p) => (
              <li key={p.clave} className="flex flex-wrap items-center gap-2">
                <span>{enPalabras(p.clave)}</span>
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600">{PATRON[p.estado] ?? p.estado}</span>
                {p.issue && <span className="text-xs text-stone-500">{p.issue}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
