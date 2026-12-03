import { navigate } from '../App';
import { Favicon } from '../components/Icons';
import { api, type Site } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

type Tipo = 'linea_base' | 'plan' | 'medicion' | 'semanal' | 'plan_mes' | 'calendario';
interface Fila {
  id: string;
  tipo: Tipo;
  titulo: string;
  fecha: string;
  quien: string | null;
  creado: number;
}
type Bloque = Record<string, any> & { tipo: string };
interface Reporte extends Fila {
  resumen?: string;
  fuentes?: string;
  bloques: Bloque[];
}

type EstadoArt = 'por_escribir' | 'borrador' | 'cambios' | 'aprobado' | 'publicado' | 'descartado';
interface Art {
  n: number;
  titulo?: string;
  formato?: 'articulo' | 'video';
  estado: EstadoArt;
  doc_url: string | null;
  url: string | null;
  nota: string | null;
  quien: string | null;
  actualizado: number | null;
  reporte_id?: string;
  tiene_contenido?: boolean;
}

const NOMBRE: Record<Tipo, string> = { linea_base: 'Línea base', plan: 'Plan SEO', medicion: 'Medición', semanal: 'Semanal', plan_mes: 'Plan del mes', calendario: 'Calendario' };
const COLOR: Record<Tipo, string> = {
  linea_base: 'bg-stone-100 text-stone-700',
  plan: 'bg-emerald-50 text-emerald-700',
  medicion: 'bg-sky-50 text-sky-700',
  semanal: 'bg-violet-50 text-violet-700',
  plan_mes: 'bg-amber-50 text-amber-800',
  calendario: 'bg-orange-50 text-orange-700',
};
const fecha = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const n = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('es-MX') : String(v ?? ''));

/**
 * SEO → Reportes: the baseline, the plan and each measurement of a site, each with its date, so the
 * "before" and the "after" sit side by side. The agent writes them (estrategia-seo skill); everyone
 * who sees the site reads them, the client too.
 */
export function ReportesSeo({ siteId, reporteId }: { siteId: string; reporteId?: string }) {
  const { data: sites } = useApi<Site[]>('/api/sites');
  const site = sites?.find((s) => s.id === siteId);
  const { data: lista } = useApi<Fila[]>(`/api/sites/${siteId}/seo/reportes`);
  const { data: rep, error } = useApi<Reporte>(reporteId ? `/api/sites/${siteId}/seo/reportes/${reporteId}` : null);
  const esAdmin = useEsAdmin();
  const { data: estados, setData: setEstados } = useApi<Art[]>(
    reporteId && rep?.tipo === 'plan' ? `/api/sites/${siteId}/seo/reportes/${reporteId}/articulos` : null,
  );

  /** Gabriel moves an article (approve, discard, mark published). The server checks the move. */
  async function marcar(nArt: number, cambio: Record<string, unknown>) {
    try {
      const a = await api<Art>(`/api/sites/${siteId}/seo/reportes/${reporteId}/articulos/${nArt}`, { method: 'POST', json: cambio });
      setEstados((prev) => (prev ?? []).map((x) => (x.n === a.n ? a : x)));
      window.dispatchEvent(new Event('ml:por-aprobar'));
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  async function borrar() {
    if (!rep || !window.confirm(`¿Borrar «${rep.titulo}»? No se puede deshacer.`)) return;
    await api(`/api/sites/${siteId}/seo/reportes/${rep.id}`, { method: 'DELETE' });
    navigate(`/site/${siteId}/seo/reportes`);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:py-12">
      <div className="flex items-center justify-between gap-3">
        <button className="btn" onClick={() => navigate(reporteId ? `/site/${siteId}/seo/reportes` : `/site/${siteId}`)}>
          ← {reporteId ? 'Reportes' : 'Dashboard'}
        </button>
        {site && (
          <div className="flex items-center gap-2 font-semibold">
            <Favicon domain={site.domain} size={22} /> {site.name}
          </div>
        )}
      </div>

      {!reporteId && (
        <>
          <div>
            <h1 className="text-2xl font-semibold">Reportes SEO</h1>
            <p className="mt-1 text-sm text-stone-500">
              El reporte de cada semana, el plan y el calendario de cada mes (los arman los Flujos), y la estrategia SEO: línea base, plan de artículos y mediciones.
            </p>
          </div>
          <div className="card divide-y divide-stone-100">
            {lista?.map((r) => (
              <button key={r.id} className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-stone-50" onClick={() => navigate(`/site/${siteId}/seo/reportes/${r.id}`)}>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[r.tipo]}`}>{NOMBRE[r.tipo]}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{r.titulo}</span>
                <span className="shrink-0 text-sm tabular-nums text-stone-500">{fecha(r.fecha)}</span>
              </button>
            ))}
            {lista && !lista.length && (
              <div className="space-y-3 p-8 text-center text-sm text-stone-500">
                <p>Todavía no hay reportes. El más rápido es el reporte semanal: sale de tus propios números y no cuesta nada.</p>
                <button className="btn-dark" onClick={() => navigate(`/site/${siteId}/flujos`)}>
                  Ir a Flujos
                </button>
              </div>
            )}
            {!lista && <div className="h-24 animate-pulse bg-stone-50" />}
          </div>
        </>
      )}

      {reporteId && error && <div className="card p-6 text-sm text-red-600">{error}</div>}
      {reporteId && rep && (
        <article className="space-y-8">
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-stone-500">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[rep.tipo]}`}>{NOMBRE[rep.tipo]}</span>
              <span>Datos al {fecha(rep.fecha)}</span>
            </div>
            <h1 className="text-2xl font-semibold sm:text-3xl" style={{ textWrap: 'balance' }}>
              {rep.titulo}
            </h1>
            {rep.resumen && <p className="max-w-2xl text-[15px] leading-relaxed text-stone-600">{rep.resumen}</p>}
          </header>
          {rep.tipo === 'plan' && estados && <ResumenArticulos estados={estados} />}
          {rep.bloques.map((b, i) => (
            <BloqueVista key={i} b={b} estados={estados} esAdmin={esAdmin} marcar={marcar} />
          ))}
          {rep.fuentes && <footer className="border-t border-stone-100 pt-4 text-xs text-stone-500">Fuentes: {rep.fuentes}</footer>}
          {esAdmin && (
            <button className="text-xs text-red-600 underline" onClick={borrar}>
              Borrar este reporte
            </button>
          )}
        </article>
      )}
    </div>
  );
}

function Encabezado({ b }: { b: Bloque }) {
  if (!b.titulo && !b.texto) return null;
  return (
    <div className="space-y-1">
      {b.titulo && <h2 className="text-lg font-semibold">{b.titulo}</h2>}
      {b.texto && <p className="max-w-2xl text-sm leading-relaxed text-stone-600">{b.texto}</p>}
    </div>
  );
}
const Pie = ({ b }: { b: Bloque }) => (b.pie ? <p className="text-xs text-stone-500">{b.pie}</p> : null);

const TONO: Record<string, string> = { bien: 'text-emerald-700', mal: 'text-amber-700', nota: 'text-stone-500', alerta: 'text-amber-700' };

function BloqueVista({ b, estados, esAdmin, marcar }: { b: Bloque; estados?: Art[] | null; esAdmin?: boolean; marcar?: (n: number, c: Record<string, unknown>) => void }) {
  switch (b.tipo) {
    case 'texto':
      return (
        <section className={`space-y-1 ${b.tono === 'alerta' ? 'rounded-xl bg-amber-50 p-4' : b.tono === 'nota' ? 'rounded-xl bg-emerald-50/70 p-4' : b.tono === 'bien' ? 'rounded-xl bg-white p-5 ring-2 ring-emerald-200' : b.tono === 'mal' ? 'rounded-xl bg-red-50 p-4' : ''}`}>
          {b.titulo && <h2 className={b.tono ? 'font-semibold' : 'text-lg font-semibold'}>{b.titulo}</h2>}
          {b.texto && <p className="max-w-2xl whitespace-pre-line text-sm leading-relaxed text-stone-700">{b.texto}</p>}
          {b.pie && <p className="text-xs text-stone-500">{b.pie}</p>}
        </section>
      );
    case 'cifras':
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {b.items.map((it: any, i: number) => (
              <div key={i} className="card p-4">
                <div className="text-xs text-stone-500">{it.etiqueta}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{it.valor}</div>
                {it.detalle && <div className={`mt-0.5 text-xs ${TONO[it.tono] ?? 'text-stone-500'}`}>{it.detalle}</div>}
              </div>
            ))}
          </div>
          <Pie b={b} />
        </section>
      );
    case 'barras': {
      const max = Math.max(1, ...b.items.map((it: any) => it.valor));
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <div className="card space-y-2.5 p-5">
            {b.items.map((it: any, i: number) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_8rem]">
                <span className={`min-w-0 ${it.destacar ? 'font-semibold' : ''}`}>{it.etiqueta}</span>
                <span className="col-span-2 h-3 overflow-hidden rounded bg-stone-100 sm:col-span-1 sm:row-start-1 sm:col-start-2">
                  <span className={`block h-full ${it.destacar ? 'bg-emerald-600' : 'bg-stone-300'}`} style={{ width: `${(it.valor / max) * 100}%` }} />
                </span>
                <span className="row-start-1 text-right text-xs tabular-nums text-stone-500 sm:col-start-3">{it.detalle ?? n(it.valor)}</span>
              </div>
            ))}
          </div>
          <Pie b={b} />
        </section>
      );
    }
    case 'tabla':
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-100 text-left text-xs uppercase tracking-wide text-stone-500">
                  {b.columnas.map((c: string, i: number) => (
                    <th key={i} className={`whitespace-nowrap px-4 py-2.5 font-medium ${i ? 'text-right' : ''}`}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.filas.map((f: unknown[], i: number) => (
                  <tr key={i} className="border-b border-stone-50 last:border-0">
                    {f.map((c, j) => (
                      <td key={j} className={`px-4 py-2.5 ${j ? 'whitespace-nowrap text-right tabular-nums' : ''}`}>
                        {n(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pie b={b} />
        </section>
      );
    case 'calendario':
      return <Calendario b={b} />;
    case 'pasos':
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <ol className="space-y-2">
            {b.items.map((it: any, i: number) => (
              <li key={i} className="card grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 p-4 sm:grid-cols-[1.75rem_minmax(0,1fr)_auto]">
                <span className="text-lg font-semibold text-stone-400">{i + 1}</span>
                <div>
                  <div className="font-medium">{it.titulo}</div>
                  {it.texto && <p className="mt-0.5 text-sm text-stone-600">{it.texto}</p>}
                </div>
                {it.estado && <Estado e={it.estado} />}
              </li>
            ))}
          </ol>
        </section>
      );
    case 'herramientas':
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <div className="grid gap-3 sm:grid-cols-2">
            {b.items.map((it: any, i: number) => (
              <div key={i} className="card space-y-2 p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold">{it.nombre}</div>
                  {it.estado && <Estado e={it.estado} />}
                </div>
                {it.problema && <p className="text-sm text-stone-600">{it.problema}</p>}
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                  {it.busqueda && (
                    <>
                      <dt className="text-stone-500">Búsqueda</dt>
                      <dd>
                        «{it.busqueda}»{it.volumen != null && <span className="text-stone-500"> · {n(it.volumen)} al mes</span>}
                      </dd>
                    </>
                  )}
                  {it.url && (
                    <>
                      <dt className="text-stone-500">Página</dt>
                      <dd className="truncate font-mono text-xs leading-5">{it.url}</dd>
                    </>
                  )}
                  {it.captura && (
                    <>
                      <dt className="text-stone-500">Captura</dt>
                      <dd>{it.captura}</dd>
                    </>
                  )}
                </dl>
                {it.porQue && <p className="text-xs leading-relaxed text-stone-500">{it.porQue}</p>}
              </div>
            ))}
          </div>
        </section>
      );
    case 'articulos': {
      const conClics = b.items.some((it: any) => it.clicsMax != null || it.clicsEsperados != null);
      const suma = (k: string) => b.items.reduce((t: number, it: any) => t + (typeof it[k] === 'number' ? it[k] : 0), 0);
      const pct = (x: unknown) => (typeof x === 'number' ? ` (${(x * 100).toLocaleString('es-MX', { maximumFractionDigits: 2 })}%)` : '');
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-100 text-left text-xs uppercase tracking-wide text-stone-500">
                  <th className="px-3 py-2.5 font-medium">#</th>
                  {estados && <th className="px-3 py-2.5 font-medium">Estado</th>}
                  <th className="px-3 py-2.5 font-medium">Artículo</th>
                  <th className="px-3 py-2.5 font-medium">Ángulo</th>
                  <th className="px-3 py-2.5 text-right font-medium">Búsquedas al mes</th>
                  <th className="px-3 py-2.5 text-right font-medium">Dificultad</th>
                  {conClics && <th className="px-3 py-2.5 text-right font-medium">Clics al mes si queda top 3{pct(b.ctrMax)}</th>}
                  {conClics && <th className="px-3 py-2.5 text-right font-medium">Clics al mes con tu CTR{pct(b.ctrEsperado)}</th>}
                  <th className="px-3 py-2.5 font-medium">Lleva a</th>
                  <th className="px-3 py-2.5 font-medium">Cuándo</th>
                </tr>
              </thead>
              <tbody>
                {b.items.map((it: any, i: number) => (
                  <tr key={i} className="border-b border-stone-50 align-top last:border-0">
                    <td className="px-3 py-2.5 tabular-nums text-stone-400">{it.n}</td>
                    {estados && (
                      <td className="px-3 py-2.5">
                        <EstadoArticulo a={estados.find((x) => x.n === it.n)} esAdmin={!!esAdmin} marcar={marcar} />
                      </td>
                    )}
                    <td className="min-w-[16rem] px-3 py-2.5">
                      <div className="font-medium">
                        {it.formato === 'video' && <span className="mr-1.5 rounded bg-red-50 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-red-700">Video</span>}
                        {it.titulo}
                      </div>
                      {it.busqueda && (
                        <div className="text-xs text-stone-500">
                          «{it.busqueda}»{it.iaArriba && ' · Google responde con IA arriba'}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-stone-600">{it.angulo}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{it.volumen != null ? n(it.volumen) : '—'}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{it.dificultad != null ? it.dificultad : '—'}</td>
                    {conClics && <td className="px-3 py-2.5 text-right tabular-nums">{it.clicsMax != null ? n(it.clicsMax) : '—'}</td>}
                    {conClics && <td className="px-3 py-2.5 text-right tabular-nums">{it.clicsEsperados != null ? n(it.clicsEsperados) : '—'}</td>}
                    <td className="whitespace-nowrap px-3 py-2.5">{it.herramienta}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-stone-500">{it.semana}</td>
                  </tr>
                ))}
              </tbody>
              {conClics && (
                <tfoot>
                  <tr className="border-t border-stone-200 font-semibold">
                    <td className="px-3 py-2.5" colSpan={estados ? 4 : 3}>
                      Si se hacen los {b.items.length}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{n(suma('volumen'))}</td>
                    <td />
                    <td className="px-3 py-2.5 text-right tabular-nums">{n(suma('clicsMax'))}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{n(suma('clicsEsperados'))}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <Pie b={b} />
        </section>
      );
    }
    case 'objetivo':
      return (
        <section className="space-y-2 rounded-xl bg-emerald-50/70 p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-emerald-800">
            Objetivo SMART · {b.estado === 'aprobado' ? 'aprobado' : 'borrador por aprobar'}
          </div>
          {b.titulo && <h2 className="text-lg font-semibold">{b.titulo}</h2>}
          <ul className="list-disc space-y-1 pl-5 text-sm text-stone-700">
            {b.items.map((x: string, i: number) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
      );
    default:
      return null;
  }
}

function Estado({ e }: { e: string }) {
  const m: Record<string, [string, string]> = {
    hecho: ['Hecho', 'bg-emerald-50 text-emerald-700'],
    espera: ['Espera tu sí', 'bg-amber-50 text-amber-700'],
    despues: ['Después', 'bg-stone-100 text-stone-600'],
    existe: ['Ya existe', 'bg-stone-100 text-stone-600'],
    mejorar: ['Mejorar', 'bg-amber-50 text-amber-700'],
    nueva: ['Nueva', 'bg-emerald-50 text-emerald-700'],
  };
  const [t, c] = m[e] ?? [e, 'bg-stone-100 text-stone-600'];
  return <span className={`h-fit shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{t}</span>;
}

const ESTADO_ART: Record<EstadoArt, [string, string]> = {
  por_escribir: ['Por escribir', 'bg-stone-100 text-stone-600'],
  borrador: ['Por aprobar', 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'],
  cambios: ['Cambios pedidos', 'bg-orange-50 text-orange-700'],
  aprobado: ['Aprobado', 'bg-sky-50 text-sky-700'],
  publicado: ['Publicado', 'bg-emerald-50 text-emerald-700'],
  descartado: ['Descartado', 'bg-stone-100 text-stone-400 line-through'],
};

/** How the plan is going, on top of the report: what waits for Gabriel first. */
function ResumenArticulos({ estados }: { estados: Art[] }) {
  const cuenta = (e: EstadoArt) => estados.filter((a) => a.estado === e).length;
  const porAprobar = estados.filter((a) => a.estado === 'borrador' || a.estado === 'cambios');
  return (
    <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {(['borrador', 'cambios', 'aprobado', 'publicado', 'por_escribir'] as EstadoArt[]).map((e) => (
          <div key={e}>
            <span className="text-2xl font-semibold tabular-nums">{cuenta(e)}</span> <span className="text-stone-500">{ESTADO_ART[e][0].toLowerCase()}</span>
          </div>
        ))}
      </div>
      {porAprobar.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {porAprobar.map((a) => (
            <li key={a.n}>
              <span className="font-medium">#{a.n} {a.titulo}</span>
              {' · '}
              <LigaBorrador a={a} className="text-[#c2603f] underline">
                leer el borrador
              </LigaBorrador>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">Nada espera tu sí. El agente deja aquí cada artículo como «por aprobar», con la liga para leerlo, y solo publica lo que apruebas.</p>
      )}
    </section>
  );
}


/** Where a draft is read: inside Minilytics («Por aprobar») when its text lives here, else its outside doc. */
function LigaBorrador({ a, children, className }: { a: Art; children: React.ReactNode; className: string }) {
  const sid = window.location.pathname.split('/')[2];
  if (a.tiene_contenido && a.reporte_id)
    return (
      <button className={className} onClick={() => navigate(`/site/${sid}/por-aprobar/${a.reporte_id}/${a.n}`)}>
        {children}
      </button>
    );
  if (a.doc_url)
    return (
      <a className={className} href={a.doc_url} target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  return null;
}

function EstadoArticulo({ a, esAdmin, marcar }: { a?: Art; esAdmin: boolean; marcar?: (n: number, c: Record<string, unknown>) => void }) {
  if (!a) return null;
  const [t, c] = ESTADO_ART[a.estado];
  const publicar = () => {
    const url = window.prompt('¿En qué URL quedó publicado?', a.url ?? 'https://');
    if (url) marcar?.(a.n, { estado: 'publicado', url });
  };
  return (
    <div className="flex min-w-[8.5rem] flex-col items-start gap-1">
      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{t}</span>
      {a.estado !== 'publicado' && (
        <LigaBorrador a={a} className="text-xs text-[#c2603f] underline">
          Leer borrador
        </LigaBorrador>
      )}
      {a.url && a.estado === 'publicado' && (
        <a className="text-xs text-emerald-700 underline" href={a.url} target="_blank" rel="noreferrer">
          Ver publicado
        </a>
      )}
      {esAdmin && marcar && (
        <div className="flex flex-wrap gap-x-2 text-xs">
          {a.estado === 'borrador' && (
            <button className="font-medium text-emerald-700 hover:underline" onClick={() => marcar(a.n, { estado: 'aprobado' })}>
              Aprobar
            </button>
          )}
          {a.estado !== 'publicado' && a.estado !== 'descartado' && (
            <button className="text-stone-500 hover:underline" onClick={() => marcar(a.n, { estado: 'descartado' })}>
              Descartar
            </button>
          )}
          {a.estado !== 'publicado' && a.estado !== 'descartado' && (
            <button className="text-stone-500 hover:underline" onClick={publicar}>
              Ya lo subí
            </button>
          )}
          {(a.estado === 'descartado' || a.estado === 'aprobado') && (
            <button className="text-stone-500 hover:underline" onClick={() => marcar(a.n, { estado: a.doc_url || a.tiene_contenido ? 'borrador' : 'por_escribir' })}>
              Regresar
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const COLOR_EVENTO: Record<string, string> = {
  reporte: 'bg-violet-50 text-violet-800',
  jugada: 'bg-emerald-50 text-emerald-800',
  articulo: 'bg-sky-50 text-sky-800',
  medicion: 'bg-amber-50 text-amber-900',
};
const NOMBRE_EVENTO: Record<string, string> = { reporte: 'Reporte', jugada: 'Jugada', articulo: 'Artículo', medicion: 'Medición' };

/** A month grid (Monday first): each day with its moves, articles, weekly report and measurements. */
function Calendario({ b }: { b: Bloque }) {
  const items = (b.items ?? []) as Array<{ dia: string; titulo: string; tipo: string; detalle?: string }>;
  const mes: string = b.mes ?? items[0]?.dia.slice(0, 7) ?? new Date().toISOString().slice(0, 7);
  const [y, m] = mes.split('-').map(Number);
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const hueco = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Monday = 0
  const celdas: (number | null)[] = [...Array(hueco).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
  while (celdas.length % 7) celdas.push(null);
  const de = (d: number) => items.filter((x) => Number(x.dia.slice(8, 10)) === d);
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <section className="space-y-3">
      <Encabezado b={b} />
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.keys(NOMBRE_EVENTO).map((t) => (
          <span key={t} className={`rounded-full px-2 py-0.5 ${COLOR_EVENTO[t]}`}>
            {NOMBRE_EVENTO[t]}
          </span>
        ))}
      </div>
      {/* Phones: a list by day. Wider screens: the month grid. */}
      <ol className="card divide-y divide-stone-100 sm:hidden">
        {items.map((x, i) => (
          <li key={i} className="flex gap-3 px-4 py-2.5 text-sm">
            <span className="w-14 shrink-0 tabular-nums text-stone-500">{new Date(x.dia + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span>
            <span className={`h-fit shrink-0 rounded px-1.5 text-xs ${COLOR_EVENTO[x.tipo] ?? ''}`}>{NOMBRE_EVENTO[x.tipo] ?? x.tipo}</span>
            <span className="min-w-0">{x.titulo}</span>
          </li>
        ))}
      </ol>
      <div className="card hidden overflow-hidden sm:block">
        <div className="grid grid-cols-7 border-b border-stone-100 bg-stone-50 text-center text-xs font-medium text-stone-500">
          {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {celdas.map((d, i) => {
            const dia = d ? `${mes}-${String(d).padStart(2, '0')}` : '';
            return (
              <div key={i} className={`min-h-[6.5rem] border-b border-r border-stone-100 p-1.5 [&:nth-child(7n)]:border-r-0 ${d ? '' : 'bg-stone-50/60'}`}>
                {d && <div className={`mb-1 text-xs tabular-nums ${dia === hoy ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink text-white' : 'text-stone-400'}`}>{d}</div>}
                <div className="space-y-1">
                  {d &&
                    de(d).map((x, j) => (
                      <div key={j} title={x.detalle ? `${x.titulo} · ${x.detalle}` : x.titulo} className={`line-clamp-3 rounded px-1.5 py-1 text-[11px] leading-tight ${COLOR_EVENTO[x.tipo] ?? 'bg-stone-100'}`}>
                        {x.titulo}
                      </div>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <Pie b={b} />
    </section>
  );
}
