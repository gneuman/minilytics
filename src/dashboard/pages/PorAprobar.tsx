import { useState } from 'react';
import { navigate } from '../App';
import { Imagen, Markdown, separarFrontmatter } from '../components/Markdown';
import { api, type Site } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

type Estado = 'por_escribir' | 'borrador' | 'cambios' | 'aprobado' | 'publicado' | 'descartado';
interface Item {
  n: number;
  reporte_id: string;
  plan?: string;
  titulo: string;
  busqueda?: string;
  herramienta?: string;
  estado: Estado;
  doc_url: string | null;
  url: string | null;
  quien: string | null;
  actualizado: number | null;
  tiene_contenido: boolean;
  tras_publicar?: 'pendiente' | 'actualizar' | null;
}
interface Articulo extends Item {
  contenido: string | null;
  distribucion: Distribucion | null;
  imagenes?: Array<{ nombre: string; bytes: number }>;
  comentarios: Array<{ id: string; quien: string; texto: string; creado: number }>;
  calidad?: Calidad | null;
}

/** El veredicto de src/worker/lib/calidad.ts (libro de afirmaciones, revisión con otro modelo, rúbrica). */
interface Calidad {
  retenido: boolean;
  razones: string[];
  avisos: string[];
  muletillas: Array<{ cita: string; que: string }>;
  afirmaciones: { estado: string; texto: string };
  revision: { estado: string; texto: string; modelos?: string; rubrica?: { texto: string; pasa: boolean } };
}

function CajaCalidad({ c }: { c: Calidad }) {
  const tono = c.retenido ? 'border-red-200 bg-red-50' : c.avisos.length ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50';
  return (
    <section className={`card space-y-2 border p-4 text-sm ${tono}`}>
      <b>{c.retenido ? 'Retenido: quien revisa en D100 no puede aprobarlo' : c.avisos.length ? 'Pasa, con avisos' : 'Pasa la revisión de calidad'}</b>
      {c.razones.length > 0 && (
        <ul className="list-disc pl-5 text-red-800">
          {c.razones.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
      {c.avisos.length > 0 && (
        <ul className="list-disc pl-5 text-amber-800">
          {c.avisos.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
      <p className="text-xs text-stone-600">
        Libro de afirmaciones: {c.afirmaciones.texto} · Otro modelo: {c.revision.modelos ? `${c.revision.modelos}${c.revision.rubrica ? `, ${c.revision.rubrica.texto}` : ''}` : c.revision.texto}
      </p>
      {c.muletillas.length > 0 && <p className="text-xs text-stone-600">Muletillas: {c.muletillas.slice(0, 5).map((m) => `«${m.cita}» (${m.que})`).join(' · ')}</p>}
    </section>
  );
}

interface Distribucion {
  piezas: Array<{ tipo: string; texto: string; formato?: string; acuerdo?: number }>;
  newsletter?: Record<string, string>;
}
const PIEZA: Record<string, string> = { li: 'LinkedIn (mañana, 8:00)', tip: 'Instagram · tip (día +2)', pregunta: 'Instagram · pregunta (día +4)' };
const NEWSLETTER: Array<[string, string, number]> = [
  ['asunto', 'Asunto (menos de 40 caracteres)', 1],
  ['asuntoB', 'Asunto B (otro ángulo)', 1],
  ['tituloLargo', 'Título largo', 1],
  ['preheader', 'Preheader', 1],
  ['bloquePrincipal', 'Bloque principal', 6],
  ['behindTheBuild', 'Detrás de cómo se construyó', 3],
  ['estaSemana', 'Esta semana (una tarea para el lector)', 3],
  ['trabajaConmigo', 'Trabaja conmigo', 2],
  ['ctaTexto', 'Texto del botón', 1],
];

const ETIQUETA: Partial<Record<Estado, [string, string]>> = {
  borrador: ['Por aprobar', 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'],
  cambios: ['Cambios pedidos', 'bg-orange-50 text-orange-700'],
  aprobado: ['Aprobado, falta publicar', 'bg-sky-50 text-sky-700'],
  publicado: ['Publicado', 'bg-emerald-50 text-emerald-700'],
  descartado: ['Descartado', 'bg-stone-100 text-stone-500'],
};
const cuando = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

const TRAS: Record<'pendiente' | 'actualizar', [string, string]> = {
  pendiente: ['Publicado, sin revisar', 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'],
  actualizar: ['Corregido, falta subirlo', 'bg-sky-50 text-sky-700'],
};

function Chip({ e, tras }: { e: Estado; tras?: 'pendiente' | 'actualizar' | null }) {
  const [t, c] = (tras && TRAS[tras]) ?? ETIQUETA[e] ?? ['Por escribir', 'bg-stone-100 text-stone-600'];
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{t}</span>;
}

/**
 * «Por aprobar»: everything the agent wrote and is waiting on Gabriel, in one place. He reads the draft
 * right here, comments, asks for changes or approves. The agent takes the approved ones (and the ones
 * sent back with comments) the next time it runs. Nothing goes live from here.
 */
export function PorAprobar({ siteId, reporteId, n }: { siteId: string; reporteId?: string; n?: number }) {
  if (reporteId && n) return <Detalle siteId={siteId} reporteId={reporteId} n={n} />;
  return <Lista siteId={siteId} />;
}

function Lista({ siteId }: { siteId: string }) {
  const { data, error } = useApi<Item[]>(`/api/sites/${siteId}/seo/por-aprobar`);
  const { data: sites } = useApi<Site[]>('/api/sites');
  const porFecha = !!sites?.find((s) => s.id === siteId)?.publica_sin_aprobar;
  const esperan = data?.filter((a) => a.estado === 'borrador') ?? [];
  const salieron = data?.filter((a) => a.tras_publicar === 'pendiente') ?? [];
  const resto = data?.filter((a) => a.estado !== 'borrador' && a.tras_publicar !== 'pendiente') ?? [];
  const fila = (a: Item) => (
    <button
      key={`${a.reporte_id}-${a.n}`}
      className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-stone-50"
      onClick={() => navigate(`/site/${siteId}/por-aprobar/${a.reporte_id}/${a.n}`)}
    >
      <span className="w-8 shrink-0 tabular-nums text-stone-400">#{a.n}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{a.titulo}</span>
        <span className="block truncate text-xs text-stone-500">
          {a.busqueda ? `«${a.busqueda}» · ` : ''}
          {a.quien ? `${a.quien}, ` : ''}
          {cuando(a.actualizado)}
        </span>
      </span>
      <Chip e={a.estado} tras={a.tras_publicar} />
    </button>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:py-12">
      <div>
        <h1 className="text-2xl font-semibold">Por aprobar</h1>
        <p className="mt-1 text-sm text-stone-500">Lo que escribió el agente y espera tu sí. Ábrelo, léelo aquí, comenta y apruébalo o pide cambios. {porFecha ? 'Cada artículo sale en su fecha con corrección automática, aunque nadie lo haya revisado. Lo que corrijas después se sube al sitio en la siguiente corrida.' : 'Nada se publica sin tu aprobación.'}</p>
      </div>
      {error && <div className="card p-6 text-sm text-red-600">{error}</div>}
      {!data && !error && <div className="card h-24 animate-pulse bg-stone-50" />}
      {data && (
        <div className="card divide-y divide-stone-100">
          {esperan.map(fila)}
          {!esperan.length && <div className="p-8 text-center text-sm text-stone-500">Nada espera tu sí ahora. Cuando el agente escriba un artículo del plan, aparece aquí.</div>}
        </div>
      )}
      {salieron.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-stone-500">Ya publicados, sin revisar</h2>
          <div className="card divide-y divide-stone-100">{salieron.map(fila)}</div>
        </div>
      )}
      {resto.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-stone-500">En manos del agente</h2>
          <div className="card divide-y divide-stone-100">{resto.map(fila)}</div>
        </div>
      )}
    </div>
  );
}

function Detalle({ siteId, reporteId, n }: { siteId: string; reporteId: string; n: number }) {
  const base = `/api/sites/${siteId}/seo/reportes/${reporteId}/articulos/${n}`;
  const { data: a, error, setData } = useApi<Articulo>(base);
  const esAdmin = useEsAdmin();
  const { data: sites } = useApi<Site[]>('/api/sites');
  const sitio = sites?.find((s) => s.id === siteId);
  const dominio = sitio?.domain;
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  // Edit mode: the whole post (Markdown) and its social pieces + newsletter, to fix spelling fast.
  const [edicion, setEdicion] = useState<{ contenido: string; distribucion: Distribucion } | null>(null);
  const publicado = a?.estado === 'publicado';
  // Ya publicado, las piezas están en D100: aquí solo se corrige el texto.
  const edPiezas = publicado ? null : edicion;
  const editar = () => {
    if (!a) return;
    setEdicion({ contenido: a.contenido ?? '', distribucion: a.distribucion ?? { piezas: [], newsletter: {} } });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  async function guardar() {
    if (!edicion) return;
    const dist = { ...edicion.distribucion, piezas: edicion.distribucion.piezas.filter((p) => p.texto.trim()) };
    const tieneDist = dist.piezas.length > 0 || Object.values(dist.newsletter ?? {}).some((v) => v.trim());
    await marcar({ contenido: edicion.contenido, ...(tieneDist && !publicado ? { distribucion: dist } : {}) });
    setEdicion(null);
  }

  async function enviar(estado?: 'cambios' | 'aprobado') {
    if (estado === 'cambios' && !texto.trim()) return window.alert('Escribe qué cambiar: el agente lo lee para corregir.');
    setOcupado(true);
    try {
      setData(await api<Articulo>(`${base}/comentarios`, { method: 'POST', json: { texto, estado } }));
      setTexto('');
      window.dispatchEvent(new Event('ml:por-aprobar'));
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  async function marcar(cambio: Record<string, unknown>) {
    setOcupado(true);
    try {
      await api(base, { method: 'POST', json: cambio });
      setData(await api<Articulo>(base));
      window.dispatchEvent(new Event('ml:por-aprobar'));
    } catch (e) {
      window.alert((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  const yaLoSubi = () => {
    const url = window.prompt('¿En qué URL quedó publicado?', a?.url ?? 'https://');
    if (url) marcar({ estado: 'publicado', url });
  };

  const { ficha, cuerpo } = separarFrontmatter(a?.contenido ?? '');
  const guardadas = new Set((a?.imagenes ?? []).map((i) => i.nombre));
  const local = (nombre: string) => (guardadas.has(nombre) ? `${base}/imagenes/${encodeURIComponent(nombre)}` : null);
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:py-12">
      <button className="btn" onClick={() => navigate(`/site/${siteId}/por-aprobar`)}>
        ← Por aprobar
      </button>
      {error && <div className="card p-6 text-sm text-red-600">{error}</div>}
      {a && (
        <>
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-stone-500">
              <Chip e={a.estado} tras={a.tras_publicar} />
              <span>
                Artículo #{a.n} del plan{a.quien ? ` · ${a.quien}, ${cuando(a.actualizado)}` : ''}
              </span>
            </div>
            <h1 className="text-2xl font-semibold sm:text-3xl" style={{ textWrap: 'balance' }}>
              {a.titulo}
            </h1>
            {a.busqueda && <p className="text-sm text-stone-500">Búsqueda: «{a.busqueda}»{a.herramienta ? ` · lleva a ${a.herramienta}` : ''}</p>}
          </header>

          {esAdmin && publicado && (a.tras_publicar || !!sitio?.publica_sin_aprobar) && a.contenido && (
            <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white/95 p-3 shadow-sm backdrop-blur">
              {edicion ? (
                <>
                  <button className="btn-dark" disabled={ocupado} onClick={guardar}>
                    Guardar y subir al sitio
                  </button>
                  <button className="btn" disabled={ocupado} onClick={() => setEdicion(null)}>
                    Cancelar
                  </button>
                </>
              ) : (
                <>
                  {a.tras_publicar === 'pendiente' && (
                    <button className="btn-dark" disabled={ocupado} onClick={() => marcar({ estado: 'publicado' })}>
                      Ya lo revisé
                    </button>
                  )}
                  <button className="btn" disabled={ocupado} onClick={editar}>
                    Editar
                  </button>
                </>
              )}
              {a.url && (
                <a className="btn" href={a.url} target="_blank" rel="noreferrer">
                  Ver en el sitio
                </a>
              )}
              <span className="w-full text-xs text-stone-500">
                {a.tras_publicar === 'actualizar' ? 'Tu corrección se sube al sitio en la siguiente corrida.' : 'Ya está en el sitio. Lo que corrijas aquí se sube en la siguiente corrida. Las piezas de redes se corrigen en D100.'}
              </span>
            </div>
          )}
          {esAdmin && (a.estado === 'borrador' || a.estado === 'cambios' || a.estado === 'aprobado') && (
            <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white/95 p-3 shadow-sm backdrop-blur">
              {a.estado !== 'aprobado' && (
                <button className="btn-dark" disabled={ocupado} onClick={() => enviar('aprobado')}>
                  Aprobar
                </button>
              )}
              {edicion ? (
                <>
                  <button className="btn-dark" disabled={ocupado} onClick={guardar}>
                    Guardar cambios
                  </button>
                  <button className="btn" disabled={ocupado} onClick={() => setEdicion(null)}>
                    Cancelar
                  </button>
                </>
              ) : (
                <button className="btn" disabled={ocupado} onClick={editar}>
                  Editar
                </button>
              )}
              <button className="btn" disabled={ocupado} onClick={() => document.getElementById('comentario')?.focus()}>
                Pedir cambios
              </button>
              {a.estado === 'aprobado' && (
                <button className="btn" disabled={ocupado} onClick={yaLoSubi}>
                  Ya lo subí
                </button>
              )}
              <button className="ml-auto text-xs text-stone-500 hover:underline" disabled={ocupado} onClick={() => window.confirm('¿Descartar este artículo?') && marcar({ estado: 'descartado' })}>
                Descartar
              </button>
            </div>
          )}

          {a.calidad && <CajaCalidad c={a.calidad} />}

          {ficha.length > 0 && (
            <section className="card overflow-hidden">
              <div className="border-b border-stone-100 px-5 py-3 text-xs font-medium uppercase tracking-wide text-stone-500">Ficha SEO</div>
              <dl className="divide-y divide-stone-50 text-sm">
                {ficha
                  .filter(([k]) => k !== 'faq')
                  .map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[9rem_1fr] gap-3 px-5 py-2">
                      <dt className="text-stone-500">{k}</dt>
                      <dd className="whitespace-pre-line break-words">
                        {v}
                        {k === 'metaTitle' && <span className={`ml-2 text-xs ${v.length > 60 ? 'text-red-600' : 'text-stone-400'}`}>{v.length}/60</span>}
                        {k === 'description' && <span className={`ml-2 text-xs ${v.length < 120 || v.length > 160 ? 'text-red-600' : 'text-stone-400'}`}>{v.length} (120 a 160)</span>}
                      </dd>
                    </div>
                  ))}
              </dl>
            </section>
          )}

          {edicion && (
            <section className="card space-y-2 p-4 sm:p-6">
              <h2 className="font-semibold">Texto del post</h2>
              <p className="text-xs text-stone-500">Todo el post en Markdown, con su ficha arriba entre los <code>---</code>. El navegador subraya en rojo las faltas de ortografía.</p>
              <textarea
                className="input min-h-[70vh] w-full font-mono text-[13px] leading-relaxed"
                spellCheck
                lang="es-MX"
                value={edicion.contenido}
                onChange={(e) => setEdicion({ ...edicion, contenido: e.target.value })}
              />
            </section>
          )}

          <article className={`card p-6 sm:p-8 ${edicion ? 'hidden' : ''}`}>
            {ficha.find(([k]) => k === 'image') && (
              <div className="mb-6">
                <Imagen src={ficha.find(([k]) => k === 'image')![1]} alt="Portada" base={dominio ? `https://${dominio.replace(/^https?:\/\//, '')}` : ''} local={local} />
              </div>
            )}
            {cuerpo.trim() ? (
              <Markdown texto={cuerpo} base={dominio ? `https://${dominio.replace(/^https?:\/\//, '')}` : ''} local={local} />
            ) : a.doc_url ? (
              <p className="text-sm">
                Este borrador está fuera de Minilytics:{' '}
                <a className="text-[#c2603f] underline" href={a.doc_url} target="_blank" rel="noreferrer">
                  abrir el borrador
                </a>
              </p>
            ) : (
              <p className="text-sm text-stone-500">Todavía no hay texto.</p>
            )}
          </article>

          {ficha.some(([k]) => k === 'faq') && (
            <section className="card p-6">
              <h2 className="mb-2 font-semibold">Preguntas frecuentes</h2>
              <div className="space-y-3 text-sm text-stone-700">
                {ficha
                  .find(([k]) => k === 'faq')![1]
                  .trim()
                  .split(/\n\n/)
                  .map((par, i) => {
                    const [q, ...r] = par.split('\n');
                    return (
                      <div key={i}>
                        <p className="font-medium text-stone-900">{q}</p>
                        <p>{r.join(' ')}</p>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {(edPiezas || a.distribucion) && (
            <section className="space-y-3">
              <div>
                <h2 className="font-semibold">Piezas para redes y newsletter</h2>
                <p className="text-sm text-stone-500">{publicado ? 'Ya salieron hacia D100: ahí se corrigen y se aprueban.' : `Salen con el post cuando se publica. ${edPiezas ? 'Corrígelas aquí y guarda.' : 'Para corregirlas, dale Editar.'}`}</p>
              </div>
              {(edPiezas ? edPiezas.distribucion.piezas : a.distribucion!.piezas).map((p, i) => (
                <div key={i} className="card space-y-2 p-4">
                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <b className="text-stone-700">{PIEZA[p.tipo] ?? p.tipo}</b>
                    <span className={p.texto.length > 1200 || p.texto.length < 300 ? 'text-amber-700' : ''}>{p.texto.length} caracteres (300 a 1,200)</span>
                  </div>
                  {edPiezas ? (
                    <textarea
                      className="input min-h-[180px] w-full text-sm"
                      spellCheck
                      lang="es-MX"
                      value={p.texto}
                      onChange={(e) => {
                        const piezas = edPiezas.distribucion.piezas.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x));
                        setEdicion({ ...edPiezas, distribucion: { ...edPiezas.distribucion, piezas } });
                      }}
                    />
                  ) : (
                    <p className="whitespace-pre-line text-sm">{p.texto}</p>
                  )}
                </div>
              ))}
              {edPiezas && edPiezas.distribucion.piezas.length === 0 && (
                <button
                  className="btn"
                  onClick={() =>
                    setEdicion({ ...edPiezas, distribucion: { ...edPiezas.distribucion, piezas: ['li', 'tip', 'pregunta'].map((tipo) => ({ tipo, texto: '' })) } })
                  }
                >
                  Agregar las 3 piezas
                </button>
              )}
              {(edPiezas || a.distribucion?.newsletter) && (
                <div className="card space-y-3 p-4">
                  <b className="text-xs text-stone-700">Newsletter (candidato; nunca se envía solo)</b>
                  {NEWSLETTER.map(([k, etiqueta, filas]) => {
                    const valor = (edPiezas ? edPiezas.distribucion.newsletter : a.distribucion?.newsletter)?.[k] ?? '';
                    if (!edPiezas && !valor) return null;
                    return (
                      <label key={k} className="block space-y-1">
                        <span className="text-xs text-stone-500">
                          {etiqueta}
                          {k === 'asunto' && valor && <span className={valor.length > 40 ? ' text-red-600' : ''}> · {valor.length}</span>}
                        </span>
                        {edPiezas ? (
                          <textarea
                            className="input w-full text-sm"
                            rows={filas}
                            spellCheck
                            lang="es-MX"
                            value={valor}
                            onChange={(e) =>
                              setEdicion({ ...edPiezas, distribucion: { ...edPiezas.distribucion, newsletter: { ...(edPiezas.distribucion.newsletter ?? {}), [k]: e.target.value } } })
                            }
                          />
                        ) : (
                          <p className="whitespace-pre-line text-sm">{valor}</p>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
              {edPiezas && (
                <button className="btn-dark" disabled={ocupado} onClick={guardar}>
                  Guardar cambios
                </button>
              )}
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-semibold">Comentarios</h2>
            {a.comentarios.length === 0 && <p className="text-sm text-stone-500">Sin comentarios todavía.</p>}
            <ul className="space-y-2">
              {a.comentarios.map((c) => (
                <li key={c.id} className={`rounded-xl px-4 py-3 text-sm ${c.quien === 'Gabriel' ? 'bg-white ring-1 ring-stone-200' : 'bg-stone-50'}`}>
                  <div className="mb-1 text-xs text-stone-500">
                    <b className="text-stone-700">{c.quien}</b> · {cuando(c.creado)}
                  </div>
                  <p className="whitespace-pre-line">{c.texto}</p>
                </li>
              ))}
            </ul>
            {esAdmin && (
              <div className="space-y-2">
                <textarea
                  id="comentario"
                  className="input min-h-[96px] w-full"
                  placeholder="Qué cambiar o qué te gustó. El agente lo lee la próxima vez que corre."
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <button className="btn" disabled={ocupado || !texto.trim()} onClick={() => enviar()}>
                    Solo comentar
                  </button>
                  {(a.estado === 'borrador' || a.estado === 'aprobado') && (
                    <button className="btn" disabled={ocupado || !texto.trim()} onClick={() => enviar('cambios')}>
                      Comentar y pedir cambios
                    </button>
                  )}
                  {a.estado !== 'aprobado' && a.estado !== 'publicado' && (
                    <button className="btn-dark" disabled={ocupado} onClick={() => enviar('aprobado')}>
                      {texto.trim() ? 'Comentar y aprobar' : 'Aprobar'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
