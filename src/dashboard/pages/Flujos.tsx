import { useState } from 'react';
import { navigate } from '../App';
import { api, type Site } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useEsAdmin } from '../lib/yo';

type Cadencia = 'semana' | 'mes' | 'cuando';
interface Muestra {
  busqueda: string | null;
  pagina: string | null;
  clicsExtra: number;
  /** 3 = page that sells, 2 = ideal customer's topic, 1 = neutral, 0 = never buys here. */
  nivel?: number;
  que: string;
}
interface FlujoVista {
  id: string;
  cadencia: Cadencia;
  titulo: string;
  que: string;
  costo: string;
  /** Why a flujo that costs won't run for this client: «SEO apagado» or «Faltan créditos». */
  bloqueo?: string | null;
  pasos: string[];
  corre: 'reporte' | 'agente';
  lista?: string;
  cuenta: number | null;
  clicsPosibles: number | null;
  muestra: Muestra[] | null;
  ultimo: { id: string; titulo: string; fecha: string } | null;
  /** Already run this week or month: one report per period. */
  hecho: boolean | null;
}
interface Catalogo {
  sitio: { id: string; dominio: string; seoActivo?: boolean; starterActivo?: boolean };
  siguiente: string;
  searchConsole: string | null;
  periodo: { desde: string; hasta: string } | null;
  cambios: { enMedicion: number; medidos: number };
  flujos: FlujoVista[];
}

/** Free in green; the ones that spend credits in amber, so nobody runs them by accident. */
const tonoCosto = (costo: string) => (costo === 'Gratis' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800');

const GRUPOS: { cadencia: Cadencia; titulo: string; texto: string }[] = [
  { cadencia: 'semana', titulo: 'Cada semana', texto: 'n8n lo corre los miércoles (Search Console tarda 3 días en tener la semana completa). Uno por semana.' },
  { cadencia: 'mes', titulo: 'Cada mes', texto: 'n8n los corre el día 1 (plan y calendario) y el día 2 (salud del sitio y competencia). Uno por mes: para rehacerlo, borra el que ya está.' },
  { cadencia: 'cuando', titulo: 'Páginas que ya tienes', texto: 'Listas de trabajo sacadas de Search Console. Las hace el agente: copia el prompt.' },
];

const fecha = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
const n = (v: number) => v.toLocaleString('es-MX');

/** The prompt that hands one flujo to Claude Code (or any agent), with the site and the steps. */
function prompt(f: FlujoVista, c: Catalogo, origen: string) {
  const lista = f.muestra?.length
    ? `\nLo que Minilytics ve hoy (${f.cuenta} en total, últimos 28 días):\n${f.muestra.map((m, i) => `${i + 1}. ${m.que} (hasta ${m.clicsExtra} clics más)`).join('\n')}\n`
    : '';
  const como =
    f.corre === 'reporte'
      ? `Córrelo con POST ${origen}/api/v1/flujos/${f.id}/correr y lee el reporte que devuelve.`
      : `La lista completa: GET ${origen}/api/v1/seo/oportunidades (sección ${f.lista}). Cada cambio que hagas, regístralo con POST ${origen}/api/v1/seo/cambios {url, que, busqueda, tipo: "${f.lista}"} para que se mida solo a los 28 días. Si algo no aplica, descártalo con POST ${origen}/api/v1/seo/oportunidades/descartar {tipo, clave, nota}.`;
  return `Flujo de Minilytics: «${f.titulo}» para ${c.sitio.dominio}.

${f.que}

Pasos:
${f.pasos.map((p, i) => `${i + 1}. ${p}`).join('\n')}
${lista}
API: ${origen}, con la llave de agentes (mla_) en Authorization: Bearer y el sitio en el encabezado x-sitio: ${c.sitio.id}. ${como}

Antes de empezar pregúntame qué producto o página importa más este mes, si no lo sé ya. No publiques nada sin mi sí.`;
}

/**
 * Flujos: the SEO jobs of a site, by how often they run (INT-2284). The weekly report and the monthly
 * plan and calendar are built by the server and saved to Reportes (n8n runs them on schedule); the
 * lists of pages to work on go to the agent with their prompt. Every card says what it costs and what
 * it would work on, before anything runs.
 */
export function Flujos({ siteId }: { siteId: string }) {
  const esAdmin = useEsAdmin();
  const { data: sites } = useApi<Site[]>('/api/sites');
  const site = sites?.find((s) => s.id === siteId);
  const [recarga, setRecarga] = useState(0);
  const { data: c, error } = useApi<Catalogo>(`/api/sites/${siteId}/flujos`, recarga);
  const [corriendo, setCorriendo] = useState<string | null>(null);
  const [fallo, setFallo] = useState<{ id: string; texto: string } | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);

  async function correr(f: FlujoVista) {
    setCorriendo(f.id);
    setFallo(null);
    try {
      const r = await api<{ id: string }>(`/api/sites/${siteId}/flujos/${f.id}/correr`, { method: 'POST' });
      navigate(`/site/${siteId}/seo/reportes/${r.id}`);
    } catch (e) {
      setFallo({ id: f.id, texto: (e as Error).message });
      setRecarga((x) => x + 1);
    } finally {
      setCorriendo(null);
    }
  }

  function copiar(f: FlujoVista) {
    if (!c) return;
    navigator.clipboard.writeText(prompt(f, c, window.location.origin)).then(() => {
      setCopiado(f.id);
      setTimeout(() => setCopiado(null), 2000);
    });
  }

  const siguiente = c?.flujos.find((f) => f.id === c.siguiente);
  const conTrabajo = c?.flujos.filter((f) => (f.cuenta ?? 0) > 0).length ?? 0;

  function Acciones({ f, grande }: { f: FlujoVista; grande?: boolean }) {
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {f.corre === 'reporte' && esAdmin && !f.hecho && (
          <button className={grande ? 'btn-dark' : 'btn'} disabled={corriendo !== null} onClick={() => correr(f)}>
            {corriendo === f.id ? 'Armando…' : 'Correr ahora'}
          </button>
        )}
        {f.ultimo && (
          <button className={f.hecho && grande ? 'btn-dark' : 'btn'} onClick={() => navigate(`/site/${siteId}/seo/reportes/${f.ultimo!.id}`)}>
            {f.hecho ? (f.cadencia === 'semana' ? 'Ver el de esta semana →' : 'Ver el de este mes →') : 'Ver el último →'}
          </button>
        )}
        {f.corre === 'agente' && (
          <button className={grande ? 'btn-dark' : 'btn'} onClick={() => copiar(f)}>
            {copiado === f.id ? '¡Copiado!' : 'Copiar prompt'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:py-12">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Flujos</h1>
          <div className="flex flex-wrap items-center gap-4">
            {c && esAdmin && (
              <label
                className="flex items-center gap-2 text-sm text-stone-600"
                title="Apagado, en este sitio no corre nada que cueste: salud del sitio, competencia, investigación, visibilidad en IA ni agentes. n8n también se lo salta."
              >
                <input
                  type="checkbox"
                  checked={c.sitio.seoActivo !== false}
                  onChange={async (e) => {
                    try {
                      await api(`/api/sites/${siteId}`, { method: 'PATCH', json: { seo_activo: e.target.checked } });
                    } catch (err) {
                      setFallo({ id: 'seo', texto: (err as Error).message });
                    }
                    setRecarga((x) => x + 1);
                  }}
                />
                SEO activo en este sitio
              </label>
            )}
            {c && esAdmin && (
              <label
                className="flex items-center gap-2 text-sm text-stone-600"
                title="AutoridadPro Starter: prendido, el conector de este sitio trae los 5 pasos de «Una llamada, una semana» y el análisis de posts a 2 USD en créditos."
              >
                <input
                  type="checkbox"
                  checked={!!c.sitio.starterActivo}
                  onChange={async (e) => {
                    try {
                      await api(`/api/sites/${siteId}`, { method: 'PATCH', json: { starter_activo: e.target.checked } });
                    } catch (err) {
                      setFallo({ id: 'starter', texto: (err as Error).message });
                    }
                    setRecarga((x) => x + 1);
                  }}
                />
                Starter activo
              </label>
            )}
          </div>
        </div>
        <p className="text-[15px] text-stone-600">
          {c ? (
            <>
              <strong className="font-semibold text-ink">{c.flujos.length}</strong> trabajos de SEO para {site?.name ?? c.sitio.dominio}
              {conTrabajo > 0 && (
                <>
                  {' · '}
                  <strong className="font-semibold text-ink">{conTrabajo}</strong> con trabajo pendiente
                </>
              )}
              . Todos usan tus propios datos de Search Console y Minilytics: no cuestan créditos.
            </>
          ) : (
            'Los trabajos de SEO del sitio: qué hacen, cada cuánto y sobre qué datos.'
          )}
        </p>
      </header>

      {error && <div className="card p-5 text-sm text-red-600">{error}</div>}
      {!c && !error && <div className="card h-40 animate-pulse bg-stone-50" />}

      {c?.searchConsole && (
        <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          <strong className="font-semibold">Sin Search Console no hay listas ni plan.</strong> {c.searchConsole}.{' '}
          {esAdmin && (
            <button className="underline" onClick={() => navigate(`/site/${siteId}/settings`)}>
              Ir a Ajustes
            </button>
          )}
        </div>
      )}

      {c && siguiente && (
        <section className="card flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[#c4573a]">
              <span className="h-2 w-2 rounded-full bg-[#e07b5f]" /> Lo que sigue
            </div>
            <h2 className="text-xl font-semibold">{siguiente.titulo}</h2>
            <p className="text-sm text-stone-600">{razon(siguiente, c)}</p>
          </div>
          <span className={`w-fit shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tonoCosto(siguiente.costo)}`}>{siguiente.costo}</span>
          <Acciones f={siguiente} grande />
        </section>
      )}
      {fallo && <div className="card border-red-200 p-4 text-sm text-red-700">{fallo.texto}</div>}

      {c &&
        GRUPOS.map((g) => (
          <section key={g.cadencia} className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-lg font-semibold">{g.titulo}</h2>
              <p className="text-sm text-stone-500">{g.texto}</p>
            </div>
            <div className={`grid gap-3 ${g.cadencia === 'semana' ? '' : 'md:grid-cols-2'}`}>
              {c.flujos
                .filter((f) => f.cadencia === g.cadencia)
                .map((f) => (
                  <article key={f.id} className="card flex flex-col gap-3 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-semibold">{f.titulo}</h3>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${f.bloqueo ? 'bg-red-50 text-red-700' : tonoCosto(f.costo)}`}>{f.bloqueo ?? f.costo}</span>
                    </div>
                    <p className="text-sm text-stone-600">{f.que}</p>
                    <Dato f={f} />
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button className="text-xs text-stone-500 underline decoration-stone-300 hover:text-ink" onClick={() => setAbierto(abierto === f.id ? null : f.id)}>
                        {abierto === f.id ? 'Ocultar pasos' : `Qué hace (${f.pasos.length} pasos)`}
                      </button>
                      <Acciones f={f} />
                    </div>
                    {abierto === f.id && (
                      <div className="space-y-3 border-t border-stone-100 pt-3">
                        <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-600">
                          {f.pasos.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ol>
                        {f.muestra && f.muestra.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium uppercase tracking-wide text-stone-500">Sobre qué trabajaría</div>
                            {f.muestra.map((m, i) => (
                              <div key={i} className="flex items-baseline justify-between gap-3 text-sm">
                                <span className="flex min-w-0 items-baseline gap-2">
                                  <span className="truncate">{m.busqueda ?? m.pagina}</span>
                                  {(m.nivel ?? 1) >= 2 && (
                                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">{m.nivel === 3 ? 'Página que vende' : 'Cliente ideal'}</span>
                                  )}
                                </span>
                                <span className="shrink-0 tabular-nums text-stone-500">+{n(m.clicsExtra)} clics</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {fallo?.id === f.id && <p className="text-sm text-red-700">{fallo.texto}</p>}
                  </article>
                ))}
            </div>
          </section>
        ))}

      {c && (
        <p className="text-xs text-stone-500">
          {c.periodo ? `Search Console del ${fecha(c.periodo.desde)} al ${fecha(c.periodo.hasta)} contra los 28 días anteriores. ` : ''}
          Cambios esperando su medición a 28 días: {c.cambios.enMedicion}. Ya medidos: {c.cambios.medidos}. Los clics posibles son un estimado con la curva del propio sitio, no una promesa.
        </p>
      )}
    </div>
  );
}

/** The live number of a card: how much work there is, or the latest report. */
function Dato({ f }: { f: FlujoVista }) {
  if (f.corre === 'agente') {
    if (f.cuenta === null) return <p className="text-sm text-stone-400">Sin datos de Search Console</p>;
    if (f.cuenta === 0) return <p className="text-sm text-stone-500">Nada pendiente ahora</p>;
    return (
      <p className="text-sm">
        <strong className="font-semibold tabular-nums">{n(f.cuenta)}</strong> {f.cuenta === 1 ? 'pendiente' : 'pendientes'}
        {f.clicsPosibles ? <span className="text-stone-500"> · hasta {n(f.clicsPosibles)} clics más</span> : null}
      </p>
    );
  }
  return f.ultimo ? (
    <p className="text-sm">
      <span className="text-stone-500">Último:</span> <strong className="font-semibold">{f.ultimo.titulo}</strong> <span className="text-stone-500">· {fecha(f.ultimo.fecha)}</span>
    </p>
  ) : (
    <p className="text-sm text-stone-500">Todavía no se ha corrido</p>
  );
}

/** Why this card is the one to do next, in one sentence. */
function razon(f: FlujoVista, c: Catalogo) {
  if (f.id === 'plan_mes') return c.searchConsole ? 'Este mes no tiene plan. Para armarlo hace falta Search Console.' : 'Este mes todavía no tiene plan: 8 jugadas sacadas de tus números, ordenadas por los clics que pueden dar.';
  if (f.id === 'reporte_semanal') return f.ultimo ? `El último reporte es del ${fecha(f.ultimo.fecha)}: ya pasó más de una semana.` : 'Nunca se ha corrido. Es gratis y tarda segundos.';
  if (f.cuenta) return `${n(f.cuenta)} pendientes con hasta ${n(f.clicsPosibles ?? 0)} clics más. ${f.que}`;
  return f.que;
}
