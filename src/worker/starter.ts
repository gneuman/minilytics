/**
 * AutoridadPro Starter (GRO-1199): «Una llamada, una semana» por este conector. Un sitio con Starter prendido ve
 * la puerta y los 5 pasos como prompts (skills/starter/*.md) y tres herramientas para el análisis de la búsqueda de
 * un post o artículo, lo único que cuesta créditos.
 *
 * Precio (Gabriel, 2026-12-14): cada análisis de post cuesta 2 USD fijos en créditos, siempre prepagado y con el
 * precio dicho antes de correr. Quien trae su propia llave de DataForSEO no paga créditos; un sitio propio o con el
 * SEO incluido tampoco. Si DataForSEO falla después de cobrar, se devuelve.
 */
import type { Env, Site } from './env';
import { randomId } from './lib/crypto';
import { clavesDe, credenciales, recoger, serp, TTL, volumen, type Owner, type Serp, type Volumen } from './lib/dataforseo';
import { moverCreditos, saldoCreditos, SEO_APAGADO, seoActivo } from './creditos';
import { cacheGet, cacheSet } from './seo';

export const PRECIO_ANALISIS_USD = 2;
export const STARTER_APAGADO =
  'AutoridadPro Starter is switched off for this site. The agency turns it on in Minilytics → Flujos («Starter activo»).';

const COTIZACION = 'starter:cotizacion:';
const ANALISIS = 'starter:analisis:';
export const VIGENCIA_MS = 15 * 60_000;

export class StarterError extends Error {}

export const starterActivo = (site: Pick<Site, 'starter_activo'>) => !!site.starter_activo;

/**
 * Gives an analysis's charge back at most once: the INSERT only happens if no refund with that ref exists yet,
 * in one statement, so two reads at the same time can't both refund.
 */
async function devolverUnaVez(env: Env, clientId: string, monto: number, concepto: string, ref: string) {
  await env.DB.prepare(
    'INSERT INTO creditos (id, client_id, ts, monto_usd, concepto, ref) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM creditos WHERE ref = ? AND monto_usd > 0)',
  )
    .bind(randomId(10), clientId, Date.now(), Math.round(monto * 100) / 100, concepto.slice(0, 200), ref, ref)
    .run();
}

const limpiar = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** Who pays and how much, for one analysis on this site. Pure on its inputs, so it is shown before running. */
export function precioAnalisis(o: { cliente: boolean; incluido: boolean; byok: boolean }) {
  const precio = o.cliente && !o.incluido && !o.byok ? PRECIO_ANALISIS_USD : 0;
  const motivo = !o.cliente ? 'propio' : o.incluido ? 'incluido' : o.byok ? 'llave_propia' : 'creditos';
  return { precio, motivo } as const;
}

async function quienPaga(env: Env, site: Site) {
  const clientId = site.client_id ?? null;
  if (!clientId) return { clientId, owner: 'admin' as Owner, ...precioAnalisis({ cliente: false, incluido: false, byok: false }), saldo: null as number | null };
  const owner: Owner = `client:${clientId}`;
  const c = await env.DB.prepare('SELECT seo_incluido FROM clients WHERE id = ?').bind(clientId).first<{ seo_incluido: number }>();
  const byok = (await credenciales(env, owner))?.origen === 'cliente';
  return { clientId, owner, ...precioAnalisis({ cliente: true, incluido: !!c?.seo_incluido, byok }), saldo: await saldoCreditos(env, clientId) };
}

/** What one analysis would cost and whether it can run, without spending anything. */
export async function cotizar(env: Env, site: Site, busquedaCruda: unknown) {
  if (!starterActivo(site)) throw new StarterError(STARTER_APAGADO);
  const busqueda = limpiar(busquedaCruda, 120);
  if (!busqueda) throw new StarterError('"search" is required: the search the post or article wants to win, e.g. "cómo cotizar una mudanza".');
  const q = await quienPaga(env, site);
  const seo = await seoActivo(env, site.id);
  const alcanza = seo && (q.precio === 0 || (q.saldo ?? 0) >= q.precio);
  const notes = !seo
    ? 'SEO is switched off for this site, so nothing that costs can run. The agency turns it on in Minilytics → Flujos.'
    : q.precio === 0
      ? q.motivo === 'llave_propia'
        ? 'No charge in credits: it runs on the owner\'s own DataForSEO key.'
        : 'No charge for this site (own site or included in the plan).'
      : alcanza
        ? `Costs ${q.precio} USD in credits, fixed, taken before it runs. Balance: ${q.saldo} USD.`
        : `Not enough credits: it costs ${q.precio} USD and the balance is ${q.saldo} USD. Ask the agency to add credits.`;
  return {
    search: busqueda,
    price_usd: q.precio,
    credits_balance_usd: q.saldo,
    covered: alcanza,
    includes: 'Monthly Google searches in Mexico for this search, the top 10 results (who you compete with), the questions people also ask, and whether Google shows an AI answer or videos on top.',
    notes,
  };
}

/** Gives a quote an id (valid 15 minutes, one use) when it can run. */
export async function emitirCotizacion(env: Env, site: Site, busqueda: unknown) {
  const q = await cotizar(env, site, busqueda);
  if (!q.covered) return { quote_id: null, ...q };
  const id = randomId(9);
  await cacheSet(env.DB, COTIZACION + id, { site: site.id, precio: q.price_usd, busqueda: q.search });
  return { quote_id: id, quote_expires_at: new Date(Date.now() + VIGENCIA_MS).toISOString(), ...q };
}

/** Takes a quote once: it's deleted as it's read, so two calls can't spend the same yes. */
async function usarCotizacion(env: Env, id: string): Promise<{ site: string; precio: number; busqueda: string } | null> {
  const r = await env.DB.prepare('DELETE FROM seo_cache WHERE key = ? RETURNING value, fetched_at').bind(COTIZACION + id).first<{ value: string; fetched_at: number }>();
  if (!r || Date.now() - r.fetched_at > VIGENCIA_MS) return null;
  try {
    return JSON.parse(r.value);
  } catch {
    return null;
  }
}

interface Registro {
  site: string;
  busqueda: string;
  owner: Owner;
  cobrado: number;
  creado: number;
  clientId?: string | null;
  /** DataForSEO dropped it: the credits were given back and nothing is asked again. */
  fallo?: string;
  vencido?: boolean;
  serp?: Serp;
  volumen?: Volumen | null;
}

/** Runs the analysis the person agreed to: charges first, asks DataForSEO, refunds if DataForSEO fails. */
export async function correrAnalisis(env: Env, site: Site, quoteId: unknown, fetcher?: typeof fetch) {
  if (!starterActivo(site)) throw new StarterError(STARTER_APAGADO);
  const id = limpiar(quoteId, 40);
  if (!id) throw new StarterError('"quote_id" is required: call quote_post_analysis, tell the person the price and use its quote_id once they agree. Nothing was charged.');
  const cot = await usarCotizacion(env, id);
  if (!cot || cot.site !== site.id) throw new StarterError('That quote does not exist, expired (15 minutes) or was already used. Quote again and confirm the price. Nothing was charged.');
  if (!(await seoActivo(env, site.id))) throw new StarterError(`${SEO_APAGADO}. Nothing was charged.`);
  const q = await quienPaga(env, site);
  if (q.precio > cot.precio) throw new StarterError(`The price is now ${q.precio} USD, more than the ${cot.precio} USD quoted. Quote again. Nothing was charged.`);
  if (q.precio > 0 && (q.saldo ?? 0) < q.precio) throw new StarterError(`Not enough credits: it costs ${q.precio} USD and the balance is ${q.saldo} USD. Nothing was charged.`);

  const analisisId = randomId(10);
  if (q.precio > 0) await moverCreditos(env, q.clientId!, -q.precio, `Starter: análisis de «${cot.busqueda}»`, `starter:${analisisId}`);
  const reg: Registro = { site: site.id, busqueda: cot.busqueda, owner: q.owner, cobrado: q.precio, creado: Date.now(), clientId: q.clientId };
  try {
    await completar(env, reg, fetcher);
  } catch (e) {
    if (q.precio > 0) await devolverUnaVez(env, q.clientId!, q.precio, `Starter: devolución, falló «${cot.busqueda}»`, `starter:${analisisId}`);
    throw new StarterError(`${(e as Error).message}. The credits were given back.`);
  }
  await cacheSet(env.DB, ANALISIS + analisisId, reg);
  return forma(analisisId, reg, q.clientId ? await saldoCreditos(env, q.clientId) : null);
}

/** Reads an analysis already paid for. Free: what was queued is collected, never asked for again. */
export async function leerAnalisis(env: Env, site: Site, idCrudo: unknown, fetcher?: typeof fetch) {
  const id = limpiar(idCrudo, 40);
  const r = id ? await env.DB.prepare('SELECT value FROM seo_cache WHERE key = ?').bind(ANALISIS + id).first<{ value: string }>() : null;
  const reg = r ? (JSON.parse(r.value) as Registro) : null;
  if (!reg || reg.site !== site.id) throw new StarterError('That analysis does not exist for this site. Use the analysis_id that run_post_analysis returned.');
  if (!reg.fallo && (!reg.serp || reg.volumen === undefined)) {
    await recoger(env, { fetcher, limite: 10 });
    await leerLoPagado(env, reg, id);
    await cacheSet(env.DB, ANALISIS + id, reg);
  }
  return forma(id, reg, null);
}

/**
 * Fills what came back, reading only the cache: it never posts to DataForSEO again, so reading is always free.
 * If a queued task was dropped, the analysis fails and the credits come back, once.
 */
async function leerLoPagado(env: Env, reg: Registro, id: string) {
  const claves = clavesDe(reg.busqueda, 10);
  // The queue is read BEFORE the cache: if the cron collects it in between, the cache already has it.
  const estado = async (clave: string) =>
    (await env.DB.prepare('SELECT estado FROM dfs_tareas WHERE clave = ? ORDER BY creada DESC LIMIT 1').bind(clave).first<{ estado: string }>())?.estado ?? null;
  let perdido = false;
  let vencido = false;
  const revisar = async <T>(clave: string, ttl: number, poner: (v: T) => void) => {
    const e = await estado(clave);
    const v = await cacheGet<T>(env.DB, clave, ttl);
    if (v) return poner(v);
    if (e === 'pendiente') return;
    if (e === 'lista') vencido = true; // came back and was paid, but the saved copy expired
    else perdido = true; // DataForSEO dropped it (error) or it never got queued
  };
  if (!reg.serp) await revisar<Serp>(claves.serp, TTL.serp, (v) => (reg.serp = v));
  if (reg.volumen === undefined) await revisar<Volumen>(claves.volumen, TTL.volumen, (v) => (reg.volumen = v));
  if (perdido) {
    reg.fallo = 'DataForSEO did not return this analysis.';
    if (reg.cobrado > 0 && reg.clientId) await devolverUnaVez(env, reg.clientId, reg.cobrado, `Starter: devolución, DataForSEO no regresó «${reg.busqueda}»`, `starter:${id}`);
  } else if (vencido) {
    reg.fallo = 'This analysis came back but its saved copy expired (searches 30 days, results 7 days); it was paid, so nothing is given back.';
    reg.cobrado = 0; // so the note doesn't promise a refund
    reg.vencido = true;
  }
}

/** Fills what's ready. A search already in the queue is not posted again, so this never pays twice. */
async function completar(env: Env, reg: Registro, fetcher?: typeof fetch) {
  const quien = `starter:${reg.site}`;
  if (!reg.serp) {
    const s = await serp(env, reg.busqueda, { quien, profundidad: 10, owner: reg.owner, fetcher });
    if (!('pendiente' in s)) reg.serp = s;
  }
  if (reg.volumen === undefined) {
    const v = await volumen(env, [reg.busqueda], { quien, owner: reg.owner, fetcher });
    if (!v.pendientes.length) reg.volumen = v.palabras[0] ?? null;
  }
}

function forma(id: string, reg: Registro, saldo: number | null) {
  const listo = !!reg.serp && reg.volumen !== undefined;
  return {
    analysis_id: id,
    search: reg.busqueda,
    charged_usd: reg.cobrado,
    ...(saldo !== null ? { credits_left_usd: saldo } : {}),
    ready: listo,
    ...(reg.fallo ? { failed: true } : {}),
    notes: reg.fallo
      ? reg.vencido
        ? `${reg.fallo} Quote again to get a fresh one.`
        : `${reg.fallo} Any credits charged were given back. Quote again to retry.`
      : listo
      ? 'Use it to pick the title, answer the questions people ask and beat what ranks on top, always with the owner\'s own words from the calls.'
      : 'Queued at DataForSEO (the cheapest way). It is usually ready in 5 to 45 minutes: call get_post_analysis with this analysis_id later. It is free.',
    monthly_searches: reg.volumen === undefined ? null : (reg.volumen?.volumen ?? null),
    top_results: reg.serp?.organicos ?? null,
    people_also_ask: reg.serp?.preguntas ?? null,
    ai_answer_on_top: reg.serp?.iaArriba ?? null,
    videos_on_top: reg.serp?.hayVideos ?? null,
  };
}

// ---------- MCP

const destructivo = (title: string) => ({ title, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true });
const soloLee = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

export const STARTER_TOOLS = [
  {
    name: 'quote_post_analysis',
    title: 'Price of a post analysis',
    description:
      'Before analyzing the search of a post or article (AutoridadPro Starter): what it costs in credits (2 USD fixed; free with the owner\'s own DataForSEO key or when included), the current balance and whether it covers it. Free: it spends nothing. When it can run it returns a quote_id (valid 15 minutes, one use) that run_post_analysis requires: tell the person the price and only use it after they agree.',
    inputSchema: {
      type: 'object',
      properties: { search: { type: 'string', description: 'The search the post or article wants to win, in the words a buyer would type.' } },
      required: ['search'],
      additionalProperties: false,
    },
    annotations: soloLee('Price of a post analysis'),
  },
  {
    name: 'run_post_analysis',
    title: 'Analyze a post\'s search',
    description:
      'COSTS the owner\'s credits. Needs the quote_id of a quote_post_analysis from the last 15 minutes, after the person agreed to the price; each quote works once. Returns monthly searches in Mexico, the top 10 results, the questions people also ask and whether Google shows an AI answer or videos. If DataForSEO queues it, ready is false: call get_post_analysis later (free). If DataForSEO fails, the credits are given back.',
    inputSchema: {
      type: 'object',
      properties: { quote_id: { type: 'string', description: 'The quote_id from quote_post_analysis, once the person agreed to its price.' } },
      required: ['quote_id'],
      additionalProperties: false,
    },
    annotations: destructivo('Analyze a post\'s search'),
  },
  {
    name: 'get_post_analysis',
    title: 'Read a post analysis',
    description: 'Reads an analysis already paid for, by the analysis_id run_post_analysis returned. Free. Use it when run_post_analysis said ready: false.',
    inputSchema: { type: 'object', properties: { analysis_id: { type: 'string' } }, required: ['analysis_id'], additionalProperties: false },
    // Not read-only: if DataForSEO dropped the task it gives the credits back (once).
    annotations: { title: 'Read a post analysis', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
];
export const STARTER_TOOL_NAMES = new Set(STARTER_TOOLS.map((t) => t.name));

export async function callStarterTool(env: Env, site: Site, name: string, a: Record<string, unknown>, fetcher?: typeof fetch) {
  switch (name) {
    case 'quote_post_analysis':
      return emitirCotizacion(env, site, a.search);
    case 'run_post_analysis':
      return correrAnalisis(env, site, a.quote_id, fetcher);
    case 'get_post_analysis':
      return leerAnalisis(env, site, a.analysis_id, fetcher);
    default:
      throw new StarterError(`Unknown tool: ${name}`);
  }
}
