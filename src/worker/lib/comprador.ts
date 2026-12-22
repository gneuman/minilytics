/**
 * Who buys on this site (GRO-1284). Search Console ranks opportunities by clicks, and the searches with the
 * most clicks are often from people who will never buy. With this, an opportunity counts first by how close it
 * is to a buyer and then by its clicks. The idea (work the pages that sell first) comes from iannuttall/seo
 * (Apache-2.0); the code is ours. Pure functions.
 */

export interface Comprador {
  /** Paths of the pages that sell: "/diagnostico/". */
  venta: string[];
  /** Words or phrases of the ideal customer. A final * matches any ending: "automatiz*". */
  temas: string[];
  /** Words of searches that never buy here (the name of a tool, a course). They win over `temas`. */
  fuera: string[];
}

/** 3 = page that sells, 2 = customer's topic, 1 = neutral (also when nothing is configured), 0 = never buys. */
export type Nivel = 0 | 1 | 2 | 3;

const MAX = 200;

const plano = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9*]+/g, ' ')
    .trim();

export const soloRuta = (u: string) => {
  let r = u;
  try {
    r = new URL(u).pathname;
  } catch {
    r = u.split(/[?#]/)[0];
  }
  return '/' + r.replace(/^\/+|\/+$/g, '');
};

/** Cleans what comes from the API: strings only, trimmed, no repeats. Null when nothing is left. */
export function limpiarComprador(x: unknown): Comprador | null {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const lista = (v: unknown, f: (s: string) => string) =>
    [...new Set((Array.isArray(v) ? v : []).filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => f(s.trim().slice(0, 200))))].filter(Boolean).slice(0, MAX);
  // A lone "*" would match everything.
  const palabra = (s: string) => (plano(s).replace(/[* ]/g, '') ? plano(s) : '');
  const c: Comprador = { venta: lista(o.venta, soloRuta), temas: lista(o.temas, palabra), fuera: lista(o.fuera, palabra) };
  return c.venta.length || c.temas.length || c.fuera.length ? c : null;
}

/** Whole words, in order: "precio" doesn't match "precioso"; "automatiz*" matches "automatización". */
const contiene = (texto: string, frases: string[]) =>
  frases.some((f) => new RegExp(`(^| )${f.replace(/\*/g, '[a-z0-9]*')}( |$)`).test(texto));

export function nivelDe(c: Comprador | null | undefined, x: { pagina: string | null; busqueda: string | null }): Nivel {
  if (!c) return 1;
  const ruta = x.pagina ? soloRuta(x.pagina) : '';
  if (ruta && c.venta.includes(ruta)) return 3;
  const textos = [x.busqueda ?? '', ruta].map(plano);
  if (textos.some((t) => contiene(t, c.fuera))) return 0;
  return textos.some((t) => contiene(t, c.temas)) ? 2 : 1;
}

interface Ordenable {
  clicsExtra: number;
  nivel?: Nivel;
  datos?: Record<string, unknown>;
}

/** Buyer first, then clicks. Between two buyer rows with the same clicks (often 0), the one more people see. */
export function porValor(a: Ordenable, b: Ordenable): number {
  const na = a.nivel ?? 1;
  const nb = b.nivel ?? 1;
  const imp = (x: Ordenable) => Number(x.datos?.impresiones) || 0;
  return nb - na || b.clicsExtra - a.clicsExtra || (na >= 2 ? imp(b) - imp(a) : 0);
}
