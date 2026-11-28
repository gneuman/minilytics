/**
 * The only door to DataForSEO. Everyone (dashboard, Simón's daily SEO, Grok, the prospect file,
 * n8n) asks Minilytics, never DataForSEO directly, so:
 *  - one set of credentials (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD secrets on this Worker),
 *  - each answer is paid once: answers are cached in seo_cache (SERP 7 days, volume 30 days),
 *  - spend is logged per call (dataforseo_log) and capped per month (DATAFORSEO_MONTHLY_BUDGET, USD).
 */
import type { Env } from '../env';
import { cacheGet, cacheSet } from '../seo';

const API = 'https://api.dataforseo.com/v3/';
const DAY = 86_400_000;
export const MEXICO = 2484; // DataForSEO location code
export const TTL = { serp: 7 * DAY, volumen: 30 * DAY };

export class DfsError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export const dfsConfigurado = (env: Env) => !!(env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD);
export const presupuesto = (env: Env) => Number(env.DATAFORSEO_MONTHLY_BUDGET) || 20;

function inicioDeMes(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/** Spend this calendar month (UTC), calls made and calls served from cache. */
export async function gastoDelMes(env: Env) {
  const r = await env.DB.prepare(
    'SELECT COALESCE(SUM(cost), 0) AS gasto, COUNT(*) AS llamadas, COALESCE(SUM(cached), 0) AS de_cache FROM dataforseo_log WHERE ts >= ?',
  )
    .bind(inicioDeMes())
    .first<{ gasto: number; llamadas: number; de_cache: number }>();
  const porQuien = await env.DB.prepare(
    'SELECT COALESCE(quien, ?) AS quien, COALESCE(SUM(cost), 0) AS gasto, COUNT(*) AS llamadas FROM dataforseo_log WHERE ts >= ? GROUP BY 1 ORDER BY gasto DESC',
  )
    .bind('sin nombre', inicioDeMes())
    .all<{ quien: string; gasto: number; llamadas: number }>();
  return {
    configurado: dfsConfigurado(env),
    presupuesto: presupuesto(env),
    gasto: Math.round((r?.gasto ?? 0) * 10000) / 10000,
    llamadas: r?.llamadas ?? 0,
    deCache: r?.de_cache ?? 0,
    porQuien: porQuien.results,
  };
}

/**
 * The account's balance in USD, from DataForSEO's free endpoint (appendix/user_data costs nothing).
 * null when it isn't configured; { error } when DataForSEO answers badly.
 */
export async function saldo(env: Env, fetcher = fetch): Promise<{ saldo: number; gastadoTotal: number | null } | { error: string } | null> {
  if (!dfsConfigurado(env)) return null;
  const res = await fetcher(API + 'appendix/user_data', {
    headers: { Authorization: 'Basic ' + btoa(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`) },
  });
  const data: any = await res.json().catch(() => ({}));
  const r = data?.tasks?.[0]?.result?.[0];
  if (!res.ok || data?.status_code !== 20000 || !r) return { error: `DataForSEO: ${data?.tasks?.[0]?.status_message || data?.status_message || res.status}` };
  return { saldo: Number(r.money?.balance) || 0, gastadoTotal: r.money?.total != null ? Number(r.money.total) : null };
}

async function log(env: Env, endpoint: string, cost: number, cached: boolean, quien: string | null) {
  await env.DB.prepare('INSERT INTO dataforseo_log (ts, endpoint, cost, cached, quien) VALUES (?, ?, ?, ?, ?)')
    .bind(Date.now(), endpoint, cost, cached ? 1 : 0, quien ? quien.slice(0, 40) : null)
    .run();
}

/** One POST to DataForSEO, after checking the budget. Returns the task's result rows. */
async function post(env: Env, endpoint: string, task: Record<string, unknown>, quien: string | null, fetcher = fetch): Promise<any> {
  if (!dfsConfigurado(env)) throw new DfsError('DataForSEO no está configurado (faltan DATAFORSEO_LOGIN y DATAFORSEO_PASSWORD)', 503);
  const { gasto } = await gastoDelMes(env);
  if (gasto >= presupuesto(env)) throw new DfsError(`Se llegó al tope de DataForSEO del mes (${gasto.toFixed(2)} de ${presupuesto(env)} USD)`, 429);
  const res = await fetcher(API + endpoint, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`), 'Content-Type': 'application/json' },
    body: JSON.stringify([task]),
  });
  const data: any = await res.json().catch(() => ({}));
  const cost = Number(data?.cost) || 0;
  await log(env, endpoint, cost, false, quien);
  const t = data?.tasks?.[0];
  if (!res.ok || data?.status_code !== 20000 || !t || t.status_code !== 20000) {
    throw new DfsError(`DataForSEO: ${t?.status_message || data?.status_message || res.status}`, 502);
  }
  return (t.result ?? []) as any[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export interface Serp {
  keyword: string;
  fecha: string;
  organicos: { posicion: number; dominio: string; url: string; titulo: string }[];
  preguntas: string[];
  deCache: boolean;
}

/** Google México top results (+ "la gente también pregunta") for a search. Cached 7 days. */
export async function serp(env: Env, keyword: string, opts: { quien?: string | null; profundidad?: number; fetcher?: typeof fetch } = {}): Promise<Serp> {
  const k = norm(keyword).slice(0, 200);
  if (!k) throw new DfsError('Falta la búsqueda', 400);
  const depth = Math.min(100, Math.max(10, opts.profundidad ?? 20));
  const key = `dfs:serp:${MEXICO}:${depth}:${k}`;
  const hit = await cacheGet<Serp>(env.DB, key, TTL.serp);
  if (hit) {
    await log(env, 'serp/google/organic/live/advanced', 0, true, opts.quien ?? null);
    return { ...hit, deCache: true };
  }
  const [r] = await post(
    env,
    'serp/google/organic/live/advanced',
    { keyword: k, location_code: MEXICO, language_code: 'es', depth },
    opts.quien ?? null,
    opts.fetcher,
  );
  const items: any[] = r?.items ?? [];
  const out: Serp = {
    keyword: k,
    fecha: new Date().toISOString().slice(0, 10),
    organicos: items
      .filter((i) => i.type === 'organic')
      .map((i) => ({ posicion: i.rank_group, dominio: String(i.domain || '').replace(/^www\./, ''), url: i.url, titulo: i.title }))
      .slice(0, depth),
    preguntas: items
      .filter((i) => i.type === 'people_also_ask')
      .flatMap((i) => (i.items ?? []).map((q: any) => q.title))
      .filter(Boolean)
      .slice(0, 10),
    deCache: false,
  };
  await cacheSet(env.DB, key, out);
  return out;
}

export interface Volumen {
  keyword: string;
  volumen: number | null;
  cpc: number | null;
  competencia: string | null;
}

/** Monthly Google search volume in Mexico. Each keyword is paid once per 30 days; only the missing ones are asked. */
export async function volumen(env: Env, keywords: string[], opts: { quien?: string | null; fetcher?: typeof fetch } = {}) {
  const lista = [...new Set(keywords.map(norm).filter(Boolean))].slice(0, 700);
  if (!lista.length) throw new DfsError('Faltan palabras clave', 400);
  const out = new Map<string, Volumen>();
  const faltan: string[] = [];
  for (const k of lista) {
    const hit = await cacheGet<Volumen>(env.DB, `dfs:vol:${MEXICO}:${k}`, TTL.volumen);
    if (hit) out.set(k, hit);
    else faltan.push(k);
  }
  if (out.size) await log(env, 'keywords_data/google_ads/search_volume/live', 0, true, opts.quien ?? null);
  if (faltan.length) {
    const rows = await post(
      env,
      'keywords_data/google_ads/search_volume/live',
      { keywords: faltan, location_code: MEXICO, language_code: 'es' },
      opts.quien ?? null,
      opts.fetcher,
    );
    const porKw = new Map(rows.map((r: any) => [norm(String(r.keyword || '')), r]));
    for (const k of faltan) {
      const r: any = porKw.get(k);
      const v: Volumen = {
        keyword: k,
        volumen: typeof r?.search_volume === 'number' ? r.search_volume : null,
        cpc: typeof r?.cpc === 'number' ? r.cpc : null,
        competencia: r?.competition ?? null,
      };
      out.set(k, v);
      await cacheSet(env.DB, `dfs:vol:${MEXICO}:${k}`, v);
    }
  }
  return { palabras: lista.map((k) => out.get(k)!), pagadas: faltan.length, deCache: lista.length - faltan.length };
}
