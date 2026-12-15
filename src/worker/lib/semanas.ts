/**
 * Semana a semana (idea tomada de seoskill.dev/results, reescrita): semanas completas de lunes a
 * domingo, búsquedas con y sin marca, visitas que llegan de asistentes de IA y, en cada semana, lo
 * que se cambió en el sitio y las actualizaciones de Google. Todo con datos que ya son gratis
 * (Search Console y la propia analítica): no gasta créditos de DataForSEO. Funciones puras.
 */

const DIA = 86_400_000;

export const sumarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);

/** Lunes de la semana del día (YYYY-MM-DD). */
export function lunesDe(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`).getUTCDay(); // 0 = domingo
  return sumarDias(dia, -((d + 6) % 7));
}

export interface Semana {
  inicio: string; // lunes
  fin: string; // domingo
}

/**
 * Las últimas `n` semanas completas (lunes a domingo) cuyo domingo ya tiene datos de Search
 * Console. `ultimoDia` es el último día con datos (Search Console tarda ~3 días).
 */
export function semanasCompletas(ultimoDia: string, n: number): Semana[] {
  const lunes = lunesDe(ultimoDia);
  // Si el último día es domingo, esa semana ya está completa.
  const ultimoDomingo = sumarDias(lunes, 6) === ultimoDia ? ultimoDia : sumarDias(lunes, -1);
  const out: Semana[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const fin = sumarDias(ultimoDomingo, -7 * i);
    out.push({ inicio: sumarDias(fin, -6), fin });
  }
  return out;
}

/**
 * Regex RE2 (la que acepta el filtro `includingRegex` de Search Console) que reconoce cada marca
 * con o sin espacios entre sus letras: «smartworkplaces» también encuentra «smart work places».
 */
export function regexMarcas(marcas: string[]): string | null {
  const limpias = [...new Set(marcas.map((m) => m.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter((m) => m.length >= 3))];
  if (!limpias.length) return null;
  return limpias.map((m) => [...m].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')).join('|');
}

/** Nombre corto de cada asistente; el resto de las fuentes de IA quedan en «Otras». */
export const ASISTENTES = ['ChatGPT', 'Gemini', 'Perplexity', 'Copilot', 'Claude'] as const;

export interface DiaGsc {
  date: string;
  clicks: number;
  impressions: number;
  position: number;
}
export interface DiaIa {
  dia: string;
  fuente: string;
  visitas: number;
}
export interface Anotacion {
  fecha: string;
  tipo: 'cambio' | 'google';
  texto: string;
  url?: string | null;
  fin?: string | null;
  link?: string | null;
}

export interface FilaSemana extends Semana {
  clics: number;
  impresiones: number;
  posicion: number | null;
  /** null si no se pudo leer la parte con marca. */
  clicsMarca: number | null;
  impresionesMarca: number | null;
  /** Total menos marca: incluye las búsquedas anónimas que Google no muestra. */
  clicsSinMarca: number | null;
  /** Días con datos de Search Console en la semana (7 = completa). */
  dias: number;
  ia: { total: number; porFuente: Record<string, number> };
  anotaciones: Anotacion[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function armarSemanas(semanas: Semana[], gsc: DiaGsc[], marca: DiaGsc[] | null, ia: DiaIa[], anotaciones: Anotacion[]): FilaSemana[] {
  return semanas.map((s) => {
    const dentro = (d: string) => d >= s.inicio && d <= s.fin;
    const g = gsc.filter((x) => dentro(x.date));
    const clics = g.reduce((a, x) => a + x.clicks, 0);
    const impresiones = g.reduce((a, x) => a + x.impressions, 0);
    const posImp = g.reduce((a, x) => a + x.position * x.impressions, 0);
    const m = marca?.filter((x) => dentro(x.date)) ?? null;
    const clicsMarca = m ? m.reduce((a, x) => a + x.clicks, 0) : null;
    const porFuente: Record<string, number> = {};
    let total = 0;
    for (const x of ia) {
      if (!dentro(x.dia)) continue;
      const k = (ASISTENTES as readonly string[]).includes(x.fuente) ? x.fuente : 'Otras';
      porFuente[k] = (porFuente[k] ?? 0) + x.visitas;
      total += x.visitas;
    }
    return {
      ...s,
      clics,
      impresiones,
      posicion: impresiones ? r1(posImp / impresiones) : null,
      clicsMarca,
      impresionesMarca: m ? m.reduce((a, x) => a + x.impressions, 0) : null,
      clicsSinMarca: clicsMarca === null ? null : Math.max(0, clics - clicsMarca),
      dias: g.length,
      ia: { total, porFuente },
      anotaciones: anotaciones.filter((a) => (a.tipo === 'google' ? a.fecha <= s.fin && (a.fin ?? a.fecha) >= s.inicio : dentro(a.fecha))),
    };
  });
}

const cambioPct = (a: number, b: number) => (a ? Math.round(((b - a) / a) * 1000) / 10 : null);

/**
 * Las últimas `k` semanas contra las `k` anteriores: misma ventana, mismos días de la semana.
 * Si una actualización de Google cae dentro, se avisa: el cambio puede no ser nuestro.
 */
export function antesDespues(filas: FilaSemana[], k = 4) {
  if (filas.length < 2 * k) return null;
  const despues = filas.slice(-k);
  const antes = filas.slice(-2 * k, -k);
  const suma = (fs: FilaSemana[], f: (x: FilaSemana) => number | null) => {
    const v = fs.map(f);
    return v.some((x) => x === null) ? null : (v as number[]).reduce((a, b) => a + b, 0);
  };
  const par = (f: (x: FilaSemana) => number | null) => {
    const a = suma(antes, f);
    const d = suma(despues, f);
    return { antes: a, despues: d, cambio: a === null || d === null ? null : cambioPct(a, d) };
  };
  const google = [...new Map([...antes, ...despues].flatMap((s) => s.anotaciones.filter((x) => x.tipo === 'google')).map((x) => [x.texto, x])).values()];
  return {
    semanas: k,
    antes: { desde: antes[0].inicio, hasta: antes[k - 1].fin },
    despues: { desde: despues[0].inicio, hasta: despues[k - 1].fin },
    clics: par((x) => x.clics),
    clicsSinMarca: par((x) => x.clicsSinMarca),
    clicsMarca: par((x) => x.clicsMarca),
    visitasIa: par((x) => x.ia.total),
    actualizacionesGoogle: google.map((x) => x.texto),
  };
}
