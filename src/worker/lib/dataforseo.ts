/**
 * The only door to DataForSEO. Everyone (dashboard, Simón's daily SEO, Grok, the prospect file,
 * n8n) asks Minilytics, never DataForSEO directly, so:
 *  - credentials live here: Cloudflare secrets (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD) win; else the
 *    admin's key saved (encrypted) from Ajustes; a client can bring their own key (BYOK);
 *  - everything goes through the STANDARD QUEUE (Gabriel, 2026-11-28: "nunca necesito inmediato"):
 *    we post a task, and collect it later (cron, /api/v1/seo/recoger, or the next request). It costs
 *    a fraction of live mode (SERP: $0.0006 vs $0.002);
 *  - each answer is paid once: answers are cached in seo_cache (SERP 7 days, volume 30 days), and a
 *    search already waiting in the queue is not posted again;
 *  - spend is logged per call (dataforseo_log) and the admin's key is capped per month.
 *  - the only exception is DataForSEO Labs (keyword ideas, a competitor's keywords): it has no queue,
 *    so it goes live through `enVivo`, which checks the cap against the run's maximum cost first.
 */
import type { Env } from '../env';
import { cacheGet, cacheSet } from '../seo';
import { cifrar, descifrar } from './crypto';

const API = 'https://api.dataforseo.com/v3/';
const DAY = 86_400_000;
export const MEXICO = 2484; // DataForSEO location code
export const TTL = { serp: 7 * DAY, volumen: 30 * DAY };
/** A queued task that hasn't come back in this long is dropped (DataForSEO keeps results 30 days; the standard queue takes up to 45 min). */
const TAREA_VENCE = 3 * DAY;

export class DfsError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// ---------- settings (ajustes)

export async function ajuste(env: Env, k: string): Promise<string | null> {
  const r = await env.DB.prepare('SELECT v FROM ajustes WHERE k = ?').bind(k).first<{ v: string }>();
  return r?.v ?? null;
}
export async function guardarAjuste(env: Env, k: string, v: string | null) {
  if (v === null) await env.DB.prepare('DELETE FROM ajustes WHERE k = ?').bind(k).run();
  else await env.DB.prepare('INSERT INTO ajustes (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v).run();
}

/** Monthly cap in USD for the admin's key: Cloudflare var, else Ajustes, else 20. */
export async function presupuesto(env: Env): Promise<number> {
  return Number(env.DATAFORSEO_MONTHLY_BUDGET) || Number(await ajuste(env, 'dfs_tope')) || 20;
}

/** What a client pays: cost × 5 with Gabriel's key, cost × 4 with their own key (they already paid the ×1). Editable in Ajustes. */
export async function multiplicadores(env: Env) {
  return {
    propio: Number(await ajuste(env, 'dfs_multiplicador')) || 5,
    byok: Number(await ajuste(env, 'dfs_multiplicador_byok')) || 4,
  };
}

/**
 * The balance as clients can spend it: DataForSEO's balance ÷ the multiplier (a client pays cost × 5),
 * so nobody sees the account's full credit. Pure.
 */
export function saldoVisible(cuenta: { saldo: number; gastadoTotal: number | null } | { error: string } | null, mult: number) {
  if (!cuenta || 'error' in cuenta) return cuenta;
  const m = mult > 0 ? mult : 1;
  return { saldo: Math.floor((cuenta.saldo / m) * 100) / 100 };
}

/** Price for a client of a run that costs `costoUsd` in DataForSEO. Pure, so it can be shown before running. */
export function calcularPrecio(costoUsd: number, o: { incluido: boolean; byok: boolean; propio: number; byokMult: number }) {
  const multiplicador = o.byok ? o.byokMult : o.propio;
  const precio = o.incluido ? 0 : Math.round(costoUsd * multiplicador * 100) / 100;
  return { costo: Math.round(costoUsd * 10000) / 10000, multiplicador, precio, incluido: o.incluido, byok: o.byok };
}

// ---------- credentials

export type Owner = 'admin' | `client:${string}`;
export interface Credenciales {
  login: string;
  password: string;
  origen: 'cloudflare' | 'minilytics' | 'cliente';
  owner: Owner;
}

/**
 * Which DataForSEO key to use. A client with their own key (BYOK) uses it; everyone else uses the
 * admin's: Cloudflare secrets first (so nothing that works today breaks), then the one saved in Ajustes.
 */
export async function credenciales(env: Env, owner: Owner = 'admin'): Promise<Credenciales | null> {
  if (owner !== 'admin') {
    const propia = await leerLlave(env, owner);
    if (propia) return { ...propia, origen: 'cliente', owner };
  }
  if (env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD) return { login: env.DATAFORSEO_LOGIN, password: env.DATAFORSEO_PASSWORD, origen: 'cloudflare', owner: 'admin' };
  const admin = await leerLlave(env, 'admin');
  return admin ? { ...admin, origen: 'minilytics', owner: 'admin' } : null;
}

async function leerLlave(env: Env, owner: Owner) {
  const r = await env.DB.prepare('SELECT login_enc, password_enc FROM dfs_llaves WHERE owner = ?').bind(owner).first<{ login_enc: string; password_enc: string }>();
  if (!r) return null;
  const [login, password] = await Promise.all([descifrar(env.SESSION_SECRET, r.login_enc), descifrar(env.SESSION_SECRET, r.password_enc)]);
  return login && password ? { login, password } : null;
}

/** Saves a key encrypted. It is never shown again: the dashboard only learns that there is one. */
export async function guardarLlave(env: Env, owner: Owner, login: string, password: string) {
  const l = login.trim();
  const p = password.trim();
  if (!l || !p) throw new DfsError('Pon el login y la API password de DataForSEO', 400);
  if (/^[A-Za-z0-9+/]+=*$/.test(p) && !p.includes('@') && p.length > 40 && atobSeguro(p)?.includes(':'))
    throw new DfsError('Eso parece el texto en Base64 (login:password). Pon la API password tal cual, sin codificar.', 400);
  await env.DB.prepare(
    'INSERT INTO dfs_llaves (owner, login_enc, password_enc, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner) DO UPDATE SET login_enc = excluded.login_enc, password_enc = excluded.password_enc, updated_at = excluded.updated_at',
  )
    .bind(owner, await cifrar(env.SESSION_SECRET, l), await cifrar(env.SESSION_SECRET, p), Date.now())
    .run();
}
export async function borrarLlave(env: Env, owner: Owner) {
  await env.DB.prepare('DELETE FROM dfs_llaves WHERE owner = ?').bind(owner).run();
}
function atobSeguro(s: string) {
  try {
    return atob(s);
  } catch {
    return null;
  }
}

export const dfsConfigurado = async (env: Env, owner: Owner = 'admin') => !!(await credenciales(env, owner));

const auth = (c: Credenciales) => 'Basic ' + btoa(`${c.login}:${c.password}`);

// ---------- spend

function inicioDeMes(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

export interface GastoDeQuien {
  quien: string;
  gasto: number;
  llamadas: number;
  deCache: number;
}

/** Spend with the admin's key by caller in [desde, hasta), most expensive first. */
export async function gastoPorQuien(env: Env, desde: number, hasta = Number.MAX_SAFE_INTEGER): Promise<GastoDeQuien[]> {
  const r = await env.DB.prepare(
    `SELECT COALESCE(quien, ?) AS quien, COALESCE(SUM(cost), 0) AS gasto, COUNT(*) AS llamadas, COALESCE(SUM(cached), 0) AS deCache FROM dataforseo_log
     WHERE ts >= ? AND ts < ? AND (owner IS NULL OR owner = 'admin') GROUP BY 1 ORDER BY gasto DESC, llamadas DESC`,
  )
    .bind('sin nombre', desde, hasta)
    .all<GastoDeQuien>();
  return r.results;
}

/** Spend this calendar month (UTC) with the admin's key, calls made and calls served from cache. */
export async function gastoDelMes(env: Env) {
  const r = await env.DB.prepare(
    `SELECT COALESCE(SUM(cost), 0) AS gasto, COUNT(*) AS llamadas, COALESCE(SUM(cached), 0) AS de_cache FROM dataforseo_log
     WHERE ts >= ? AND (owner IS NULL OR owner = 'admin')`,
  )
    .bind(inicioDeMes())
    .first<{ gasto: number; llamadas: number; de_cache: number }>();
  const porQuien = await gastoPorQuien(env, inicioDeMes());
  const cred = await credenciales(env);
  return {
    configurado: !!cred,
    origen: cred?.origen ?? null,
    presupuesto: await presupuesto(env),
    gasto: Math.round((r?.gasto ?? 0) * 10000) / 10000,
    llamadas: r?.llamadas ?? 0,
    deCache: r?.de_cache ?? 0,
    pendientes: (await env.DB.prepare("SELECT COUNT(*) AS n FROM dfs_tareas WHERE estado = 'pendiente'").first<{ n: number }>())?.n ?? 0,
    porQuien,
  };
}

async function log(env: Env, endpoint: string, cost: number, cached: boolean, quien: string | null, owner: Owner = 'admin') {
  await env.DB.prepare('INSERT INTO dataforseo_log (ts, endpoint, cost, cached, quien, owner) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(Date.now(), endpoint, cost, cached ? 1 : 0, quien ? quien.slice(0, 40) : null, owner)
    .run();
}

/**
 * The account's balance in USD, from DataForSEO's free endpoint (appendix/user_data costs nothing).
 * null when there is no key; { error } when DataForSEO answers badly.
 */
export async function saldo(env: Env, fetcher = fetch, owner: Owner = 'admin'): Promise<{ saldo: number; gastadoTotal: number | null } | { error: string } | null> {
  const cred = await credenciales(env, owner);
  if (!cred) return null;
  let res: Response;
  try {
    res = await fetcher(API + 'appendix/user_data', { headers: { Authorization: auth(cred) } });
  } catch (e) {
    return { error: `No se pudo conectar con DataForSEO: ${(e as Error).message}` };
  }
  const data: any = await res.json().catch(() => ({}));
  const r = data?.tasks?.[0]?.result?.[0];
  if (!res.ok || data?.status_code !== 20000 || !r) return { error: `DataForSEO: ${data?.tasks?.[0]?.status_message || data?.status_message || res.status}` };
  return { saldo: Number(r.money?.balance) || 0, gastadoTotal: r.money?.total != null ? Number(r.money.total) : null };
}

/**
 * The models one AI assistant offers in LLM Responses (free endpoint, no budget check): name, whether it
 * reasons and whether it can search the web. Throws DfsError when DataForSEO answers badly.
 */
export async function modelosLlm(env: Env, motor: string, owner: Owner = 'admin', fetcher = fetch): Promise<{ model_name: string; reasoning: boolean; web_search_supported: boolean }[]> {
  const cred = await credenciales(env, owner);
  if (!cred) throw new DfsError('DataForSEO no está configurado: pon la llave en Ajustes', 503);
  let res: Response;
  try {
    res = await fetcher(API + `ai_optimization/${motor}/llm_responses/models`, { headers: { Authorization: auth(cred) } });
  } catch (e) {
    throw new DfsError(`No se pudo conectar con DataForSEO: ${(e as Error).message}`, 502);
  }
  const data: any = await res.json().catch(() => ({}));
  const t = data?.tasks?.[0];
  if (!res.ok || data?.status_code !== 20000 || t?.status_code !== 20000) throw new DfsError(`DataForSEO: ${t?.status_message || data?.status_message || res.status}`, 502);
  return (t.result ?? []).map((m: any) => ({ model_name: String(m.model_name), reasoning: !!m.reasoning, web_search_supported: !!m.web_search_supported }));
}

// ---------- the standard queue: post now, collect later

interface Pedido {
  tipo: 'serp' | 'volumen';
  clave: string;
  datos: Record<string, unknown>;
  quien: string | null;
  owner: Owner;
}

/** Posts one task to the standard queue (after checking the budget) and remembers it to collect it later. */
async function encolar(env: Env, endpoint: string, task: Record<string, unknown>, p: Pedido, fetcher = fetch): Promise<string> {
  const cred = await credenciales(env, p.owner);
  if (!cred) throw new DfsError('DataForSEO no está configurado: pon la llave en Ajustes', 503);
  if (cred.owner === 'admin') {
    const { gasto } = await gastoDelMes(env);
    const tope = await presupuesto(env);
    if (gasto >= tope) throw new DfsError(`Se llegó al tope de DataForSEO del mes (${gasto.toFixed(2)} de ${tope} USD)`, 429);
  }
  let res: Response;
  try {
    res = await fetcher(API + endpoint, {
      method: 'POST',
      headers: { Authorization: auth(cred), 'Content-Type': 'application/json' },
      body: JSON.stringify([task]),
    });
  } catch (e) {
    throw new DfsError(`No se pudo conectar con DataForSEO: ${(e as Error).message}`, 502);
  }
  const data: any = await res.json().catch(() => ({}));
  const t = data?.tasks?.[0];
  await log(env, endpoint, Number(t?.cost ?? data?.cost) || 0, false, p.quien, cred.owner);
  // 20100 = "Task Created." (queued); 20000 is also accepted.
  if (!res.ok || data?.status_code !== 20000 || !t?.id || (t.status_code !== 20100 && t.status_code !== 20000)) {
    throw new DfsError(`DataForSEO: ${t?.status_message || data?.status_message || res.status}`, 502);
  }
  await env.DB.prepare('INSERT INTO dfs_tareas (id, tipo, owner, clave, datos, quien, creada) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(t.id, p.tipo, cred.owner, p.clave, JSON.stringify(p.datos), p.quien, Date.now())
    .run();
  return t.id as string;
}

/**
 * Live call, only for endpoints without a standard queue (DataForSEO Labs). The caller passes the
 * run's maximum cost: with the admin's key it's refused when it would go over the month's cap.
 */
export async function enVivo(
  env: Env,
  endpoint: string,
  task: Record<string, unknown>,
  p: { quien: string | null; owner: Owner; maximoUsd: number; fetcher?: typeof fetch },
): Promise<{ resultado: any; costo: number }> {
  const cred = await credenciales(env, p.owner);
  if (!cred) throw new DfsError('DataForSEO no está configurado: pon la llave en Ajustes', 503);
  if (cred.owner === 'admin') {
    const { gasto } = await gastoDelMes(env);
    const tope = await presupuesto(env);
    if (gasto + p.maximoUsd > tope)
      throw new DfsError(`Se pasaría del tope de DataForSEO del mes (${gasto.toFixed(2)} + hasta ${p.maximoUsd.toFixed(2)} de ${tope} USD). Súbelo en Ajustes.`, 429);
  }
  let res: Response;
  try {
    res = await (p.fetcher ?? fetch)(API + endpoint, {
      method: 'POST',
      headers: { Authorization: auth(cred), 'Content-Type': 'application/json' },
      body: JSON.stringify([task]),
    });
  } catch (e) {
    throw new DfsError(`No se pudo conectar con DataForSEO: ${(e as Error).message}`, 502);
  }
  const data: any = await res.json().catch(() => ({}));
  const t = data?.tasks?.[0];
  const costo = Number(t?.cost ?? data?.cost) || 0;
  await log(env, endpoint, costo, false, p.quien, cred.owner);
  if (!res.ok || data?.status_code !== 20000 || t?.status_code !== 20000) {
    throw new DfsError(`DataForSEO: ${t?.status_message || data?.status_message || res.status}`, 502);
  }
  return { resultado: t.result?.[0] ?? null, costo };
}

async function enCola(env: Env, clave: string) {
  return env.DB.prepare("SELECT id, creada FROM dfs_tareas WHERE clave = ? AND estado = 'pendiente' ORDER BY creada DESC LIMIT 1")
    .bind(clave)
    .first<{ id: string; creada: number }>();
}

export interface Pendiente {
  pendiente: true;
  tarea: string;
  pedida: string;
  mensaje: string;
}
const pendiente = (id: string, creada: number): Pendiente => ({
  pendiente: true,
  tarea: id,
  pedida: new Date(creada).toISOString(),
  mensaje: 'En cola estándar de DataForSEO (lo más barato). Suele estar en 5 a 45 minutos; vuelve a pedirlo después.',
});

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export interface Serp {
  keyword: string;
  fecha: string;
  organicos: { posicion: number; dominio: string; url: string; titulo: string }[];
  preguntas: string[];
  /** Google shows an AI Overview on top for this search, and the domains it cites. */
  iaArriba: boolean;
  iaFuentes: string[];
  /** Google shows videos for this search (a video carousel or YouTube among the results). */
  hayVideos: boolean;
  videos: { titulo: string; url: string }[];
  deCache: boolean;
}

/** Turns a DataForSEO organic result into our shape. */
export function leerSerp(r: any, keyword: string, depth: number, fecha = new Date().toISOString().slice(0, 10)): Serp {
  const items: any[] = r?.items ?? [];
  return {
    keyword,
    fecha,
    organicos: items
      .filter((i) => i.type === 'organic')
      .map((i) => ({ posicion: i.rank_group, dominio: String(i.domain || '').replace(/^www\./, ''), url: i.url, titulo: i.title }))
      .slice(0, depth),
    preguntas: items
      .filter((i) => i.type === 'people_also_ask')
      .flatMap((i) => (i.items ?? []).map((q: any) => q.title))
      .filter(Boolean)
      .slice(0, 10),
    iaArriba: items.some((i) => i.type === 'ai_overview'),
    iaFuentes: [
      ...new Set(
        items
          .filter((i) => i.type === 'ai_overview')
          .flatMap((i) => [...(i.references ?? []), ...(i.items ?? []).flatMap((x: any) => x.references ?? [])])
          .map((r: any) => String(r?.domain || '').replace(/^www\./, ''))
          .filter(Boolean),
      ),
    ].slice(0, 10),
    ...videosDe(items),
    deCache: false,
  };
}

/** Videos Google shows for a search: its video carousel plus YouTube links among the organic results. */
function videosDe(items: any[]) {
  const videos = [
    ...items.filter((i) => i.type === 'video').flatMap((i) => i.items ?? []),
    ...items.filter((i) => i.type === 'organic' && /(^|\.)youtube\.com$/.test(String(i.domain || ''))),
  ]
    .map((v: any) => ({ titulo: String(v.title || ''), url: String(v.url || '') }))
    .filter((v) => v.url)
    .slice(0, 6);
  return { hayVideos: videos.length > 0, videos };
}

const claveSerp = (k: string, depth: number) => `dfs:serp:${MEXICO}:${depth}:${k}`;

/**
 * Google México top results (+ "la gente también pregunta") for a search. From cache when it was paid
 * in the last 7 days; otherwise it's queued and this returns { pendiente } until it's collected.
 * `alRecoger` is stored with the task (e.g. the site whose weekly position this is).
 */
export async function serp(
  env: Env,
  keyword: string,
  opts: { quien?: string | null; profundidad?: number; owner?: Owner; alRecoger?: Record<string, unknown>; fetcher?: typeof fetch } = {},
): Promise<Serp | Pendiente> {
  const k = norm(keyword).slice(0, 200);
  if (!k) throw new DfsError('Falta la búsqueda', 400);
  const depth = Math.min(100, Math.max(10, opts.profundidad ?? 20));
  const clave = claveSerp(k, depth);
  const hit = await cacheGet<Serp>(env.DB, clave, TTL.serp);
  if (hit) {
    await log(env, 'serp/google/organic/task_post', 0, true, opts.quien ?? null, opts.owner ?? 'admin');
    return { ...hit, deCache: true };
  }
  const ya = await enCola(env, clave);
  if (ya) return pendiente(ya.id, ya.creada);
  const id = await encolar(
    env,
    'serp/google/organic/task_post',
    { keyword: k, location_code: MEXICO, language_code: 'es', depth, priority: 1 },
    { tipo: 'serp', clave, datos: { keyword: k, depth, ...(opts.alRecoger ?? {}) }, quien: opts.quien ?? null, owner: opts.owner ?? 'admin' },
    opts.fetcher,
  );
  return pendiente(id, Date.now());
}

export interface Volumen {
  keyword: string;
  volumen: number | null;
  cpc: number | null;
  competencia: string | null;
}

const claveVol = (k: string) => `dfs:vol:${MEXICO}:${k}`;

/** Cache keys of a search, for whoever must read what was paid without asking again (AutoridadPro Starter). */
export const clavesDe = (keyword: string, depth = 20) => {
  const k = norm(keyword).slice(0, 200);
  return { serp: claveSerp(k, Math.min(100, Math.max(10, depth))), volumen: claveVol(k) };
};

/**
 * Monthly Google search volume in Mexico. Each keyword is paid once per 30 days. The missing ones
 * are queued in one task; they come back as `pendientes` until collected.
 */
export async function volumen(env: Env, keywords: string[], opts: { quien?: string | null; owner?: Owner; fetcher?: typeof fetch } = {}) {
  const lista = [...new Set(keywords.map(norm).filter(Boolean))].slice(0, 700);
  if (!lista.length) throw new DfsError('Faltan palabras clave', 400);
  const out = new Map<string, Volumen>();
  const faltan: string[] = [];
  for (const k of lista) {
    const hit = await cacheGet<Volumen>(env.DB, claveVol(k), TTL.volumen);
    if (hit) out.set(k, hit);
    else faltan.push(k);
  }
  if (out.size) await log(env, 'keywords_data/google_ads/search_volume/task_post', 0, true, opts.quien ?? null, opts.owner ?? 'admin');
  // Don't post again the ones already waiting in the queue.
  const nuevas: string[] = [];
  let tarea: string | null = null;
  for (const k of faltan) {
    const ya = await enCola(env, claveVol(k));
    if (ya) tarea = ya.id;
    else nuevas.push(k);
  }
  if (nuevas.length) {
    tarea = await encolar(
      env,
      'keywords_data/google_ads/search_volume/task_post',
      { keywords: nuevas, location_code: MEXICO, language_code: 'es' },
      // One task fills several cache keys: the row points at the first, `datos.keywords` has them all.
      { tipo: 'volumen', clave: claveVol(nuevas[0]), datos: { keywords: nuevas }, quien: opts.quien ?? null, owner: opts.owner ?? 'admin' },
      opts.fetcher,
    );
    // Mark the others too, so a second request doesn't post them again.
    for (const k of nuevas.slice(1)) {
      await env.DB.prepare("INSERT OR IGNORE INTO dfs_tareas (id, tipo, owner, clave, datos, quien, creada, estado) VALUES (?, 'volumen', ?, ?, ?, ?, ?, 'pendiente')")
        .bind(`${tarea}:${k}`, opts.owner ?? 'admin', claveVol(k), JSON.stringify({ alias: tarea }), opts.quien ?? null, Date.now())
        .run();
    }
  }
  return {
    palabras: lista.filter((k) => out.has(k)).map((k) => out.get(k)!),
    pendientes: faltan,
    tarea,
    deCache: out.size,
    pagadas: nuevas.length,
  };
}

/**
 * Collects the queued tasks that are ready: fills the cache (and whatever `alRecoger` asked for,
 * e.g. a site's weekly position). Runs from the daily cron, /api/v1/seo/recoger and before answering
 * a request. Asking DataForSEO for a ready task costs nothing.
 */
export async function recoger(
  env: Env,
  opts: { fetcher?: typeof fetch; limite?: number; alListo?: (tarea: { tipo: string; datos: any }, resultado: unknown) => Promise<void> } = {},
) {
  const fetcher = opts.fetcher ?? fetch;
  // Too old: DataForSEO won't have it anymore.
  await env.DB.prepare("UPDATE dfs_tareas SET estado = 'error', error = 'venció sin recogerse' WHERE estado = 'pendiente' AND creada < ?")
    .bind(Date.now() - TAREA_VENCE)
    .run();
  const res = await env.DB.prepare(
    "SELECT id, tipo, owner, clave, datos FROM dfs_tareas WHERE estado = 'pendiente' AND id NOT LIKE '%:%' ORDER BY creada LIMIT ?",
  )
    .bind(opts.limite ?? 50)
    .all<{ id: string; tipo: string; owner: Owner; clave: string; datos: string }>();
  let listas = 0;
  let siguen = 0;
  for (const t of res.results) {
    const cred = await credenciales(env, t.owner);
    if (!cred) {
      siguen++;
      continue;
    }
    const path = t.tipo === 'serp' ? `serp/google/organic/task_get/advanced/${t.id}` : `keywords_data/google_ads/search_volume/task_get/${t.id}`;
    let r: Response;
    try {
      r = await fetcher(API + path, { headers: { Authorization: auth(cred) } });
    } catch {
      siguen++; // DataForSEO unreachable now: try again next time
      continue;
    }
    const data: any = await r.json().catch(() => ({}));
    const tk = data?.tasks?.[0];
    // 40601 "Task Handed" / 40602 "Task in Queue": not ready yet.
    if (tk?.status_code === 40601 || tk?.status_code === 40602 || r.status === 404) {
      siguen++;
      continue;
    }
    const datos = JSON.parse(t.datos || '{}');
    if (!r.ok || tk?.status_code !== 20000) {
      await env.DB.prepare("UPDATE dfs_tareas SET estado = 'error', error = ? WHERE id = ? OR id LIKE ?")
        .bind(String(tk?.status_message || data?.status_message || r.status).slice(0, 300), t.id, `${t.id}:%`)
        .run();
      continue;
    }
    if (t.tipo === 'serp') {
      const s = leerSerp(tk.result?.[0], datos.keyword, datos.depth);
      await cacheSet(env.DB, t.clave, s);
      await opts.alListo?.({ tipo: t.tipo, datos }, s);
    } else {
      const porKw = new Map((tk.result ?? []).map((x: any) => [norm(String(x.keyword || '')), x]));
      for (const k of (datos.keywords ?? []) as string[]) {
        const x: any = porKw.get(k);
        await cacheSet(env.DB, claveVol(k), {
          keyword: k,
          volumen: typeof x?.search_volume === 'number' ? x.search_volume : null,
          cpc: typeof x?.cpc === 'number' ? x.cpc : null,
          competencia: x?.competition ?? null,
        } satisfies Volumen);
      }
    }
    await env.DB.prepare("UPDATE dfs_tareas SET estado = 'lista' WHERE id = ? OR id LIKE ?").bind(t.id, `${t.id}:%`).run();
    listas++;
  }
  return { listas, siguen };
}
