import { useState } from 'react';
import { navigate } from '../App';
import { Markdown, separarFrontmatter } from '../components/Markdown';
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
}
interface Articulo extends Item {
  contenido: string | null;
  comentarios: Array<{ id: string; quien: string; texto: string; creado: number }>;
}

const ETIQUETA: Partial<Record<Estado, [string, string]>> = {
  borrador: ['Por aprobar', 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'],
  cambios: ['Cambios pedidos', 'bg-orange-50 text-orange-700'],
  aprobado: ['Aprobado, falta publicar', 'bg-sky-50 text-sky-700'],
  publicado: ['Publicado', 'bg-emerald-50 text-emerald-700'],
  descartado: ['Descartado', 'bg-stone-100 text-stone-500'],
};
const cuando = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

function Chip({ e }: { e: Estado }) {
  const [t, c] = ETIQUETA[e] ?? ['Por escribir', 'bg-stone-100 text-stone-600'];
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
  const esperan = data?.filter((a) => a.estado === 'borrador') ?? [];
  const resto = data?.filter((a) => a.estado !== 'borrador') ?? [];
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
      <Chip e={a.estado} />
    </button>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:py-12">
      <div>
        <h1 className="text-2xl font-semibold">Por aprobar</h1>
        <p className="mt-1 text-sm text-stone-500">Lo que escribió el agente y espera tu sí. Ábrelo, léelo aquí, comenta y apruébalo o pide cambios. Nada se publica sin tu aprobación.</p>
      </div>
      {error && <div className="card p-6 text-sm text-red-600">{error}</div>}
      {!data && !error && <div className="card h-24 animate-pulse bg-stone-50" />}
      {data && (
        <div className="card divide-y divide-stone-100">
          {esperan.map(fila)}
          {!esperan.length && <div className="p-8 text-center text-sm text-stone-500">Nada espera tu sí ahora. Cuando el agente escriba un artículo del plan, aparece aquí.</div>}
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
  const dominio = sites?.find((s) => s.id === siteId)?.domain;
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);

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
              <Chip e={a.estado} />
              <span>
                Artículo #{a.n} del plan{a.quien ? ` · ${a.quien}, ${cuando(a.actualizado)}` : ''}
              </span>
            </div>
            <h1 className="text-2xl font-semibold sm:text-3xl" style={{ textWrap: 'balance' }}>
              {a.titulo}
            </h1>
            {a.busqueda && <p className="text-sm text-stone-500">Búsqueda: «{a.busqueda}»{a.herramienta ? ` · lleva a ${a.herramienta}` : ''}</p>}
          </header>

          {esAdmin && (a.estado === 'borrador' || a.estado === 'cambios' || a.estado === 'aprobado') && (
            <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white/95 p-3 shadow-sm backdrop-blur">
              {a.estado !== 'aprobado' && (
                <button className="btn-dark" disabled={ocupado} onClick={() => enviar('aprobado')}>
                  Aprobar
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

          <article className="card p-6 sm:p-8">
            {cuerpo.trim() ? (
              <Markdown texto={cuerpo} base={dominio ? `https://${dominio.replace(/^https?:\/\//, '')}` : ''} />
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
