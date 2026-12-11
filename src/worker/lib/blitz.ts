/**
 * Blitz semanal: one page per site gets the whole week's push until it reaches Google's top 3.
 * Idea from Illyism/seo-skills (MIT), blitz-seo, cut from a daily ritual to a weekly one.
 *
 * Candidates come only from Search Console (free): pages already indexed, averaging position 5 to 20
 * with real impressions. Gabriel picks which one sells; this only shortlists. Pure.
 */
export interface FilaPagina {
  key: string;
  clicks: number;
  impressions: number;
  position: number;
}

export interface Candidato {
  pagina: string;
  posicion: number;
  impresiones: number;
  clics: number;
  /** Clicks a top-3 spot would bring at a ~10% CTR, minus today's: the size of the prize. */
  clicsPorGanar: number;
}

export const MIN_IMPRESIONES = 30;

export function candidatosBlitz(filas: FilaPagina[], cuantos = 3): Candidato[] {
  return filas
    .filter((f) => f.position >= 5 && f.position <= 20 && f.impressions >= MIN_IMPRESIONES)
    .map((f) => ({
      pagina: f.key,
      posicion: Math.round(f.position * 10) / 10,
      impresiones: f.impressions,
      clics: f.clicks,
      clicsPorGanar: Math.max(0, Math.round(f.impressions * 0.1 - f.clicks)),
    }))
    .sort((a, b) => b.clicsPorGanar - a.clicsPorGanar || a.posicion - b.posicion)
    .slice(0, cuantos);
}
