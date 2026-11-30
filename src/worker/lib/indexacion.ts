/**
 * Google's URL Inspection answer, labelled so a person knows what to do: arreglar (fix it in the
 * site), revisar (look at the content), esperado (Google is right) or indexada. The labels follow
 * iannuttall/seo (Apache-2.0): 404s and redirects are normal and never something to block or
 * send to the home page.
 */

export type Etiqueta = 'arreglar' | 'revisar' | 'esperado' | 'indexada';

export interface Inspeccion {
  verdict?: string;
  coverageState?: string;
  robotsTxtState?: string;
  indexingState?: string;
  pageFetchState?: string;
  googleCanonical?: string;
  userCanonical?: string;
  lastCrawlTime?: string;
}

const norm = (u?: string) => (u ?? '').replace(/\/$/, '').toLowerCase();

export function etiquetar(r: Inspeccion, { importa = false } = {}): { etiqueta: Etiqueta; razon: string } {
  const cov = r.coverageState ?? '';
  if (r.robotsTxtState === 'DISALLOWED' || r.indexingState === 'BLOCKED_BY_ROBOTS_TXT') return { etiqueta: 'arreglar', razon: 'robots.txt la bloquea' };
  if (r.indexingState && r.indexingState !== 'INDEXING_ALLOWED' && r.indexingState !== 'INDEXING_STATE_UNSPECIFIED')
    return { etiqueta: importa ? 'arreglar' : 'esperado', razon: 'Tiene noindex' };
  if (r.pageFetchState && ['SOFT_404', 'SERVER_ERROR', 'ACCESS_DENIED', 'ACCESS_FORBIDDEN', 'BLOCKED_4XX', 'INTERNAL_CRAWL_ERROR', 'INVALID_URL', 'REDIRECT_ERROR', 'BLOCKED_ROBOTS_TXT'].includes(r.pageFetchState))
    return { etiqueta: 'arreglar', razon: `Google no la pudo leer (${r.pageFetchState})` };
  if (r.pageFetchState === 'NOT_FOUND') return { etiqueta: importa ? 'arreglar' : 'esperado', razon: 'Da 404' };
  if (r.verdict === 'PASS') {
    if (r.userCanonical && r.googleCanonical && norm(r.userCanonical) !== norm(r.googleCanonical))
      return { etiqueta: 'revisar', razon: `Indexada, pero Google escogió otra canónica: ${r.googleCanonical}` };
    return { etiqueta: 'indexada', razon: cov || 'Indexada' };
  }
  if (/redirect|alternate|alternativa|redirecci/i.test(cov)) return { etiqueta: 'esperado', razon: cov };
  if (/duplicate|duplicad/i.test(cov)) return { etiqueta: 'arreglar', razon: cov };
  return { etiqueta: 'revisar', razon: cov || 'Sin indexar' };
}

export interface Fila {
  url: string;
  fecha: string;
  etiqueta: Etiqueta;
  razon: string;
}

/** Latest check per URL, with the label before it. `nuevo` = it moved to arreglar or revisar. */
export function ultimas(filas: Fila[]) {
  const por = new Map<string, Fila[]>();
  for (const f of filas) por.set(f.url, [...(por.get(f.url) ?? []), f]);
  const orden: Record<Etiqueta, number> = { arreglar: 0, revisar: 1, esperado: 2, indexada: 3 };
  return [...por.values()]
    .map((l) => {
      l.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
      const [hoy, antes] = l;
      return {
        ...hoy,
        antes: antes?.etiqueta ?? null,
        nuevo: (hoy.etiqueta === 'arreglar' || hoy.etiqueta === 'revisar') && antes?.etiqueta !== hoy.etiqueta,
      };
    })
    .sort((a, b) => orden[a.etiqueta] - orden[b.etiqueta] || Number(b.nuevo) - Number(a.nuevo) || a.url.localeCompare(b.url));
}
