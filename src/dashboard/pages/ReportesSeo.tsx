import { navigate } from '../App';
import { api, type Site } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';
import { formatLocale } from '../lib/format';
import { useT, type TFn } from '../lib/i18n';

type Tipo = 'linea_base' | 'plan' | 'medicion' | 'semanal' | 'plan_mes' | 'calendario' | 'salud' | 'competencia';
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

const COLOR: Record<Tipo, string> = {
  linea_base: 'bg-stone-100 text-stone-700',
  plan: 'bg-emerald-50 text-emerald-700',
  medicion: 'bg-sky-50 text-sky-700',
  semanal: 'bg-violet-50 text-violet-700',
  plan_mes: 'bg-amber-50 text-amber-800',
  calendario: 'bg-orange-50 text-orange-700',
  salud: 'bg-rose-50 text-rose-700',
  competencia: 'bg-indigo-50 text-indigo-700',
};
// Dates and numbers follow the viewer's language (the I18nProvider keeps formatLocale in sync).
const fecha = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const n = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(formatLocale()) : String(v ?? ''));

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
  const t = useT();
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
    if (!rep || !window.confirm(t('rep.confirmDelete', { titulo: rep.titulo }))) return;
    await api(`/api/sites/${siteId}/seo/reportes/${rep.id}`, { method: 'DELETE' });
    navigate(`/site/${siteId}/seo/reportes`);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:py-12">
      {reporteId && (
        <button className="btn" onClick={() => navigate(`/site/${siteId}/seo/reportes`)}>
          ← {t('rep.backReports')}
        </button>
      )}

      {!reporteId && (
        <>
          <div>
            <h1 className="text-2xl font-semibold">{t('rep.title')}{site ? <span className="font-normal text-stone-400"> · {site.name}</span> : null}</h1>
            <p className="mt-1 text-sm text-stone-500">
              {t('rep.intro')}
            </p>
          </div>
          <div className="card divide-y divide-stone-100">
            {lista?.map((r) => (
              <button key={r.id} className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-stone-50" onClick={() => navigate(`/site/${siteId}/seo/reportes/${r.id}`)}>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[r.tipo]}`}>{t(`rep.type.${r.tipo}`)}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{r.titulo}</span>
                <span className="shrink-0 text-sm tabular-nums text-stone-500">{fecha(r.fecha)}</span>
              </button>
            ))}
            {lista && !lista.length && (
              <div className="space-y-3 p-8 text-center text-sm text-stone-500">
                <p>{t('rep.empty')}</p>
                <button className="btn-dark" onClick={() => navigate(`/site/${siteId}/flujos`)}>
                  {t('rep.goFlows')}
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
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[rep.tipo]}`}>{t(`rep.type.${rep.tipo}`)}</span>
              <span>{t('rep.dataAsOf', { fecha: fecha(rep.fecha) })}</span>
            </div>
            <h1 className="text-2xl font-semibold sm:text-3xl" style={{ textWrap: 'balance' }}>
              {rep.titulo}
            </h1>
            {rep.resumen && <p className="max-w-2xl text-[15px] leading-relaxed text-stone-600">{rep.resumen}</p>}
          </header>
          {rep.tipo === 'plan' && !!estados?.length && <ResumenArticulos estados={estados} t={t} />}
          {rep.bloques.map((b, i) => (
            <BloqueVista key={i} b={b} estados={estados} esAdmin={esAdmin} marcar={marcar} t={t} />
          ))}
          {rep.fuentes && <footer className="border-t border-stone-100 pt-4 text-xs text-stone-500">{t('rep.sources')} {rep.fuentes}</footer>}
          {esAdmin && (
            <button className="text-xs text-red-600 underline" onClick={borrar}>
              {t('rep.delete')}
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

function BloqueVista({ b, estados, esAdmin, marcar, t }: { b: Bloque; estados?: Art[] | null; esAdmin?: boolean; marcar?: (n: number, c: Record<string, unknown>) => void; t: TFn }) {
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
                {it.estado && <Estado e={it.estado} t={t} />}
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
                  {it.estado && <Estado e={it.estado} t={t} />}
                </div>
                {it.problema && <p className="text-sm text-stone-600">{it.problema}</p>}
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                  {it.busqueda && (
                    <>
                      <dt className="text-stone-500">{t('rep.search')}</dt>
                      <dd>
                        «{it.busqueda}»{it.volumen != null && <span className="text-stone-500"> · {t('rep.perMonth', { n: n(it.volumen) })}</span>}
                      </dd>
                    </>
                  )}
                  {it.url && (
                    <>
                      <dt className="text-stone-500">{t('rep.page')}</dt>
                      <dd className="truncate font-mono text-xs leading-5">{it.url}</dd>
                    </>
                  )}
                  {it.captura && (
                    <>
                      <dt className="text-stone-500">{t('rep.capture')}</dt>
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
      const pct = (x: unknown) => (typeof x === 'number' ? ` (${(x * 100).toLocaleString(formatLocale(), { maximumFractionDigits: 2 })}%)` : '');
      return (
        <section className="space-y-3">
          <Encabezado b={b} />
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-100 text-left text-xs uppercase tracking-wide text-stone-500">
                  <th className="px-3 py-2.5 font-medium">#</th>
                  {estados && <th className="px-3 py-2.5 font-medium">{t('rep.col.status')}</th>}
                  <th className="px-3 py-2.5 font-medium">{t('rep.col.article')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('rep.col.angle')}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t('rep.col.searches')}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t('rep.col.difficulty')}</th>
                  {conClics && <th className="px-3 py-2.5 text-right font-medium">{t('rep.col.clicksTop3')}{pct(b.ctrMax)}</th>}
                  {conClics && <th className="px-3 py-2.5 text-right font-medium">{t('rep.col.clicksCtr')}{pct(b.ctrEsperado)}</th>}
                  <th className="px-3 py-2.5 font-medium">{t('rep.col.leadsTo')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('rep.col.when')}</th>
                </tr>
              </thead>
              <tbody>
                {b.items.map((it: any, i: number) => (
                  <tr key={i} className="border-b border-stone-50 align-top last:border-0">
                    <td className="px-3 py-2.5 tabular-nums text-stone-400">{it.n}</td>
                    {estados && (
                      <td className="px-3 py-2.5">
                        <EstadoArticulo a={estados.find((x) => x.n === it.n)} esAdmin={!!esAdmin} marcar={marcar} t={t} />
                      </td>
                    )}
                    <td className="min-w-[16rem] px-3 py-2.5">
                      <div className="font-medium">
                        {it.formato === 'video' && <span className="mr-1.5 rounded bg-red-50 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-red-700">Video</span>}
                        {it.titulo}
                      </div>
                      {it.busqueda && (
                        <div className="text-xs text-stone-500">
                          «{it.busqueda}»{it.iaArriba && ` · ${t('rep.aiOnTop')}`}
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
                      {t('rep.ifAll', { n: b.items.length })}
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
            {t('rep.goal')} · {b.estado === 'aprobado' ? t('rep.goal.approved') : t('rep.goal.draft')}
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

const ESTADO_COLOR: Record<string, string> = {
  hecho: 'bg-emerald-50 text-emerald-700',
  espera: 'bg-amber-50 text-amber-700',
  despues: 'bg-stone-100 text-stone-600',
  existe: 'bg-stone-100 text-stone-600',
  mejorar: 'bg-amber-50 text-amber-700',
  nueva: 'bg-emerald-50 text-emerald-700',
};

function Estado({ e, t }: { e: string; t: TFn }) {
  const c = ESTADO_COLOR[e] ?? 'bg-stone-100 text-stone-600';
  const texto = ESTADO_COLOR[e] ? t(`rep.state.${e}`) : e;
  return <span className={`h-fit shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{texto}</span>;
}

/** Color of each article state; its name is the i18n key rep.art.<state>. */
const ESTADO_ART: Record<EstadoArt, string> = {
  por_escribir: 'bg-stone-100 text-stone-600',
  borrador: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  cambios: 'bg-orange-50 text-orange-700',
  aprobado: 'bg-sky-50 text-sky-700',
  publicado: 'bg-emerald-50 text-emerald-700',
  descartado: 'bg-stone-100 text-stone-400 line-through',
};

/** How the plan is going, on top of the report: what waits for Gabriel first. */
function ResumenArticulos({ estados, t }: { estados: Art[]; t: TFn }) {
  const cuenta = (e: EstadoArt) => estados.filter((a) => a.estado === e).length;
  const porAprobar = estados.filter((a) => a.estado === 'borrador' || a.estado === 'cambios');
  return (
    <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {(['borrador', 'cambios', 'aprobado', 'publicado', 'por_escribir'] as EstadoArt[]).map((e) => (
          <div key={e}>
            <span className="text-2xl font-semibold tabular-nums">{cuenta(e)}</span> <span className="text-stone-500">{t(`rep.art.${e}`).toLowerCase()}</span>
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
                {t('rep.readTheDraft')}
              </LigaBorrador>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">{t('rep.nothingWaiting')}</p>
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

function EstadoArticulo({ a, esAdmin, marcar, t }: { a?: Art; esAdmin: boolean; marcar?: (n: number, c: Record<string, unknown>) => void; t: TFn }) {
  if (!a) return null;
  const c = ESTADO_ART[a.estado];
  const publicar = () => {
    const url = window.prompt(t('rep.whichUrl'), a.url ?? 'https://');
    if (url) marcar?.(a.n, { estado: 'publicado', url });
  };
  return (
    <div className="flex min-w-[8.5rem] flex-col items-start gap-1">
      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{t(`rep.art.${a.estado}`)}</span>
      {a.estado !== 'publicado' && (
        <LigaBorrador a={a} className="text-xs text-[#c2603f] underline">
          {t('rep.readDraft')}
        </LigaBorrador>
      )}
      {a.url && a.estado === 'publicado' && (
        <a className="text-xs text-emerald-700 underline" href={a.url} target="_blank" rel="noreferrer">
          {t('rep.viewPublished')}
        </a>
      )}
      {esAdmin && marcar && (
        <div className="flex flex-wrap gap-x-2 text-xs">
          {a.estado === 'borrador' && (
            <button className="font-medium text-emerald-700 hover:underline" onClick={() => marcar(a.n, { estado: 'aprobado' })}>
              {t('rep.approve')}
            </button>
          )}
          {a.estado !== 'publicado' && a.estado !== 'descartado' && (
            <button className="text-stone-500 hover:underline" onClick={() => marcar(a.n, { estado: 'descartado' })}>
              {t('rep.discard')}
            </button>
          )}
          {a.estado !== 'publicado' && a.estado !== 'descartado' && (
            <button className="text-stone-500 hover:underline" onClick={publicar}>
              {t('rep.uploaded')}
            </button>
          )}
          {(a.estado === 'descartado' || a.estado === 'aprobado') && (
            <button className="text-stone-500 hover:underline" onClick={() => marcar(a.n, { estado: a.doc_url || a.tiene_contenido ? 'borrador' : 'por_escribir' })}>
              {t('rep.undo')}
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
