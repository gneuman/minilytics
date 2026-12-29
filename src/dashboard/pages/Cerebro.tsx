import { type Site } from '../lib/api';
import { useApi } from '../lib/useApi';
import { Markdown } from '../components/Markdown';

interface Meta { meta: string; numero: string; cuenta: string | null; inicio: number | null; objetivo: number; fecha: string; quien: string }
interface Prueba { id: string; fecha: string; que: string; por_que: string | null; numero: string; espera: string; dias: number }
interface Idea { id: string; fecha: string; idea: string; trabajo: string | null; estado: string }
interface Renglon { id: string; que: string; respuesta: string; detalle: string }
interface Datos {
  sitio: string;
  hoy: string;
  siguiente: { paso: string; quien: 'agente' | 'persona'; que: string };
  metas: Meta[];
  pruebas_en_curso: Prueba[];
  ideas_abiertas: Idea[];
  aprendido: string | null;
  ultima_semana: { fecha: string; texto: string } | null;
  numeros: { numero: string; desde: string | null; hasta: string | null; dias: number }[];
  veredictos: { metas: string[]; pruebas: Renglon[]; cortadas: string[] };
  cuantas: { pruebas: number; ideas: number; semanas: number };
}

const PASOS: [string, string][] = [
  ['verdad', 'Lo que es verdad'],
  ['meta', 'La meta'],
  ['numeros', 'Los números'],
  ['prueba', 'Una prueba'],
  ['semana', 'La página del lunes'],
  ['trabajar', 'A trabajar'],
];
const COLOR: Record<string, string> = {
  'DIO MÁS DE LO NORMAL': 'bg-emerald-50 text-emerald-700',
  'DIO MENOS DE LO NORMAL': 'bg-red-50 text-red-700',
  'TODAVÍA NO': 'bg-stone-100 text-stone-600',
};
/** Lo que toca, para una persona (el texto de `siguiente.que` es para el agente y nombra herramientas). */
const PARA_PERSONA: Record<string, string> = {
  verdad: 'Escribir qué vende el negocio, a quién, con qué palabras lo dicen sus clientes y qué pruebas tiene.',
  meta: 'Que el dueño ponga una meta: un número y una fecha.',
  numeros: 'Conectar el número que mide la meta, día por día.',
  prueba: 'Escoger una sola prueba y anotarla antes de que salga.',
  semana: 'Escribir la página de esta semana: números, lo que dice el juez y la prueba de la semana.',
  trabajar: 'Trabajar en la prueba en curso. Las ideas nuevas esperan en la lista.',
};
/** El lunes de la semana de un día (AAAA-MM-DD). */
const lunesDe = (d: string) => {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
};
/** contactos_nuevos → contactos nuevos; meta:click_x → clics de «click x» en el sitio. */
const nombre = (n: string) => (n === 'visitantes' ? 'personas que visitan el sitio' : n.startsWith('meta:') ? `«${n.slice(5).replace(/_/g, ' ')}» en el sitio` : n.replace(/_/g, ' '));
/** «# Lo aprendido» repetiría el título de la tarjeta. */
const sinTitulo = (md: string) => md.replace(/^\s*# [^\n]*\n+/, '');
/** «- **Meta**: 3 al …» del juez, sin el markdown. */
const limpio = (s: string) => s.replace(/^- /, '').replace(/\*\*/g, '');
const fechaCorta = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * El cerebro de marketing del sitio (GRO-1447): qué toca hoy, la meta, la prueba en curso con lo que dice el juez,
 * las ideas, lo aprendido y la página del lunes. Lo mismo que contesta el MCP (cerebro_next) a cualquier agente.
 */
export function Cerebro({ siteId }: { siteId: string }) {
  const { data: sites } = useApi<Site[]>('/api/sites');
  const site = sites?.find((s) => s.id === siteId);
  const { data, error, loading } = useApi<Datos>(`/api/sites/${siteId}/cerebro`);
  // Cada paso se ve hecho o no por sí solo: un sitio puede tener meta y prueba antes de escribir lo que es verdad.
  const hecho: Record<string, boolean> = data
    ? {
        verdad: data.siguiente.paso !== 'verdad',
        meta: data.metas.length > 0,
        numeros: data.metas.length > 0 && data.metas.every((m) => data.numeros.some((n) => n.numero === m.numero && n.dias > 0)),
        prueba: data.pruebas_en_curso.length > 0,
        semana: data.ultima_semana?.fecha === lunesDe(data.hoy),
        trabajar: false,
      }
    : {};
  const veredicto = (id: string) => data?.veredictos.pruebas.find((r) => r.id === id);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:py-12">
      <div>
        <h1 className="text-2xl font-semibold">Cerebro de marketing</h1>
        <p className="mt-1 text-sm text-stone-600">
          En qué trabajar en {site?.domain ?? 'el sitio'}: una meta con número y fecha, una sola prueba a la vez y un juez que dice si funcionó. Cualquier persona o agente
          con la llave del sitio lee lo mismo por el conector.
        </p>
      </div>

      {error && <div className="card p-4 text-sm text-red-700">{error}</div>}
      {loading && !data && <div className="text-sm text-stone-500">Cargando…</div>}

      {data && (
        <>
          <div className="card p-5">
            <ol className="flex flex-wrap gap-2 text-xs">
              {PASOS.map(([p, nombre], i) => (
                <li
                  key={p}
                  className={`rounded-full px-3 py-1 font-medium ${p === data.siguiente.paso ? 'bg-[#c4583c] text-white' : hecho[p] ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}
                >
                  {hecho[p] && p !== data.siguiente.paso ? '✓ ' : `${i + 1}. `}
                  {nombre}
                </li>
              ))}
            </ol>
            <div className="mt-4 text-xs font-medium uppercase tracking-wide text-stone-500">
              Lo que toca hoy · {data.siguiente.quien === 'persona' ? 'lo decide el dueño' : 'lo hace el agente'}
            </div>
            <p className="mt-1 text-[15px]">{PARA_PERSONA[data.siguiente.paso] ?? data.siguiente.que}</p>
          </div>

          {data.veredictos.cortadas.length > 0 && (
            <div className="card border-l-4 border-amber-400 p-4 text-sm">
              {data.veredictos.cortadas.map((c) => (
                <div key={c}>{limpio(c)}</div>
              ))}
            </div>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <section className="card p-5">
              <h2 className="font-semibold">La meta</h2>
              {data.metas.length === 0 && <p className="mt-2 text-sm text-stone-500">Todavía no hay meta. Solo el dueño la pone: un número y una fecha.</p>}
              {data.metas.map((m, i) => (
                <div key={i} className="mt-3">
                  <div className="text-lg font-semibold">
                    {m.objetivo} · {m.meta}
                  </div>
                  <div className="text-xs text-stone-500">
                    para el {fechaCorta(m.fecha)}
                    {m.cuenta ? `, sumando ${m.cuenta} días` : ''} · la puso {m.quien}
                  </div>
                  {data.veredictos.metas[i] && <p className="mt-2 text-sm">{limpio(data.veredictos.metas[i]).replace(/^[^:]+: /, '')}</p>}
                </div>
              ))}
            </section>

            <section className="card p-5">
              <h2 className="font-semibold">La prueba en curso</h2>
              {data.pruebas_en_curso.length === 0 && <p className="mt-2 text-sm text-stone-500">No hay prueba corriendo. Se escoge una sola, y se anota antes de que salga.</p>}
              {data.pruebas_en_curso.map((p) => {
                const v = veredicto(p.id);
                return (
                  <div key={p.id} className="mt-3">
                    <div className="font-medium">{p.que}</div>
                    <div className="text-xs text-stone-500">
                      Desde el {fechaCorta(p.fecha)}, {p.dias} días · espera que {nombre(p.numero)} {p.espera === 'sube' ? 'suba' : 'baje'}
                    </div>
                    {p.por_que && <p className="mt-1 text-sm text-stone-600">{p.por_que}</p>}
                    {v && (
                      <p className="mt-2 text-sm">
                        <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[v.respuesta] ?? 'bg-amber-50 text-amber-700'}`}>{v.respuesta}</span>
                        {v.detalle}
                      </p>
                    )}
                  </div>
                );
              })}
            </section>
          </div>

          {data.veredictos.pruebas.length > data.pruebas_en_curso.length && (
            <section className="card p-5">
              <h2 className="font-semibold">Lo que dijo el juez</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {data.veredictos.pruebas
                  .filter((r) => !data.pruebas_en_curso.some((p) => p.id === r.id))
                  .map((r) => (
                    <li key={r.id}>
                      <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[r.respuesta] ?? 'bg-amber-50 text-amber-700'}`}>{r.respuesta}</span>
                      <b>{r.que}</b> · {r.detalle}
                    </li>
                  ))}
              </ul>
            </section>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <section className="card p-5">
              <h2 className="font-semibold">Ideas en espera</h2>
              {data.ideas_abiertas.length === 0 && <p className="mt-2 text-sm text-stone-500">Sin ideas todavía.</p>}
              <ul className="mt-2 space-y-1.5 text-sm">
                {data.ideas_abiertas.map((x) => (
                  <li key={x.id}>
                    {x.idea}
                    {x.trabajo && <span className="ml-2 text-xs text-stone-500">trabajo {x.trabajo}</span>}
                    {x.estado === 'aprobada' && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">aprobada</span>}
                  </li>
                ))}
              </ul>
            </section>
            <section className="card p-5">
              <h2 className="font-semibold">Los números</h2>
              {data.numeros.length === 0 && <p className="mt-2 text-sm text-stone-500">Ningún número conectado.</p>}
              <ul className="mt-2 space-y-1.5 text-sm">
                {data.numeros.map((n) => (
                  <li key={n.numero} className="flex justify-between gap-4">
                    <span>{nombre(n.numero)}</span>
                    <span className="text-stone-500">{n.dias ? `${n.dias} días, al ${n.hasta ? fechaCorta(n.hasta) : ''}` : 'sin datos'}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {data.ultima_semana && (
            <section className="card p-5">
              <h2 className="font-semibold">La página de la semana del {fechaCorta(data.ultima_semana.fecha)}</h2>
              <div className="prose prose-sm mt-3 max-w-none">
                <Markdown texto={sinTitulo(data.ultima_semana.texto)} />
              </div>
            </section>
          )}
          {data.aprendido && (
            <section className="card p-5">
              <h2 className="font-semibold">Lo aprendido</h2>
              <div className="prose prose-sm mt-3 max-w-none">
                <Markdown texto={sinTitulo(data.aprendido)} />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
