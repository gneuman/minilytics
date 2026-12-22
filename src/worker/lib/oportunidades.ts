/**
 * Search Console opportunities, from the site's own data (no estimates): searches close to the first
 * places, titles that get fewer clicks than the site's own curve, pages losing clicks and two pages
 * fighting for the same search. Pure functions over Search Console rows (query × page), so they test
 * without Google.
 *
 * The ideas (and some thresholds) come from iannuttall/seo (Apache-2.0, https://github.com/iannuttall/seo):
 * striking distance, CTR underperformers against the site's own CTR curve, decay and cannibalization.
 */

import { nivelDe, porValor, type Comprador, type Nivel } from './comprador';

export interface Fila {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  position: number;
}

export interface Busqueda {
  busqueda: string;
  clics: number;
  impresiones: number;
  ctr: number;
  posicion: number;
  /** Pages that show for it, most impressions first. */
  paginas: { pagina: string; impresiones: number; clics: number; posicion: number }[];
}

export type Tramo = '1-3' | '4-6' | '7-10' | '11-20' | '21+';
export const TRAMOS: Tramo[] = ['1-3', '4-6', '7-10', '11-20', '21+'];

/** Used for a band where the site has too few impressions to trust its own number. */
export const CURVA_GENERICA: Record<Tramo, number> = { '1-3': 0.2, '4-6': 0.06, '7-10': 0.025, '11-20': 0.01, '21+': 0.003 };
const MIN_IMPRESIONES_TRAMO = 300;

export const tramoDe = (pos: number): Tramo => (pos < 3.5 ? '1-3' : pos < 6.5 ? '4-6' : pos < 10.5 ? '7-10' : pos < 20.5 ? '11-20' : '21+');

const r1 = (n: number) => Math.round(n * 10) / 10;
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Brand words from the domain ("gabrielneuman.com" → ["gabrielneuman", "gabriel neuman"] when given as extra). */
export function marcasDe(dominio: string, extra: string[] = []): string[] {
  const base = dominio.toLowerCase().replace(/^www\./, '').split('.')[0];
  return [...new Set([base, ...extra.map((m) => m.toLowerCase().trim())].filter((m) => m.length >= 3))];
}

export const esMarca = (q: string, marcas: string[]) => {
  const t = q.toLowerCase();
  const junto = t.replace(/\s+/g, '');
  return marcas.some((m) => t.includes(m) || junto.includes(m.replace(/\s+/g, '')));
};

export function porBusqueda(filas: Fila[]): Busqueda[] {
  type Pag = { c: number; i: number; p: number };
  const m = new Map<string, { clics: number; imp: number; posImp: number; paginas: Map<string, Pag> }>();
  for (const f of filas) {
    if (!f.query || !(f.impressions > 0)) continue;
    const b = m.get(f.query) ?? { clics: 0, imp: 0, posImp: 0, paginas: new Map<string, Pag>() };
    b.clics += f.clicks;
    b.imp += f.impressions;
    b.posImp += f.position * f.impressions;
    // The same path on two hosts (www and not) is one page, not two competing.
    const pg = b.paginas.get(f.page) ?? { c: 0, i: 0, p: 0 };
    pg.c += f.clicks;
    pg.i += f.impressions;
    pg.p += f.position * f.impressions;
    b.paginas.set(f.page, pg);
    m.set(f.query, b);
  }
  return [...m].map(([busqueda, b]) => ({
    busqueda,
    clics: b.clics,
    impresiones: b.imp,
    ctr: r4(b.clics / b.imp),
    posicion: r1(b.posImp / b.imp),
    paginas: [...b.paginas]
      .map(([pagina, x]) => ({ pagina, impresiones: x.i, clics: x.c, posicion: r1(x.p / x.i) }))
      .sort((x, y) => y.impresiones - x.impresiones),
  }));
}

export interface Curva {
  tramos: { tramo: Tramo; ctr: number; impresiones: number; fuente: 'sitio' | 'generica' }[];
  de: (pos: number) => number;
}

/** The site's own CTR by position band (searches only, brand left out). */
export function curvaCtr(busquedas: Busqueda[]): Curva {
  const acc = new Map<Tramo, { c: number; i: number }>(TRAMOS.map((t) => [t, { c: 0, i: 0 }]));
  for (const b of busquedas) {
    const a = acc.get(tramoDe(b.posicion))!;
    a.c += b.clics;
    a.i += b.impresiones;
  }
  const tramos = TRAMOS.map((tramo) => {
    const a = acc.get(tramo)!;
    const propia = a.i >= MIN_IMPRESIONES_TRAMO;
    return { tramo, ctr: r4(propia ? a.c / a.i : CURVA_GENERICA[tramo]), impresiones: a.i, fuente: propia ? ('sitio' as const) : ('generica' as const) };
  });
  const map = new Map(tramos.map((t) => [t.tramo, t.ctr]));
  return { tramos, de: (pos) => map.get(tramoDe(pos))! };
}

export interface Opciones {
  marcas?: string[];
  /** Minimum impressions in the period for a search to count (default 30). */
  minImpresiones?: number;
  limite?: number;
  /** Keys already dismissed ("tipo:clave"): never suggested again. */
  descartes?: Set<string>;
  /** Who buys on this site. Without it every action is level 1 and the order is by clicks. */
  comprador?: Comprador | null;
}

/** Few people search what a buyer searches: 30 impressions would hide it. */
const MIN_COMPRADOR = 10;

export interface Accion {
  tipo: 'casi_primera' | 'ctr_bajo' | 'se_apaga' | 'canibalizacion';
  clave: string;
  pagina: string | null;
  busqueda: string | null;
  /** Extra clicks over the same span as the data (`dias`) if it works, from the site's own curve (an estimate, not a promise). */
  clicsExtra: number;
  /** 3 = page that sells, 2 = customer's topic, 1 = neutral, 0 = never buys here. */
  nivel?: Nivel;
  que: string;
  datos: Record<string, unknown>;
}

/**
 * `actual` and `anterior` are query × page rows of two equal periods. `paginas` (page-only rows) is
 * better for the page totals, because Search Console hides rare searches from query rows.
 */
export function analizar(actual: Fila[], anterior: Fila[], o: Opciones = {}, paginas?: { actual: Fila[]; anterior: Fila[] }) {
  const marcas = o.marcas ?? [];
  const min = o.minImpresiones ?? 30;
  const limite = o.limite ?? 20;
  const fuera = o.descartes ?? new Set<string>();
  const todas = porBusqueda(actual);
  const sinMarca = todas.filter((b) => !esMarca(b.busqueda, marcas));
  const curva = curvaCtr(sinMarca);
  const top3 = curva.tramos[0].ctr;
  const nivel = (pagina: string | null, busqueda: string | null) => nivelDe(o.comprador, { pagina, busqueda });
  const alcanza = (b: Busqueda, normal: number) =>
    b.impresiones >= (nivel(b.paginas[0]?.pagina ?? null, b.busqueda) >= 2 ? Math.min(normal, MIN_COMPRADOR) : normal);
  const conNivel = (a: Accion): Accion => ({ ...a, nivel: nivel(a.pagina, a.busqueda) });
  const vivo = (a: Accion) => !fuera.has(`${a.tipo}:${a.clave}`);

  // 1. Close to the top: average position 4–20 with impressions. Moving it to the top 3 is worth the most.
  const casiPrimera: Accion[] = sinMarca
    .filter((b) => b.posicion >= 3.5 && b.posicion <= 20.5 && alcanza(b, min))
    .map((b) => ({
      tipo: 'casi_primera' as const,
      clave: b.busqueda,
      pagina: b.paginas[0]?.pagina ?? null,
      busqueda: b.busqueda,
      clicsExtra: Math.max(0, Math.round(b.impresiones * (top3 - b.ctr))),
      que: `Subir «${b.busqueda}» de la posición ${b.posicion} al top 3: mencionarla en título, H1 y una sección que la conteste, y ligar a la página desde otras.`,
      datos: { impresiones: b.impresiones, clics: b.clics, ctr: b.ctr, posicion: b.posicion },
    }))
    .filter(vivo)
    .map(conNivel)
    .sort(porValor)
    .slice(0, limite);

  // 2. Low CTR: already on page one, but gets under half the clicks the site gets at that position.
  const ctrBajo: Accion[] = sinMarca
    .filter((b) => b.posicion <= 10.5 && alcanza(b, Math.max(50, min)) && b.ctr < curva.de(b.posicion) * 0.5)
    .map((b) => {
      const esperado = curva.de(b.posicion);
      return {
        tipo: 'ctr_bajo' as const,
        clave: b.busqueda,
        pagina: b.paginas[0]?.pagina ?? null,
        busqueda: b.busqueda,
        clicsExtra: Math.round(b.impresiones * (esperado - b.ctr)),
        que: `Reescribir título y descripción de la página para «${b.busqueda}»: ya está en la posición ${b.posicion} pero su CTR es ${(b.ctr * 100).toFixed(1)}% contra ${(esperado * 100).toFixed(1)}% del sitio en esa posición.`,
        datos: { impresiones: b.impresiones, clics: b.clics, ctr: b.ctr, ctrEsperado: esperado, posicion: b.posicion },
      };
    })
    .filter(vivo)
    .map(conNivel)
    .sort(porValor)
    .slice(0, limite);

  // 3. Losing clicks: pages that lost 30% of their clicks (5 or more) or 40% of their impressions (from 100+).
  const pag = (filas: Fila[]) => {
    const m = new Map<string, { c: number; i: number; p: number }>();
    for (const f of filas) {
      const a = m.get(f.page) ?? { c: 0, i: 0, p: 0 };
      a.c += f.clicks;
      a.i += f.impressions;
      a.p += f.position * f.impressions;
      m.set(f.page, a);
    }
    return m;
  };
  const pa = pag(paginas?.actual ?? actual);
  const pb = pag(paginas?.anterior ?? anterior);
  const seApagan: Accion[] = [...pb]
    .map(([pagina, antes]) => {
      const hoy = pa.get(pagina) ?? { c: 0, i: 0, p: 0 };
      return { pagina, antes, hoy, perdidos: antes.c - hoy.c };
    })
    .filter(
      ({ antes, hoy, perdidos }) =>
        (perdidos >= 5 && hoy.c <= antes.c * 0.7) || (antes.i >= 100 && hoy.i <= antes.i * 0.6),
    )
    .map(({ pagina, antes, hoy, perdidos }) => ({
      tipo: 'se_apaga' as const,
      clave: pagina,
      pagina,
      busqueda: null,
      clicsExtra: Math.max(0, perdidos),
      que: `Revisar ${pagina}: bajó de ${antes.c} a ${hoy.c} clics y de ${antes.i} a ${hoy.i} apariciones. Primero ver si sigue indexada; luego actualizar datos y fecha.`,
      datos: {
        clicsAntes: antes.c,
        clics: hoy.c,
        impresionesAntes: antes.i,
        impresiones: hoy.i,
        posicionAntes: antes.i ? r1(antes.p / antes.i) : null,
        posicion: hoy.i ? r1(hoy.p / hoy.i) : null,
      },
    }))
    .filter(vivo)
    .map(conNivel)
    .sort((a, b) => porValor(a, b) || (b.datos.impresionesAntes as number) - (a.datos.impresionesAntes as number))
    .slice(0, limite);

  // 4. Cannibalization: two or more pages, each with 10%+ of a search's impressions.
  const canibalizacion: Accion[] = sinMarca
    .filter((b) => alcanza(b, Math.max(50, min)))
    .map((b) => ({ b, peleando: b.paginas.filter((p) => p.impresiones / b.impresiones >= 0.1) }))
    .filter(({ peleando }) => peleando.length >= 2)
    .map(({ b, peleando }) => ({
      tipo: 'canibalizacion' as const,
      clave: b.busqueda,
      pagina: peleando[0].pagina,
      busqueda: b.busqueda,
      clicsExtra: Math.max(0, Math.round(b.impresiones * (curva.de(Math.min(...peleando.map((p) => p.posicion))) - b.ctr))),
      que: `Escoger una sola página para «${b.busqueda}» (${peleando.length} compiten): las otras ligan a ella con esas palabras, o se juntan con un 301.`,
      datos: {
        impresiones: b.impresiones,
        paginas: peleando.map((p) => ({ ...p, parte: r4(p.impresiones / b.impresiones) })),
      },
    }))
    .filter(vivo)
    .map(conNivel)
    .sort(porValor)
    .slice(0, limite);

  const acciones = [...casiPrimera, ...ctrBajo, ...seApagan, ...canibalizacion]
    .sort(porValor)
    .slice(0, limite);

  const total = (filas: Fila[]) => filas.reduce((s, f) => ({ c: s.c + f.clicks, i: s.i + f.impressions }), { c: 0, i: 0 });
  const t = total(paginas?.actual ?? actual);
  const tm = total(actual.filter((f) => esMarca(f.query, marcas)));
  return {
    totales: { clics: t.c, impresiones: t.i, busquedas: todas.length, paginas: pa.size, clicsMarca: tm.c, impresionesMarca: tm.i },
    curva: curva.tramos,
    acciones,
    casiPrimera,
    ctrBajo,
    seApagan,
    canibalizacion,
  };
}
