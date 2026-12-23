/**
 * Páginas que suben y bajan: cada página de Search Console con sus últimas 10 semanas, los últimos
 * 28 días contra los 28 anteriores y qué conviene hacer con ella. Las semanas son bloques de 7 días
 * hacia atrás desde el último día definitivo, así las últimas 4 barras suman justo los 28 días de la
 * tabla. Funciones puras, sin D1 ni Google.
 */
import { normalizar, resolver, type Redirect } from './redirects';
import { sumarDias, type Semana } from './semanas';

export const SEMANAS = 10;
/** Menos apariciones que esto en los dos periodos: el porcentaje es ruido, no tendencia. */
export const MIN_IMPRESIONES = 30;
const CAMBIO_IMPRESIONES = 0.2;
const CAMBIO_CLICS = 0.3;
const MIN_CLICS = 5;
/** Un cambio publicado se mide a los 28 días más los 3 que tarda Search Console. */
export const DIAS_MEDICION = 31;

export function bloques(ultimoDia: string, n = SEMANAS): Semana[] {
  return Array.from({ length: n }, (_, i) => {
    const fin = sumarDias(ultimoDia, -7 * (n - 1 - i));
    return { inicio: sumarDias(fin, -6), fin };
  });
}

export interface FilaGsc {
  keys: string[];
  clicks: number;
  impressions: number;
  position: number;
}
/** Una página con [impresiones, clics, posición] por semana, de la más vieja a la más nueva. */
export interface PaginaSemanas {
  pagina: string;
  semanas: [number, number, number][];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Junta las respuestas de cada semana por página; una URL con 301 suma en su destino final. */
export function juntarSemanas(porSemana: FilaGsc[][], dominio: string, redirects: Redirect[] = []): PaginaSemanas[] {
  const mapa = new Map(redirects.map((r) => [r.desde, r.hacia]));
  const paginas = new Map<string, [number, number, number][]>();
  porSemana.forEach((filas, i) => {
    for (const f of filas) {
      const { destino } = resolver(mapa, normalizar(f.keys[0], dominio));
      let s = paginas.get(destino);
      if (!s) paginas.set(destino, (s = porSemana.map(() => [0, 0, 0])));
      const [imp, clics, pos] = s[i];
      const total = imp + f.impressions;
      s[i] = [total, clics + f.clicks, total ? (pos * imp + f.position * f.impressions) / total : 0];
    }
  });
  return [...paginas].map(([pagina, semanas]) => ({ pagina, semanas: semanas.map(([i, c, p]) => [i, c, r2(p)]) }));
}

export type Tendencia = 'sube' | 'baja' | 'nueva' | 'estable' | 'pocos_datos';
export type Estado = 'pagina1' | 'pagina2' | 'lejos' | 'sin_aparecer';

export interface Periodo {
  impresiones: number;
  clics: number;
  posicion: number | null;
}
export interface PaginaTendencia {
  pagina: string;
  estado: Estado;
  tendencia: Tendencia;
  actual: Periodo;
  anterior: Periodo;
  /** Impresiones ganadas o perdidas contra los 28 días anteriores. */
  cambio: number;
  /** El mismo cambio en %, o null si antes no aparecía. */
  cambioPct: number | null;
  /** Impresiones de cada semana, de la más vieja a la más nueva. */
  semanas: number[];
  /** Qué conviene hacer, según qué fue lo que se movió. */
  sugerencia: string | null;
  /** El último cambio registrado en la página, si todavía se está midiendo. */
  enMedicion: { dia: string; que: string } | null;
}

function sumar(semanas: [number, number, number][]): Periodo {
  let impresiones = 0;
  let clics = 0;
  let pos = 0;
  for (const [i, c, p] of semanas) {
    impresiones += i;
    clics += c;
    pos += p * i;
  }
  return { impresiones, clics, posicion: impresiones ? r1(pos / impresiones) : null };
}

/** Mismos cortes que los tramos de oportunidades.ts. */
export const estadoDe = (pos: number | null): Estado => (pos === null ? 'sin_aparecer' : pos < 10.5 ? 'pagina1' : pos < 20.5 ? 'pagina2' : 'lejos');

export function tendenciaDe(a: Periodo, b: Periodo, aparecioAntes: boolean): Tendencia {
  if (Math.max(a.impresiones, b.impresiones) < MIN_IMPRESIONES) return 'pocos_datos';
  if (!b.impresiones && !aparecioAntes) return 'nueva';
  // Los clics mandan: perder apariciones que no traían visitas mientras suben los clics no es bajar.
  const clics = a.clics - b.clics;
  if (Math.abs(clics) >= MIN_CLICS && Math.abs(clics) >= b.clics * CAMBIO_CLICS) return clics > 0 ? 'sube' : 'baja';
  const imp = a.impresiones - b.impresiones;
  if (Math.abs(imp) >= b.impresiones * CAMBIO_IMPRESIONES) return imp > 0 ? 'sube' : 'baja';
  return 'estable';
}

export function sugerenciaDe(t: Tendencia, a: Periodo, b: Periodo): string | null {
  if (t === 'baja') {
    if (!a.impresiones) return 'Dejó de aparecer en Google: revisa que siga viva e indexada.';
    if (a.posicion !== null && b.posicion !== null && a.posicion - b.posicion >= 1)
      return `Perdió lugares (de ${b.posicion} a ${a.posicion}): actualiza el contenido y enlázala desde otras páginas.`;
    if (a.impresiones < b.impresiones * (1 - CAMBIO_IMPRESIONES))
      return 'Aparece menos en el mismo lugar: revisa qué búsquedas perdió o si el tema se busca menos.';
    return 'Aparece casi igual pero le dan menos clic: mejora el título y la descripción.';
  }
  if (t === 'sube' || t === 'nueva') {
    const e = estadoDe(a.posicion);
    if (e === 'pagina2') return 'Está cerca de la página 1: refuerza el contenido y enlázala desde otras.';
    if (e === 'lejos') return 'Google la empieza a mostrar, pero lejos: amplía el contenido.';
    if (a.impresiones >= 200 && a.clics / a.impresiones < 0.01) return 'Ya está en la página 1 pero casi nadie le da clic: mejora el título y la descripción.';
    return 'Va bien: crea contenido relacionado que la enlace.';
  }
  return null;
}

export function analizarPaginas(paginas: PaginaSemanas[], cambios: { url: string; dia: string; que: string }[], dominio: string, hoy: string): PaginaTendencia[] {
  const desde = sumarDias(hoy, -DIAS_MEDICION);
  const ultimo = new Map<string, { dia: string; que: string }>();
  for (const c of cambios) {
    const k = normalizar(c.url, dominio);
    if (c.dia > desde && c.dia > (ultimo.get(k)?.dia ?? '')) ultimo.set(k, { dia: c.dia, que: c.que });
  }
  return paginas
    .map(({ pagina, semanas }): PaginaTendencia => {
      const actual = sumar(semanas.slice(-4));
      const anterior = sumar(semanas.slice(-8, -4));
      const tendencia = tendenciaDe(actual, anterior, semanas.slice(0, -4).some(([i]) => i > 0));
      const cambio = actual.impresiones - anterior.impresiones;
      return {
        pagina,
        estado: estadoDe(actual.posicion),
        tendencia,
        actual,
        anterior,
        cambio,
        cambioPct: anterior.impresiones ? r1((cambio / anterior.impresiones) * 100) : null,
        semanas: semanas.map(([i]) => i),
        sugerencia: sugerenciaDe(tendencia, actual, anterior),
        enMedicion: ultimo.get(pagina) ?? null,
      };
    })
    .filter((p) => p.actual.impresiones || p.anterior.impresiones)
    .sort((a, b) => Math.abs(b.cambio) - Math.abs(a.cambio) || b.actual.impresiones - a.actual.impresiones);
}
