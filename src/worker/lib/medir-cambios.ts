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

export type Resultado = 'subio' | 'igual' | 'bajo';

/** Clicks decide when there are enough (20+ between both windows); otherwise impressions. ±15% is «igual». */
export function resultado(antes: Medida, despues: Medida): { resultado: Resultado; por: 'clics' | 'impresiones'; cambio: number | null } {
  const porClics = antes.clics + despues.clics >= 20;
  const a = porClics ? antes.clics : antes.impresiones;
  const d = porClics ? despues.clics : despues.impresiones;
  const cambio = a ? (d - a) / a : d > 0 ? 1 : 0;
  return {
    resultado: cambio > 0.15 ? 'subio' : cambio < -0.15 ? 'bajo' : 'igual',
    por: porClics ? 'clics' : 'impresiones',
    cambio: a ? Math.round(cambio * 1000) / 10 : null,
  };
}

/** URLs whose last two measured changes did not go up. */
export function atoradas(cambios: { url: string; dia: string; resultado: Resultado | null }[]): string[] {
  const por = new Map<string, Resultado[]>();
  for (const c of [...cambios].sort((a, b) => (a.dia < b.dia ? 1 : -1))) {
    if (!c.resultado) continue;
    por.set(c.url, [...(por.get(c.url) ?? []), c.resultado]);
  }
  return [...por].filter(([, r]) => r.length >= 2 && r[0] !== 'subio' && r[1] !== 'subio').map(([u]) => u);
}
