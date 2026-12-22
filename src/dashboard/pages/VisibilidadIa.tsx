import { useEffect, useRef, useState } from 'react';
import { domainForSource } from '../../shared/sources';
import { Favicon } from '../components/Icons';
import { Markdown } from '../components/Markdown';
import { Modal } from '../components/Modal';
import { api } from '../lib/api';
import { leerCsvs } from '../lib/unzip';
import { fmtNumber, fmtPct } from '../lib/format';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

type MotorId = 'chat_gpt' | 'claude' | 'gemini' | 'perplexity';
interface Celda {
  fecha: string;
  nombrado: boolean;
  citado: boolean;
  fuentes: string[];
  /** The text names you (not only cites your site), your place in its list, and the sentence about you. */
  menciona?: boolean;
  lugar?: number | null;
  frase?: string | null;
}
type Etiqueta = 'ganando' | 'oportunidad' | 'falta' | 'sin_revisar';
const ETIQUETAS: Record<Etiqueta, { texto: string; clase: string }> = {
  ganando: { texto: 'Ganando', clase: 'bg-emerald-100 text-emerald-800' },
  oportunidad: { texto: 'Oportunidad', clase: 'bg-amber-100 text-amber-800' },
  falta: { texto: 'Falta', clase: 'bg-red-50 text-red-700' },
  sin_revisar: { texto: 'Sin revisar', clase: 'bg-stone-100 text-stone-500' },
};
interface Estado {
  dominio: string;
  gsc: string;
  marcas: string[];
  motores: { id: MotorId; nombre: string; modelo: string }[];
  configurado: boolean;
  estimado: { porRespuesta: number; maximoPorRespuesta: number };
  maxPreguntas: number;
  resumen: {
    preguntas: number;
    revisadas: number;
    nombrado: number;
    citado: number;
    porMotor: { motor: MotorId; nombre: string; revisadas: number; nombrado: number; citado: number; mencionado?: number }[];
    competidores: { dominio: string; veces: number; preguntas: number }[];
    mencionado?: number;
    etiquetas?: Record<Etiqueta, number>;
    paginasCitadas?: { url: string; veces: number }[];
    perdidas?: { url: string; motor: MotorId; pregunta_id: string; ultimaVez: string }[];
    tendencia: { mes: string; revisadas: number; nombrado: number }[];
    ultima: string | null;
  };
  preguntas: { id: string; pregunta: string; etiqueta?: Etiqueta; respuestas: Partial<Record<MotorId, Celda>> }[];
}
interface Trafico {
  current: { visitors: number };
  previous: { visitors: number };
  change: number | null;
  share: { current: { ai: number; of: number } };
  sources: { label: string; visitors: number; previousVisitors: number }[];
}
interface Respuesta {
  pregunta: string;
  motor: MotorId;
  modelo: string | null;
  fecha: string;
  nombrado: boolean;
  citado: boolean;
  texto: string;
  fuentes: { url: string; dominio: string; titulo: string | null }[];
}

const MOTOR_DOMINIO: Record<MotorId, string> = { chat_gpt: 'chatgpt.com', claude: 'claude.ai', gemini: 'gemini.google.com', perplexity: 'perplexity.ai' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesCorto = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fechaCorta = (d: string) => `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]}`;
const usd = (n: number) => `${n < 1 ? n.toFixed(2) : n.toFixed(0)} USD`;

/**
 * Visibilidad en IA (GRO-1101): when a buyer asks an AI assistant what to buy, does it name you?
 * Top: the one number (named in X of N questions). Then whom they cite instead, each question per
 * assistant, and the visits that already arrive from AI. The admin edits the questions and runs a check.
 */
export function VisibilidadIa({ siteId }: { siteId: string }) {
  const esAdmin = useEsAdmin();
  const [recarga, setRecarga] = useState(0);
  const { data, error } = useApi<Estado>(`/api/sites/${siteId}/ia`, recarga);
  const { data: trafico } = useApi<Trafico>(`/api/sites/${siteId}/ia/trafico?period=30d`);
  const [abierta, setAbierta] = useState<{ pregunta: string; motor: MotorId } | null>(null);
  const [editando, setEditando] = useState(false);

  if (error) return <div className="mx-auto max-w-[1480px] p-6 text-red-600">{error}</div>;
  if (!data) return <div className="mx-auto max-w-[1480px] p-6 text-stone-400">Cargando…</div>;
  const r = data.resumen;
  const sinPreguntas = data.preguntas.length === 0;

  return (
    <main className="mx-auto max-w-[1480px] space-y-5 px-3 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Visibilidad en IA</h1>
          <p className="mt-1 max-w-2xl text-sm text-stone-600">
            Cuando alguien le pregunta a la IA qué comprar, ¿sales tú? Google (AI Overviews y AI Mode) desde Search Console, y ChatGPT, Claude, Gemini y Perplexity con tus preguntas de compra.
          </p>
        </div>
        {esAdmin && !sinPreguntas && (
          <button className="btn" onClick={() => setEditando(true)}>
            Editar preguntas
          </button>
        )}
      </header>

      <GoogleIa siteId={siteId} esAdmin={esAdmin} />

      {sinPreguntas || editando ? (
        esAdmin ? (
          <EditorPreguntas
            siteId={siteId}
            inicial={data.preguntas.map((p) => p.pregunta).join('\n')}
            max={data.maxPreguntas}
            onListo={() => {
              setEditando(false);
              setRecarga((x) => x + 1);
            }}
            onCancelar={sinPreguntas ? undefined : () => setEditando(false)}
          />
        ) : (
          <div className="card p-6 text-sm text-stone-500">Aún no hay preguntas de compra para este sitio.</div>
        )
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <div className="card p-5 sm:p-6">
              <div className="text-sm font-medium text-stone-500">Preguntas de compra donde te nombran</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-5xl font-semibold tracking-tight">{r.nombrado}</span>
                <span className="text-xl text-stone-400">de {r.revisadas || r.preguntas}</span>
              </div>
              <p className="mt-1 text-sm text-stone-600">
                {r.revisadas === 0
                  ? 'Todavía no se revisa ninguna pregunta.'
                  : `Al menos un asistente te nombra en ${fmtPct(r.nombrado / r.revisadas)} de las preguntas. Citan tu sitio como fuente en ${r.citado}.`}
                {r.revisadas > 0 && r.mencionado != null && ` Te nombran en el texto (no solo como fuente) en ${r.mencionado}.`}
                {r.ultima && <span className="text-stone-400"> Última revisión: {fechaCorta(r.ultima)}.</span>}
              </p>
              {r.etiquetas && r.revisadas > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  {(Object.keys(ETIQUETAS) as Etiqueta[])
                    .filter((k) => r.etiquetas![k] > 0)
                    .map((k) => (
                      <span key={k} className={`rounded-full px-2 py-0.5 font-medium ${ETIQUETAS[k].clase}`}>
                        {ETIQUETAS[k].texto}: {r.etiquetas![k]}
                      </span>
                    ))}
                </div>
              )}
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {r.porMotor.map((m) => (
                  <div key={m.motor} className="rounded-xl bg-stone-50 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500">
                      <Favicon domain={MOTOR_DOMINIO[m.motor]} size={14} />
                      {m.nombre}
                    </div>
                    <div className="mt-1 text-lg font-semibold">
                      {m.nombrado}
                      <span className="text-sm font-normal text-stone-400"> de {m.revisadas}</span>
                    </div>
                    <Barra valor={m.revisadas ? m.nombrado / m.revisadas : 0} />
                  </div>
                ))}
              </div>
              {r.tendencia.length > 1 && <Tendencia puntos={r.tendencia} />}
            </div>

            <div className="card p-5 sm:p-6">
              <div className="text-sm font-medium text-stone-500">A quién citan en vez de ti</div>
              <p className="mt-1 text-xs text-stone-400">Sitios que los asistentes usan como fuente en tus preguntas.</p>
              {r.competidores.length === 0 ? (
                <p className="mt-4 text-sm text-stone-500">Aparecen después de la primera revisión.</p>
              ) : (
                <ol className="mt-3 space-y-1.5">
                  {r.competidores.slice(0, 10).map((c) => (
                    <li key={c.dominio} className="flex items-center gap-2 text-sm">
                      <Favicon domain={c.dominio} size={16} />
                      <span className="min-w-0 flex-1 truncate">{c.dominio}</span>
                      <span className="shrink-0 tabular-nums text-stone-500">
                        {c.preguntas} {c.preguntas === 1 ? 'pregunta' : 'preguntas'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {(r.paginasCitadas?.length ?? 0) > 0 && (
                <>
                  <div className="mt-5 text-sm font-medium text-stone-500">Tus páginas que citan</div>
                  <ol className="mt-2 space-y-1 text-sm">
                    {r.paginasCitadas!.slice(0, 5).map((p) => (
                      <li key={p.url} className="flex gap-2">
                        <span className="min-w-0 flex-1 truncate">{p.url.replace(/^https?:\/\/(www\.)?/, '')}</span>
                        <span className="shrink-0 tabular-nums text-stone-500">{p.veces}</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {(r.perdidas?.length ?? 0) > 0 && (
                <>
                  <div className="mt-5 text-sm font-medium text-red-600">Dejaron de citarte</div>
                  <ol className="mt-2 space-y-1 text-sm">
                    {r.perdidas!.slice(0, 5).map((p) => (
                      <li key={`${p.url}|${p.motor}|${p.pregunta_id}`} className="truncate text-stone-600">
                        {p.url.replace(/^https?:\/\/(www\.)?/, '')} <span className="text-stone-400">· {p.motor} · última vez {fechaCorta(p.ultimaVez)}</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          </section>

          <Citadas siteId={siteId} esAdmin={esAdmin} recarga={recarga} />

          {esAdmin && <Revisar siteId={siteId} estado={data} onAvance={() => setRecarga((x) => x + 1)} />}

          <section className="card overflow-hidden">
            <div className="border-b border-stone-100 px-5 py-4">
              <div className="font-semibold">Cada pregunta, cada asistente</div>
              <p className="text-xs text-stone-500">Toca una casilla para leer lo que contestó.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-stone-500">
                    <th className="px-5 py-2 font-medium">Pregunta</th>
                    {data.motores.map((m) => (
                      <th key={m.id} className="w-28 px-2 py-2 text-center font-medium">
                        {m.nombre}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.preguntas.map((p) => (
                    <tr key={p.id} className="border-t border-stone-100">
                      <td className="px-5 py-2.5">
                        {p.pregunta}
                        {p.etiqueta && (
                          <span className={`ml-2 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${ETIQUETAS[p.etiqueta].clase}`}>{ETIQUETAS[p.etiqueta].texto}</span>
                        )}
                      </td>
                      {data.motores.map((m) => (
                        <td key={m.id} className="px-2 py-2 text-center">
                          <Casilla celda={p.respuestas[m.id]} onClick={() => p.respuestas[m.id] && setAbierta({ pregunta: p.id, motor: m.id })} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-4 border-t border-stone-100 px-5 py-3 text-xs text-stone-500">
              <span className="flex items-center gap-1.5">
                <Casilla celda={{ fecha: '', nombrado: true, citado: true, fuentes: [] }} /> te cita como fuente
              </span>
              <span className="flex items-center gap-1.5">
                <Casilla celda={{ fecha: '', nombrado: true, citado: false, fuentes: [] }} /> te nombra
              </span>
              <span className="flex items-center gap-1.5">
                <Casilla celda={{ fecha: '', nombrado: false, citado: false, fuentes: [] }} /> no te nombra
              </span>
              <span className="flex items-center gap-1.5">
                <Casilla /> sin revisar
              </span>
            </div>
          </section>
        </>
      )}

      <TraficoIa t={trafico} />

      <RespuestaModal siteId={siteId} abierta={abierta} onClose={() => setAbierta(null)} />
    </main>
  );
}

interface Citada {
  url: string;
  dominio: string;
  titulo: string | null;
  tipo: keyof typeof TIPO_PAGINA;
  veces: number;
  sinTi: number;
  preguntas: string[];
  sePide: boolean;
  estado: 'contactada' | 'ganada' | 'descartada' | null;
  menciona: 'si' | 'no' | 'no_se' | null;
  enlaza: boolean;
  razon: string | null;
}
interface CitadasDatos {
  resumen: { paginas: number; porContactar: number; sinRevisar: number; teMencionan: number; contactadas: number; ganadas: number };
  paginas: Citada[];
}
const TIPO_PAGINA = { lista: 'Lista', articulo: 'Artículo', directorio: 'Directorio', foro: 'Foro', video: 'Video', podcast: 'Podcast', red_social: 'Red social', servicio: 'Vende lo mismo', portada: 'Página de inicio', tienda: 'Tienda' } as const;
const MENCION = {
  si: { texto: 'Te menciona', clase: 'bg-emerald-100 text-emerald-800' },
  no: { texto: 'No te menciona', clase: 'bg-amber-100 text-amber-800' },
  no_se: { texto: 'No se pudo leer', clase: 'bg-stone-100 text-stone-500' },
} as const;

/** The pages assistants cite, whether they name you, and how the contact with each one goes. Free to check. */
function Citadas({ siteId, esAdmin, recarga }: { siteId: string; esAdmin: boolean; recarga: number }) {
  const [vuelta, setVuelta] = useState(0);
  const { data, error: errorCarga } = useApi<CitadasDatos>(`/api/sites/${siteId}/ia/citadas`, recarga * 1000 + vuelta);
  const [todas, setTodas] = useState(false);
  const [revisando, setRevisando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (errorCarga) return <div className="card p-5 text-sm text-red-600">{errorCarga}</div>;
  if (!data || !data.paginas.length) return null;
  const { resumen: r } = data;
  const utiles = data.paginas.filter((p) => p.sePide && p.estado !== 'descartada');
  const lista = todas ? data.paginas : utiles.slice(0, 10);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
      setVuelta((x) => x + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function revisar() {
    setRevisando(true);
    await hacer(() => api(`/api/sites/${siteId}/ia/citadas/revisar`, { method: 'POST', json: {} }));
    setRevisando(false);
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 px-5 py-4">
        <div>
          <div className="font-semibold">Páginas que cita la IA</div>
          <p className="mt-1 max-w-2xl text-sm text-stone-600">
            Si estas páginas te mencionan, es más fácil que la IA te nombre. {r.porContactar} por contactar, {r.contactadas} {r.contactadas === 1 ? 'contactada' : 'contactadas'}, {r.ganadas} {r.ganadas === 1 ? 'ganada' : 'ganadas'}.
          </p>
        </div>
        {esAdmin && r.sinRevisar > 0 && (
          <button className="btn" disabled={revisando} onClick={revisar}>
            {revisando ? 'Leyendo páginas…' : `Revisar si te mencionan (faltan ${r.sinRevisar})`}
          </button>
        )}
      </div>
      {error && <p className="px-5 pt-3 text-sm text-red-600">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-500">
              <th className="px-5 py-2 font-medium">Página</th>
              <th className="w-28 px-2 py-2 font-medium">Tipo</th>
              <th className="w-36 px-2 py-2 font-medium">Respuestas sin ti</th>
              <th className="w-36 px-2 py-2 font-medium">¿Te menciona?</th>
              <th className="w-52 px-5 py-2 font-medium">Seguimiento</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.url} className="border-t border-stone-100">
                <td className="max-w-0 px-5 py-2.5">
                  <a className="flex items-center gap-2 hover:underline" href={p.url} target="_blank" rel="noreferrer noopener" title={p.preguntas.join('\n')}>
                    <Favicon domain={p.dominio} size={16} />
                    <span className="truncate">{p.titulo || p.url.replace(/^https?:\/\/(www\.)?/, '')}</span>
                  </a>
                  <div className="truncate pl-6 text-xs text-stone-500">{p.dominio}</div>
                </td>
                <td className="px-2 py-2.5 text-stone-600">{TIPO_PAGINA[p.tipo]}</td>
                <td className="px-2 py-2.5 tabular-nums text-stone-600">
                  {p.sinTi} de {p.veces}
                </td>
                <td className="px-2 py-2.5">
                  {p.menciona ? (
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${MENCION[p.menciona].clase}`} title={p.razon ?? undefined}>
                      {MENCION[p.menciona].texto}
                    </span>
                  ) : (
                    <span className="text-xs text-stone-500">Sin revisar</span>
                  )}
                </td>
                <td className="px-5 py-2">
                  {esAdmin ? (
                    <select
                      className="input py-1.5"
                      aria-label={`Seguimiento de ${p.dominio}`}
                      value={p.estado ?? ''}
                      onChange={(e) => hacer(() => api(`/api/sites/${siteId}/ia/citadas`, { method: 'PUT', json: { url: p.url, estado: e.target.value || null } }))}
                    >
                      <option value="">Sin contactar</option>
                      <option value="contactada">Contactada</option>
                      <option value="ganada">Ganada</option>
                      <option value="descartada">Descartada</option>
                    </select>
                  ) : (
                    <span className="capitalize text-stone-600">{p.estado ?? 'Sin contactar'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.paginas.length > Math.min(10, utiles.length) && (
        <button className="w-full border-t border-stone-100 px-5 py-3 text-left text-sm text-stone-600 hover:bg-stone-50" onClick={() => setTodas(!todas)}>
          {todas ? 'Ver solo las 10 primeras que se pueden pedir' : `Ver las ${data.paginas.length} páginas, también las que venden lo mismo, foros, videos y redes`}
        </button>
      )}
    </section>
  );
}

function Barra({ valor }: { valor: number }) {
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200/70">
      <div className="h-full rounded-full bg-revenue" style={{ width: `${Math.round(Math.min(1, valor) * 100)}%` }} />
    </div>
  );
}

function Tendencia({ puntos }: { puntos: Estado['resumen']['tendencia'] }) {
  return (
    <div className="mt-5 border-t border-stone-100 pt-4">
      <div className="text-xs font-medium text-stone-500">Mes a mes</div>
      <div className="mt-2 flex h-20 items-end gap-2">
        {puntos.map((p) => {
          const v = p.revisadas ? p.nombrado / p.revisadas : 0;
          return (
            <div key={p.mes} className="flex flex-1 flex-col items-center gap-1" title={`${p.nombrado} de ${p.revisadas}`}>
              <span className="text-[11px] tabular-nums text-stone-500">{fmtPct(v)}</span>
              <div className="w-full max-w-10 rounded-t bg-revenue" style={{ height: `${Math.max(3, v * 48)}px` }} />
              <span className="text-[11px] text-stone-400">{mesCorto(p.mes)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Casilla({ celda, onClick }: { celda?: Celda; onClick?: () => void }) {
  const base = 'inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-xs font-semibold';
  if (!celda) return <span className={`${base} bg-stone-50 text-stone-300`}>·</span>;
  const estilo = celda.citado
    ? 'bg-emerald-600 text-white'
    : celda.nombrado
      ? 'bg-emerald-100 text-emerald-800'
      : 'bg-stone-100 text-stone-400';
  const texto = (celda.citado ? '★' : celda.nombrado ? '✓' : '✕') + (celda.lugar ? ` #${celda.lugar}` : '');
  const titulo = celda.fecha
    ? [`Revisada el ${fechaCorta(celda.fecha)}`, celda.lugar ? `lugar ${celda.lugar} en su lista` : null, celda.frase ? `«${celda.frase}»` : null].filter(Boolean).join(' · ')
    : undefined;
  return onClick ? (
    <button className={`${base} ${estilo} hover:ring-2 hover:ring-stone-300`} onClick={onClick} title={titulo}>
      {texto}
    </button>
  ) : (
    <span className={`${base} ${estilo}`}>{texto}</span>
  );
}

function TraficoIa({ t }: { t: Trafico | null }) {
  if (!t) return null;
  const parte = t.share.current.of ? t.share.current.ai / t.share.current.of : 0;
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-stone-500">Visitas que llegan desde la IA · últimos 30 días</div>
        {t.change !== null && (
          <span className={`text-sm font-medium ${t.change >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {t.change >= 0 ? '+' : ''}
            {fmtPct(t.change)} contra los 30 días anteriores
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-3xl font-semibold">{fmtNumber(t.current.visitors)}</span>
        <span className="text-sm text-stone-500">
          visitantes, {fmtPct(parte, 1)} de todo el sitio ({fmtNumber(t.share.current.of)})
        </span>
      </div>
      {t.sources.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {t.sources.slice(0, 8).map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5 rounded-full bg-stone-50 px-3 py-1 text-sm">
              <Favicon domain={domainForSource(s.label)} size={14} />
              {s.label}
              <span className="tabular-nums text-stone-500">{fmtNumber(s.visitors)}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

interface GoogleDatos {
  gsc: string;
  diario: { fecha: string; clics: number; impresiones: number }[];
  ventana: { dias: number; hasta: string; actual: { clics: number; impresiones: number }; anterior: { clics: number; impresiones: number } | null } | null;
  paginas: { pagina: string; clics: number; impresiones: number }[];
  periodoPaginas: { desde: string | null; hasta: string | null } | null;
  importado: number | null;
}

const cambio = (a: number, b: number | undefined) => (b ? (a - b) / b : null);

/**
 * Google's own AI answers (AI Overviews and AI Mode), from Search Console's «Generative AI» report.
 * Free, but the API doesn't give it (2026-12): the admin drops the report's export here.
 */
function GoogleIa({ siteId, esAdmin }: { siteId: string; esAdmin: boolean }) {
  const [recarga, setRecarga] = useState(0);
  const { data } = useApi<GoogleDatos>(`/api/sites/${siteId}/ia/google`, recarga);
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  if (!data) return null;
  const url = `https://search.google.com/search-console/performance/search-analytics?resource_id=${encodeURIComponent(data.gsc)}`;
  const w = data.ventana;
  const ctr = w && w.actual.impresiones ? w.actual.clics / w.actual.impresiones : 0;
  const max = Math.max(1, ...data.diario.slice(-90).map((d) => d.impresiones));

  async function subir(files: FileList | null) {
    if (!files?.length) return;
    setSubiendo(true);
    setAviso(null);
    try {
      const archivos = await leerCsvs(files);
      const r = await api<{ dias: number; paginas: number; desde: string | null; hasta: string | null }>(`/api/sites/${siteId}/ia/google`, { method: 'POST', json: { archivos } });
      setAviso({ ok: true, texto: `Listo: ${r.dias} días${r.desde ? ` (${fechaCorta(r.desde)} a ${fechaCorta(r.hasta!)})` : ''} y ${r.paginas} páginas.` });
      setRecarga((x) => x + 1);
    } catch (e) {
      setAviso({ ok: false, texto: (e as Error).message });
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-semibold">
            <Favicon domain="google.com" size={18} /> Google: AI Overviews y AI Mode
          </div>
          <p className="mt-1 max-w-2xl text-sm text-stone-600">Cuántas veces salen tus páginas dentro de las respuestas de IA de Google y cuántos clics te dan. Viene de Search Console, gratis.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn" href={url} target="_blank" rel="noreferrer noopener">
            Abrir en Search Console
          </a>
          {esAdmin && (
            <>
              <input ref={input} type="file" accept=".zip,.csv" multiple className="hidden" onChange={(e) => subir(e.target.files)} />
              <button className="btn-dark" disabled={subiendo} onClick={() => input.current?.click()}>
                {subiendo ? 'Subiendo…' : 'Subir export'}
              </button>
            </>
          )}
        </div>
      </div>
      {aviso && <p className={`mt-3 text-sm ${aviso.ok ? 'text-emerald-700' : 'text-red-600'}`}>{aviso.texto}</p>}

      {!w ? (
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-stone-600">
          <li>
            En Search Console abre <b>Rendimiento → IA generativa</b> y escoge los últimos 3 meses.
          </li>
          <li>
            Arriba a la derecha: <b>Exportar → Descargar CSV</b>.
          </li>
          <li>{esAdmin ? 'Sube aquí el .zip tal cual (o los CSV).' : 'Pídele al administrador que suba el export.'}</li>
        </ol>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-3 gap-3">
            <Dato titulo="Impresiones" valor={fmtNumber(w.actual.impresiones)} cambio={cambio(w.actual.impresiones, w.anterior?.impresiones)} />
            <Dato titulo="Clics" valor={fmtNumber(w.actual.clics)} cambio={cambio(w.actual.clics, w.anterior?.clics)} />
            <Dato titulo="CTR" valor={fmtPct(ctr, 1)} cambio={null} />
          </div>
          <p className="mt-2 text-xs text-stone-400">
            Últimos {w.dias} días con datos, al {fechaCorta(w.hasta)}
            {w.anterior ? ', contra los 28 anteriores' : ''}.{data.importado ? ` Subido el ${new Date(data.importado).toLocaleDateString('es-MX')}.` : ''}
          </p>
          <div className="mt-4 flex h-20 items-end gap-px" aria-label="Impresiones por día">
            {data.diario.slice(-90).map((d) => (
              <div key={d.fecha} className="flex-1 rounded-t-sm bg-visitors" style={{ height: `${Math.max(2, (d.impresiones / max) * 80)}px` }} title={`${fechaCorta(d.fecha)}: ${d.impresiones} impresiones, ${d.clics} clics`} />
            ))}
          </div>
          {data.paginas.length > 0 && (
            <div className="mt-5">
              <div className="text-xs font-medium text-stone-500">
                Páginas que salen en la IA de Google
                {data.periodoPaginas?.desde && data.periodoPaginas.hasta ? ` (${fechaCorta(data.periodoPaginas.desde)} a ${fechaCorta(data.periodoPaginas.hasta)})` : ''}
              </div>
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-stone-400">
                    <th className="py-1 font-medium">Página</th>
                    <th className="w-24 py-1 text-right font-medium">Clics</th>
                    <th className="w-28 py-1 text-right font-medium">Impresiones</th>
                  </tr>
                </thead>
                <tbody>
                  {data.paginas.slice(0, 10).map((p) => (
                    <tr key={p.pagina} className="border-t border-stone-100">
                      <td className="max-w-0 truncate py-1.5 pr-3">
                        <a className="hover:underline" href={p.pagina} target="_blank" rel="noreferrer noopener">
                          {p.pagina.replace(/^https?:\/\/(www\.)?/, '')}
                        </a>
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{fmtNumber(p.clics)}</td>
                      <td className="py-1.5 text-right tabular-nums text-stone-500">{fmtNumber(p.impresiones)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Dato({ titulo, valor, cambio }: { titulo: string; valor: string; cambio: number | null }) {
  return (
    <div className="rounded-xl bg-stone-50 p-3">
      <div className="text-xs font-medium text-stone-500">{titulo}</div>
      <div className="mt-1 text-2xl font-semibold">{valor}</div>
      {cambio !== null && (
        <div className={`text-xs font-medium ${cambio >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
          {cambio >= 0 ? '+' : ''}
          {fmtPct(cambio)}
        </div>
      )}
    </div>
  );
}

function EditorPreguntas({ siteId, inicial, max, onListo, onCancelar }: { siteId: string; inicial: string; max: number; onListo: () => void; onCancelar?: () => void }) {
  const [texto, setTexto] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = texto.split('\n').filter((l) => l.trim().length >= 8).length;
  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      await api(`/api/sites/${siteId}/ia/preguntas`, { method: 'PUT', json: { texto } });
      onListo();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }
  return (
    <section className="card p-5 sm:p-6">
      <div className="font-semibold">Preguntas de compra</div>
      <p className="mt-1 max-w-2xl text-sm text-stone-600">
        Lo que escribiría alguien que está por comprar lo que vendes, una por línea (hasta {max}). Sin tu marca: queremos saber si la IA llega a ti sola.
      </p>
      <textarea
        className="input mt-3 h-64 font-mono text-[13px] leading-relaxed"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder={'¿Qué consultor de inteligencia artificial me recomiendas en México?\n¿Quién me puede automatizar procesos de mi empresa con IA?\n¿Cuánto cuesta implementar agentes de IA en una pyme?'}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn-dark" disabled={guardando || n === 0 || n > max} onClick={guardar}>
          {guardando ? 'Guardando…' : `Guardar ${n} ${n === 1 ? 'pregunta' : 'preguntas'}`}
        </button>
        {onCancelar && (
          <button className="btn" onClick={onCancelar}>
            Cancelar
          </button>
        )}
        {n > max && <span className="text-sm text-red-600">Son más de {max}.</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
    </section>
  );
}

/** Runs the check one answer at a time, so it shows progress and can stop. Asks before spending. */
function Revisar({ siteId, estado, onAvance }: { siteId: string; estado: Estado; onAvance: () => void }) {
  const pares = estado.preguntas.flatMap((p) => estado.motores.map((m) => ({ pregunta: p.id, motor: m.id })));
  const pendientes = pares.filter((x) => !estado.preguntas.find((p) => p.id === x.pregunta)?.respuestas[x.motor]);
  const [corriendo, setCorriendo] = useState(false);
  const [hechas, setHechas] = useState(0);
  const [total, setTotal] = useState(0);
  const [confirmar, setConfirmar] = useState<null | 'pendientes' | 'todas'>(null);
  const [error, setError] = useState<string | null>(null);
  const parar = useRef(false);
  useEffect(() => () => void (parar.current = true), []);

  async function correr(lista: typeof pares) {
    setConfirmar(null);
    setCorriendo(true);
    setError(null);
    setHechas(0);
    setTotal(lista.length);
    parar.current = false;
    let i = 0;
    // Four at a time: fast enough, and far under DataForSEO's limit of 30 live tasks at once.
    const trabajador = async () => {
      while (!parar.current && i < lista.length) {
        const x = lista[i++];
        try {
          await api(`/api/sites/${siteId}/ia/revisar`, { method: 'POST', json: x });
        } catch (e) {
          parar.current = true;
          setError((e as Error).message);
        }
        setHechas((h) => h + 1);
        if (i % 8 === 0) onAvance();
      }
    };
    await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
    setCorriendo(false);
    onAvance();
  }

  const lista = confirmar === 'todas' ? pares : pendientes;
  const costo = (n: number) => usd(n * estado.estimado.porRespuesta);
  if (!estado.configurado)
    return <div className="card p-4 text-sm text-stone-600">Para revisar las respuestas hace falta la llave de DataForSEO en Ajustes.</div>;

  return (
    <section className="card flex flex-wrap items-center gap-3 p-4">
      {corriendo ? (
        <>
          <div className="min-w-48 flex-1">
            <div className="text-sm font-medium">
              Preguntando… {hechas} de {total}
            </div>
            <Barra valor={total ? hechas / total : 0} />
          </div>
          <button className="btn" onClick={() => (parar.current = true)}>
            Parar
          </button>
        </>
      ) : confirmar ? (
        <>
          <div className="flex-1 text-sm">
            Son {lista.length} respuestas: cerca de <b>{costo(lista.length)}</b> en DataForSEO (máximo {usd(lista.length * estado.estimado.maximoPorRespuesta)}), dentro del tope del mes.
          </div>
          <button className="btn-dark" onClick={() => correr(lista)}>
            Sí, revisar
          </button>
          <button className="btn" onClick={() => setConfirmar(null)}>
            Cancelar
          </button>
        </>
      ) : (
        <>
          <div className="flex-1 text-sm text-stone-600">
            {pendientes.length
              ? `${pendientes.length} de ${pares.length} respuestas sin revisar.`
              : `Todas revisadas. Vuelve a revisar cada mes para ver si te nombran más.`}
            {error && <span className="ml-2 text-red-600">{error}</span>}
          </div>
          {pendientes.length > 0 && (
            <button className="btn-dark" onClick={() => setConfirmar('pendientes')}>
              Revisar {pendientes.length} pendientes
            </button>
          )}
          <button className={pendientes.length ? 'btn' : 'btn-dark'} onClick={() => setConfirmar('todas')}>
            Revisar todo otra vez
          </button>
        </>
      )}
    </section>
  );
}

function RespuestaModal({ siteId, abierta, onClose }: { siteId: string; abierta: { pregunta: string; motor: MotorId } | null; onClose: () => void }) {
  const { data } = useApi<Respuesta>(abierta ? `/api/sites/${siteId}/ia/respuesta?pregunta=${abierta.pregunta}&motor=${abierta.motor}` : null);
  const listo = data && abierta && data.motor === abierta.motor;
  return (
    <Modal open={!!abierta} onClose={onClose} title={listo ? data.pregunta : 'Respuesta'}>
      {!listo ? (
        <div className="text-stone-400">Cargando…</div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-stone-500">
            <Favicon domain={MOTOR_DOMINIO[data.motor]} size={16} />
            {data.modelo} · {fechaCorta(data.fecha)} ·
            <span className={data.nombrado ? 'font-medium text-emerald-700' : 'font-medium text-stone-600'}>
              {data.citado ? 'Te cita como fuente' : data.nombrado ? 'Te nombra' : 'No te nombra'}
            </span>
          </div>
          <div className="max-h-[50vh] overflow-y-auto rounded-xl bg-stone-50 p-4 text-sm leading-relaxed">
            <Markdown texto={data.texto || '(sin texto)'} />
          </div>
          {data.fuentes.length > 0 && (
            <div>
              <div className="text-xs font-medium text-stone-500">Fuentes que citó</div>
              <ul className="mt-1 space-y-1 text-sm">
                {data.fuentes.map((f) => (
                  <li key={f.url} className="flex items-center gap-2">
                    <Favicon domain={f.dominio} size={14} />
                    <a className="truncate text-stone-700 underline-offset-2 hover:underline" href={f.url} target="_blank" rel="noreferrer noopener">
                      {f.titulo || f.url}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
