/**
 * Keyword research for a content plan: the ideas around a few seeds and the searches where the
 * competitors (and the site itself) already rank, each with its volume, CPC, difficulty and intent.
 * It's what the content-plan and keyword-gap skills need, in two DataForSEO Labs calls per domain.
 *
 * Labs has no standard queue, so it's live. To keep it cheap and never by surprise:
 *  - it first answers with the MAXIMUM cost (Labs charges per item returned, so it can only be less);
 *  - it runs only when asked again with `aprobar: true`;
 *  - the same request is paid once per 30 days (cached).
 */
import type { Env } from '../env';
import { cacheGet, cacheSet } from '../seo';
import { DfsError, enVivo, esMexico, MERCADO_MX, type Mercado, type Owner } from './dataforseo';

const DAY = 86_400_000;
export const TTL_INVESTIGACION = 30 * DAY;
/** DataForSEO Labs, Nov 2026: per task + per item returned (USD). */
export const PRECIO_LABS = { tarea: 0.012, item: 0.00012 };

export interface Peticion {
  semillas: string[];
  competidores: string[];
  propio: string | null;
  limiteIdeas: number;
  limiteDominio: number;
  /** Only when it isn't Google México in Spanish, so older requests keep their cache key. */
  mercado?: Mercado;
}

export interface Palabra {
  keyword: string;
  volumen: number | null;
  cpc: number | null;
  dificultad: number | null;
  intencion: string | null;
  /** 'ideas' and/or the domains that rank for it. */
  fuentes: string[];
  /** Google position of each domain that ranks for it (the site's own included). */
  posiciones: Record<string, number>;
}

export interface Investigacion {
  fecha: string;
  peticion: Peticion;
  costoUsd: number;
  palabras: Palabra[];
  dominios: { dominio: string; palabras: number }[];
  /** Searches where a competitor is in the top 20 and the site isn't. */
  hueco: number;
  deCache: boolean;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const limpiarDominio = (s: string) =>
  norm(s)
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
const esDominio = (s: string) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(s);
const entre = (n: unknown, min: number, max: number, def: number) => Math.min(max, Math.max(min, Math.round(Number(n)) || def));

/** Validates and normalizes a request. Up to 20 seeds and 3 competitors. */
export function normalizar(b: any, dominioDelSitio: string | null, mercado: Mercado = MERCADO_MX): Peticion {
  const semillas = [...new Set((Array.isArray(b?.semillas) ? b.semillas : []).filter((x: unknown) => typeof x === 'string').map(norm).filter(Boolean))] as string[];
  if (!semillas.length) throw new DfsError('Pasa "semillas": de 1 a 20 temas (ej. ["automatizar procesos"])', 400);
  if (semillas.length > 20) throw new DfsError('Máximo 20 semillas', 400);
  const competidores = [...new Set((Array.isArray(b?.competidores) ? b.competidores : []).filter((x: unknown) => typeof x === 'string').map(limpiarDominio))] as string[];
  const malos = competidores.filter((d) => !esDominio(d));
  if (malos.length) throw new DfsError(`No parecen dominios: ${malos.join(', ')}`, 400);
  if (competidores.length > 3) throw new DfsError('Máximo 3 competidores', 400);
  const propio = b?.propio === false ? null : limpiarDominio(typeof b?.propio === 'string' ? b.propio : dominioDelSitio ?? '') || null;
  return {
    semillas: semillas.sort(),
    competidores: competidores.filter((d) => d !== propio).sort(),
    propio: propio && esDominio(propio) ? propio : null,
    limiteIdeas: entre(b?.limiteIdeas, 50, 1000, 500),
    limiteDominio: entre(b?.limiteDominio, 50, 1000, 300),
    ...(esMexico(mercado) ? {} : { mercado }),
  };
}

const redondear = (n: number) => Math.round(n * 10000) / 10000;

/** The most this request can cost in DataForSEO (Labs charges per item returned, so usually less). */
export function estimar(p: Peticion) {
  const partes = [
    { que: `Ideas de búsquedas de ${p.semillas.length} semillas`, tareas: 1, items: p.limiteIdeas },
    ...[...p.competidores, ...(p.propio ? [p.propio] : [])].map((d) => ({ que: `Búsquedas donde sale ${d}`, tareas: 1, items: p.limiteDominio })),
  ].map((x) => ({ ...x, maximoUsd: redondear(x.tareas * PRECIO_LABS.tarea + x.items * PRECIO_LABS.item) }));
  return { maximoUsd: redondear(partes.reduce((s, x) => s + x.maximoUsd, 0)), partes };
}

async function clave(p: Peticion) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(p)));
  return 'dfs:inv:' + [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export async function investigacionGuardada(env: Env, p: Peticion): Promise<Investigacion | null> {
  const hit = await cacheGet<Investigacion>(env.DB, await clave(p), TTL_INVESTIGACION);
  return hit ? { ...hit, deCache: true } : null;
}

function datosDe(x: any) {
  return {
    volumen: typeof x?.keyword_info?.search_volume === 'number' ? x.keyword_info.search_volume : null,
    cpc: typeof x?.keyword_info?.cpc === 'number' ? x.keyword_info.cpc : null,
    dificultad: typeof x?.keyword_properties?.keyword_difficulty === 'number' ? x.keyword_properties.keyword_difficulty : null,
    intencion: x?.search_intent_info?.main_intent ?? null,
  };
}

/** Runs the research (live, Labs) and saves it for 30 days. Call only after the user approved the estimate. */
export async function investigar(env: Env, p: Peticion, opts: { owner: Owner; quien: string | null; fetcher?: typeof fetch }): Promise<Investigacion> {
  const { maximoUsd, partes } = estimar(p);
  const m = p.mercado ?? MERCADO_MX;
  const porKw = new Map<string, Palabra>();
  const agregar = (k: string, datos: ReturnType<typeof datosDe>, fuente: string, posicion?: number) => {
    const kw = norm(k);
    if (!kw) return;
    const w: Palabra = porKw.get(kw) ?? { keyword: kw, ...datos, fuentes: [], posiciones: {} };
    if (w.volumen == null) Object.assign(w, datos);
    if (!w.fuentes.includes(fuente)) w.fuentes.push(fuente);
    if (posicion != null && fuente !== 'ideas') w.posiciones[fuente] = posicion;
    porKw.set(kw, w);
  };
  let costo = 0;
  let gastado = 0;
  const pedir = async (endpoint: string, task: Record<string, unknown>, maximo: number) => {
    // The cap is checked against what's left of this run, so a run can't go over it halfway.
    const r = await enVivo(env, endpoint, task, { quien: opts.quien, owner: opts.owner, maximoUsd: maximoUsd - gastado, fetcher: opts.fetcher });
    gastado += maximo;
    costo += r.costo;
    return r.resultado;
  };

  const ideas = await pedir(
    'dataforseo_labs/google/keyword_ideas/live',
    { keywords: p.semillas, location_code: m.ubicacion, language_code: m.idioma, limit: p.limiteIdeas, order_by: ['keyword_info.search_volume,desc'] },
    partes[0].maximoUsd,
  );
  for (const x of ideas?.items ?? []) agregar(x.keyword, datosDe(x), 'ideas');

  const dominios: { dominio: string; palabras: number }[] = [];
  const todos = [...p.competidores, ...(p.propio ? [p.propio] : [])];
  for (let i = 0; i < todos.length; i++) {
    const d = todos[i];
    const r = await pedir(
      'dataforseo_labs/google/ranked_keywords/live',
      { target: d, location_code: m.ubicacion, language_code: m.idioma, limit: p.limiteDominio, order_by: ['keyword_data.keyword_info.search_volume,desc'] },
      partes[i + 1].maximoUsd,
    );
    const items: any[] = r?.items ?? [];
    for (const x of items) agregar(x?.keyword_data?.keyword ?? '', datosDe(x?.keyword_data), d, x?.ranked_serp_element?.serp_item?.rank_group);
    dominios.push({ dominio: d, palabras: items.length });
  }

  const palabras = [...porKw.values()].sort((a, b) => (b.volumen ?? -1) - (a.volumen ?? -1));
  const hueco = palabras.filter((w) => p.competidores.some((c) => (w.posiciones[c] ?? 99) <= 20) && (!p.propio || (w.posiciones[p.propio] ?? 99) > 20)).length;
  const out: Investigacion = { fecha: new Date().toISOString().slice(0, 10), peticion: p, costoUsd: redondear(costo), palabras, dominios, hueco, deCache: false };
  await cacheSet(env.DB, await clave(p), out);
  return out;
}
