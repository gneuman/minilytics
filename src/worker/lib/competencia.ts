/**
 * Competencia (INT-2287): de qué búsquedas viven los 3 competidores orgánicos más cercanos y cuáles
 * le faltan al sitio. Idea de OpenSEO (competitor-analysis / competitive-landscape, MIT), con
 * DataForSEO Labs. Aquí solo la lógica pura; las llamadas son de ../competencia.ts.
 */
import type { ReporteEntrada } from '../reportes';

/** Competitors per run, and searches read per domain (Labs charges per row returned). */
export const MAX_COMPETIDORES = 3;
export const FILAS_POR_DOMINIO = 200;
/** DataForSEO Labs, Nov 2026: per task + per item (USD). Worst case of a run: 1 + 4 tasks. */
export const MAXIMO_COMPETENCIA_USD = Math.round((5 * 0.012 + (20 + 4 * FILAS_POR_DOMINIO) * 0.00012) * 1000) / 1000;

/**
 * Platforms that rank for everything and aren't a competitor you can learn from. Without this list
 * the «competitors» of any blog are YouTube, Wikipedia and Facebook.
 */
const PLATAFORMAS = [
  'youtube.com', 'wikipedia.org', 'facebook.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'reddit.com', 'quora.com', 'amazon.com',
  'amazon.com.mx', 'mercadolibre.com.mx', 'pinterest.com', 'tiktok.com', 'medium.com', 'google.com', 'apple.com', 'microsoft.com', 'github.com',
  'blogspot.com', 'wordpress.com', 'indeed.com', 'glassdoor.com', 'yelp.com', 'tripadvisor.com', 'gob.mx', 'gov', 'support.google.com',
];
const esPlataforma = (d: string) => PLATAFORMAS.some((p) => d === p || d.endsWith('.' + p));

export interface Candidato {
  dominio: string;
  /** Searches both domains rank for. */
  enComun: number;
}

/** Reads dataforseo_labs/google/competitors_domain/live and keeps the closest real competitors. */
export function escogerCompetidores(r: any, propio: string, max = MAX_COMPETIDORES): Candidato[] {
  const yo = propio.replace(/^www\./, '');
  return ((r?.items ?? []) as any[])
    .map((x) => ({ dominio: String(x?.domain ?? '').replace(/^www\./, '').toLowerCase(), enComun: Number(x?.intersections) || 0 }))
    .filter((x) => x.dominio && x.dominio !== yo && !esPlataforma(x.dominio) && x.enComun > 0)
    .sort((a, b) => b.enComun - a.enComun)
    .slice(0, max);
}

export interface Rankeo {
  keyword: string;
  posicion: number;
  volumen: number | null;
  dificultad: number | null;
  url: string | null;
}

/** Reads dataforseo_labs/google/ranked_keywords/live. */
export function leerRankeos(r: any): Rankeo[] {
  return ((r?.items ?? []) as any[])
    .map((x) => ({
      keyword: String(x?.keyword_data?.keyword ?? '').trim().toLowerCase(),
      posicion: Number(x?.ranked_serp_element?.serp_item?.rank_group) || 0,
      volumen: typeof x?.keyword_data?.keyword_info?.search_volume === 'number' ? x.keyword_data.keyword_info.search_volume : null,
      dificultad: typeof x?.keyword_data?.keyword_properties?.keyword_difficulty === 'number' ? x.keyword_data.keyword_properties.keyword_difficulty : null,
      url: x?.ranked_serp_element?.serp_item?.relative_url ?? x?.ranked_serp_element?.serp_item?.url ?? null,
    }))
    .filter((x) => x.keyword && x.posicion > 0);
}

export interface Hueco {
  keyword: string;
  volumen: number | null;
  dificultad: number | null;
  /** Best competitor for it. */
  quien: string;
  posicion: number;
  /** How many of the competitors are in the top 10 for it. */
  cuantos: number;
  /** The site's own position, when it ranks but below 20. */
  tuPosicion: number | null;
}

/**
 * Searches where at least one competitor is in the top 10 and the site isn't in the top 20.
 * Ordered by how many competitors have it (a shared theme matters more), then by volume.
 */
export function huecos(propias: Rankeo[], competidores: { dominio: string; rankeos: Rankeo[] }[]): Hueco[] {
  const mia = new Map(propias.map((r) => [r.keyword, r.posicion]));
  const por = new Map<string, Hueco>();
  for (const c of competidores) {
    for (const r of c.rankeos) {
      if (r.posicion > 10) continue;
      const tu = mia.get(r.keyword) ?? null;
      if (tu !== null && tu <= 20) continue;
      const h = por.get(r.keyword);
      if (!h) por.set(r.keyword, { keyword: r.keyword, volumen: r.volumen, dificultad: r.dificultad, quien: c.dominio, posicion: r.posicion, cuantos: 1, tuPosicion: tu });
      else {
        h.cuantos++;
        if (r.posicion < h.posicion) Object.assign(h, { quien: c.dominio, posicion: r.posicion });
        if (h.volumen == null) h.volumen = r.volumen;
      }
    }
  }
  return [...por.values()].sort((a, b) => b.cuantos - a.cuantos || (b.volumen ?? -1) - (a.volumen ?? -1));
}

/** Searches the site already wins against all of them: it's in the top 10 and no competitor is above it. */
export function ventajas(propias: Rankeo[], competidores: { dominio: string; rankeos: Rankeo[] }[]): Rankeo[] {
  const mejor = new Map<string, number>();
  for (const c of competidores) for (const r of c.rankeos) mejor.set(r.keyword, Math.min(mejor.get(r.keyword) ?? 99, r.posicion));
  return propias.filter((r) => r.posicion <= 10 && r.posicion < (mejor.get(r.keyword) ?? 99)).sort((a, b) => (b.volumen ?? -1) - (a.volumen ?? -1));
}

export interface DatosCompetencia {
  hoy: string;
  mesNombre: string;
  dominio: string;
  competidores: (Candidato & { palabras: number; top10: number })[];
  propias: Rankeo[];
  huecos: Hueco[];
  ventajas: Rankeo[];
}

const fmt = (n: number) => n.toLocaleString('es-MX');

export function reporteCompetencia(d: DatosCompetencia): ReporteEntrada {
  const top10 = d.propias.filter((r) => r.posicion <= 10).length;
  const volHuecos = d.huecos.slice(0, 20).reduce((s, h) => s + (h.volumen ?? 0), 0);
  const bloques: Record<string, unknown>[] = [
    {
      tipo: 'cifras',
      titulo: `${d.dominio} contra sus competidores en ${d.mesNombre}`,
      items: [
        { etiqueta: 'Tus búsquedas en el top 10', valor: fmt(top10), detalle: `de ${fmt(d.propias.length)} donde sales`, tono: 'nota' },
        { etiqueta: 'Búsquedas que te faltan', valor: fmt(d.huecos.length), detalle: 'un competidor en el top 10 y tú fuera del top 20', tono: d.huecos.length ? 'alerta' : 'bien' },
        { etiqueta: 'Búsquedas al mes en las 20 primeras', valor: fmt(volHuecos), detalle: 'lo que se buscan las que te faltan', tono: 'nota' },
        { etiqueta: 'Donde les ganas a todos', valor: fmt(d.ventajas.length), detalle: 'top 10 y arriba de los 3', tono: d.ventajas.length ? 'bien' : 'nota' },
      ],
    },
    {
      tipo: 'tabla',
      titulo: 'Tus competidores en Google',
      columnas: ['Sitio', 'Búsquedas en común', 'Búsquedas donde sale', 'En el top 10'],
      filas: d.competidores.map((c) => [c.dominio, c.enComun, c.palabras, c.top10]),
      pie: 'Los que salen en Google en las mismas búsquedas que tú. Se dejan fuera las plataformas (YouTube, Wikipedia, redes, marketplaces).',
    },
  ];
  if (d.huecos.length) {
    bloques.push({
      tipo: 'tabla',
      titulo: 'Lo que te falta, de lo que más comparten a lo que menos',
      columnas: ['Búsqueda', 'Búsquedas al mes', 'Dificultad', 'Quién sale', 'Tú'],
      filas: d.huecos.slice(0, 25).map((h) => [h.keyword, h.volumen ?? '—', h.dificultad ?? '—', `${h.quien} (#${h.posicion})${h.cuantos > 1 ? ` y ${h.cuantos - 1} más` : ''}`, h.tuPosicion ? `#${h.tuPosicion}` : 'no sales']),
      pie: 'Dificultad de 0 a 100: menos de 30 se puede ganar con un buen artículo. Las que comparten varios competidores son el tema del mercado, no la suerte de uno.',
    });
    const faciles = d.huecos.filter((h) => (h.dificultad ?? 100) < 30 && (h.volumen ?? 0) > 0).slice(0, 3);
    if (faciles.length)
      bloques.push({
        tipo: 'pasos',
        titulo: 'Las 3 para empezar',
        items: faciles.map((h) => ({ titulo: h.keyword, texto: `${fmt(h.volumen ?? 0)} búsquedas al mes, dificultad ${h.dificultad}. ${h.quien} sale #${h.posicion}: revisa su página y escribe una mejor.` })),
      });
  } else {
    bloques.push({ tipo: 'texto', titulo: 'Lo que te falta', texto: 'Ningún competidor está en el top 10 de una búsqueda donde tú no estés en el top 20.', tono: 'bien' });
  }
  if (d.ventajas.length) {
    bloques.push({
      tipo: 'tabla',
      titulo: 'Donde ya les ganas (cuídalas)',
      columnas: ['Búsqueda', 'Búsquedas al mes', 'Tu posición', 'Página'],
      filas: d.ventajas.slice(0, 10).map((r) => [r.keyword, r.volumen ?? '—', r.posicion, r.url ?? '—']),
    });
  }
  return {
    tipo: 'competencia',
    titulo: `Competencia de ${d.mesNombre}`,
    fecha: d.hoy,
    resumen: d.competidores.length
      ? `Contra ${d.competidores.map((c) => c.dominio).join(', ')}: te faltan ${fmt(d.huecos.length)} búsquedas donde ellos salen en el top 10; les ganas en ${fmt(d.ventajas.length)}.`
      : 'DataForSEO no encontró competidores que salgan en tus mismas búsquedas.',
    // Never the DataForSEO cost: clients read this report.
    fuentes: `DataForSEO Labs (Google México, español): competidores orgánicos y hasta ${FILAS_POR_DOMINIO} búsquedas por sitio, de la de más volumen a la de menos.`,
    bloques,
  };
}
