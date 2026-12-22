/**
 * Every SEO change is judged after 28 days (Search Console needs ~3 more to report), against the
 * 28 days before it. A page with two changes in a row that did not go up is «atorada»: try something
 * else. Idea from iannuttall/seo (Apache-2.0); here the history is kept per site.
 */

export const DIAS_MEDIR = 28;
export const RETRASO_GSC = 3;

export const sumarDias = (dia: string, n: number) => new Date(Date.parse(dia + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/** The two windows for a change made on `dia`, and the first day it can be measured. */
export function ventanas(dia: string) {
  return {
    antes: { desde: sumarDias(dia, -DIAS_MEDIR), hasta: sumarDias(dia, -1) },
    despues: { desde: sumarDias(dia, 1), hasta: sumarDias(dia, DIAS_MEDIR) },
    listoEl: sumarDias(dia, DIAS_MEDIR + RETRASO_GSC),
  };
}

export interface Medida {
  clics: number;
  impresiones: number;
  posicion: number | null;
}

/** `poco_trafico`: no clear change, and too few clicks to say the change did nothing. */
export type Resultado = 'subio' | 'igual' | 'bajo' | 'poco_trafico';

/** Under this many clicks between both windows, "igual" can't be told from chance. */
export const MIN_CLICS_JUICIO = 10;

/**
 * Clicks decide (Gabriel, 2026-12-21): 2 clicks or more and at least 20%. Impressions don't count: they also grow
 * when a page falls and Google shows it in searches nobody opens. Same rule as scripts/seo-medir.mjs of gnb-website.
 */
export function resultado(antes: Medida, despues: Medida): { resultado: Resultado; por: 'clics'; cambio: number | null } {
  const dif = despues.clics - antes.clics;
  const seMovio = Math.abs(dif) >= Math.max(2, antes.clics * 0.2);
  return {
    resultado: seMovio ? (dif > 0 ? 'subio' : 'bajo') : antes.clics + despues.clics < MIN_CLICS_JUICIO ? 'poco_trafico' : 'igual',
    por: 'clics',
    cambio: antes.clics ? Math.round((dif / antes.clics) * 1000) / 10 : null,
  };
}

type Medicion = { antes: Medida; despues: Medida } & ReturnType<typeof resultado>;

/** A stored measurement judged with today's rule: the numbers are kept, so old and new changes use the same one. */
export function juzgar(medicion: string | null, guardado: Resultado | null): { medicion: Medicion | null; resultado: Resultado | null } {
  if (!medicion) return { medicion: null, resultado: guardado };
  const m = JSON.parse(medicion) as Partial<Medicion>;
  if (!m.antes || !m.despues) return { medicion: m as Medicion, resultado: guardado };
  const r = resultado(m.antes, m.despues);
  return { medicion: { antes: m.antes, despues: m.despues, ...r }, resultado: r.resultado };
}

/** URLs whose last two judged changes did not go up. One without enough traffic says nothing, so it is skipped. */
export function atoradas(cambios: { url: string; dia: string; resultado: Resultado | null }[]): string[] {
  const por = new Map<string, Resultado[]>();
  for (const c of [...cambios].sort((a, b) => (a.dia < b.dia ? 1 : -1))) {
    if (!c.resultado || c.resultado === 'poco_trafico') continue;
    por.set(c.url, [...(por.get(c.url) ?? []), c.resultado]);
  }
  return [...por].filter(([, r]) => r.length >= 2 && r[0] !== 'subio' && r[1] !== 'subio').map(([u]) => u);
}
