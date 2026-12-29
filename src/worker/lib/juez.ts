/**
 * El juez del cerebro de marketing, el mismo programa que `juez/juez.py` (gnb-website
 * `kits/cerebro-de-marketing/juez/juez.py`, versión 1.0) pasado a TypeScript para que corra dentro de Minilytics.
 * Es código, no IA: ningún agente lo edita ni discute lo que dice.
 *
 * Hace una sola pregunta por prueba: de todos los periodos normales del mismo largo que hubo antes, ¿cuántos
 * llegaron a lo que dio la prueba? Si casi ninguno, se ve real. Si muchos, todavía no se sabe.
 * Un día que falta es un día que no se sabe: nunca se vuelve cero.
 *
 * Si cambia el de Python, se cambia aquí igual y se regenera test/fixtures/juez-paridad.json con
 * `python3 scripts/cerebro/paridad.py` (test/juez.test.ts exige las mismas palabras y los mismos números).
 */

export const VERSION = '1.0';
export const HISTORIA = 365; // días hacia atrás que cuentan como "lo normal"
export const MINIMO = 60; // periodos normales completos que hacen falta para opinar
export const RARO = 0.05; // la prueba tiene que superar a 95 de cada 100 periodos normales
export const CAMBIO = 0.15; // y moverse al menos 15% contra la mediana, para que valga la pena
export const POCOS = 20; // menos de esto entre la prueba y lo normal: mide algo que pase más seguido
export const CORTE = 3; // días sin número para decir que una fuente se cortó

/** Un día como YYYY-MM-DD. Las cuentas se hacen en días enteros desde 1970 (UTC). */
export type Dia = string;
export type Serie = Map<Dia, number>;
export type Numeros = Map<string, Serie>;

export interface Prueba {
  id: string;
  fecha: Dia;
  que?: string;
  numero: string;
  espera: string;
  dias: number;
}

export interface Meta {
  meta: string;
  numero: string;
  cuenta?: string | null;
  inicio?: string | number | null;
  objetivo: string | number | null;
  fecha: string | null;
}

export type Respuesta =
  | 'TODAVÍA NO'
  | 'FALTAN DÍAS'
  | 'SIN HISTORIA'
  | 'MUY POCOS'
  | 'DIO MÁS DE LO NORMAL'
  | 'DIO MENOS DE LO NORMAL'
  | 'TODAVÍA NO SE SABE'
  | 'SIN DATOS';

const DIA_MS = 86_400_000;
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

export function esDia(s: unknown): s is Dia {
  if (typeof s !== 'string' || !RE_DIA.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z');
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
const aNum = (d: Dia) => Math.round(Date.parse(d + 'T00:00:00Z') / DIA_MS);
const aDia = (n: number): Dia => new Date(n * DIA_MS).toISOString().slice(0, 10);
export const sumarDias = (d: Dia, n: number): Dia => aDia(aNum(d) + n);
export const diasEntre = (a: Dia, b: Dia) => aNum(b) - aNum(a);

/** Como `{x:g}` de Python: hasta 6 cifras significativas, sin ceros de sobra. */
export function g(x: number): string {
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : x < 0 ? '-inf' : 'nan';
  if (x === 0) return '0';
  const exp = Math.floor(Math.log10(Math.abs(Number(x.toPrecision(6)))));
  if (exp < -4 || exp >= 6) {
    const [m, e] = x.toExponential(5).split('e');
    const mant = m.includes('.') ? m.replace(/\.?0+$/, '') : m;
    const n = Number(e);
    return `${mant}e${n < 0 ? '-' : '+'}${String(Math.abs(n)).padStart(2, '0')}`;
  }
  const s = x.toFixed(Math.max(0, 5 - exp));
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Redondeo al entero como Python (mitades al par). */
function redondeaPar(v: number): number {
  const r = Math.round(v);
  return Math.abs(v - Math.trunc(v)) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}
/** Como `{x:.0%}` y `{x:+.0%}` de Python. */
export function pct(x: number, signo = false): string {
  if (!Number.isFinite(x)) return (x > 0 ? (signo ? '+' : '') + 'inf' : '-inf') + '%';
  const n = redondeaPar(x * 100) || 0;
  return `${signo && n >= 0 ? '+' : ''}${n}%`;
}

export function mediana(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Suma de un periodo, o null si le falta algún día. */
export function suma(serie: Serie, inicio: Dia, dias: number): number | null {
  let total = 0;
  for (let i = 0; i < dias; i++) {
    const v = serie.get(sumarDias(inicio, i));
    if (v === undefined) return null;
    total += v;
  }
  return total;
}

function faltantes(serie: Serie, inicio: Dia, dias: number): Dia[] {
  const out: Dia[] = [];
  for (let i = 0; i < dias; i++) {
    const d = sumarDias(inicio, i);
    if (!serie.has(d)) out.push(d);
  }
  return out;
}

/** Devuelve [respuesta, detalle]. Las respuestas son siempre las mismas palabras. */
export function juzgar(serie: Serie, inicio: Dia, dias: number, espera: string, hoy: Dia): [Respuesta, string] {
  const fin = sumarDias(inicio, dias - 1);
  if (hoy <= fin) return ['TODAVÍA NO', `faltan ${diasEntre(hoy, fin) + 1} días; se revisa el ${sumarDias(fin, 1)}`];
  const huecos = faltantes(serie, inicio, dias);
  if (huecos.length) {
    const lista = huecos.slice(0, 5).join(', ') + (huecos.length > 5 ? ' y más' : '');
    return ['FALTAN DÍAS', `no hay número de ${lista}. Consíguelos; nunca los pongas en cero`];
  }
  const dio = suma(serie, inicio, dias) as number;
  const normales: number[] = [];
  for (let atras = dias; atras <= HISTORIA; atras++) {
    const s = suma(serie, sumarDias(inicio, -atras), dias);
    if (s !== null) normales.push(s);
  }
  if (normales.length < MINIMO) {
    return ['SIN HISTORIA', `hay ${normales.length} periodos normales completos y hacen falta ${MINIMO} (unos ${MINIMO + 2 * dias} días antes de la prueba)`];
  }
  const med = mediana(normales);
  if (dio + med < POCOS) {
    return ['MUY POCOS', `dio ${g(dio)} y lo normal es ${g(med)}: con tan poco no se distingue la suerte. Mide algo que pase más seguido`];
  }
  const arriba = normales.filter((s) => s >= dio).length;
  const abajo = normales.filter((s) => s <= dio).length;
  const cambio = med ? (dio - med) / med : Infinity;
  let cuenta = `dio ${g(dio)}; lo normal en ${dias} días es ${g(med)} (${pct(cambio, true)}); ${arriba} de ${normales.length} periodos normales llegaron hasta ahí`;
  let r: Respuesta;
  if (arriba / normales.length <= RARO && cambio >= CAMBIO) r = 'DIO MÁS DE LO NORMAL';
  else if (abajo / normales.length <= RARO && cambio <= -CAMBIO) {
    r = 'DIO MENOS DE LO NORMAL';
    cuenta = `dio ${g(dio)}; lo normal en ${dias} días es ${g(med)} (${pct(cambio, true)}); ${abajo} de ${normales.length} periodos normales bajaron hasta ahí`;
  } else return ['TODAVÍA NO SE SABE', cuenta + '. Puede ser suerte'];
  const esperado = (r === 'DIO MÁS DE LO NORMAL') === (espera === 'sube');
  return [r, cuenta + (esperado ? '. Se movió hacia donde se esperaba' : '. Se movió al revés de lo que se esperaba')];
}

export interface Renglon {
  id: string;
  que: string;
  numero: string;
  respuesta: Respuesta;
  detalle: string;
}

export function revisarPruebas(numeros: Numeros, pruebas: Prueba[], hoy: Dia): Renglon[] {
  return pruebas.map((p) => {
    const num = p.numero.trim();
    const serie = numeros.get(num);
    const base = { id: String(p.id).trim(), que: (p.que ?? '').trim(), numero: num };
    if (!serie || !serie.size) return { ...base, respuesta: 'SIN DATOS' as Respuesta, detalle: `no hay ningún número «${num}» en los números` };
    let [r, detalle] = juzgar(serie, p.fecha, p.dias, p.espera.trim().toLowerCase(), hoy);
    const fin = sumarDias(p.fecha, p.dias - 1);
    const cruces = pruebas
      .filter((o) => o !== p && o.numero.trim() === num && o.fecha <= fin && sumarDias(o.fecha, o.dias - 1) >= p.fecha)
      .map((o) => String(o.id).trim());
    if (cruces.length && (r === 'DIO MÁS DE LO NORMAL' || r === 'DIO MENOS DE LO NORMAL')) {
      detalle += `. Causa dudosa: corrió los mismos días que la prueba ${cruces.join(', ')}; ninguna se vuelve regla`;
    }
    return { ...base, respuesta: r, detalle };
  });
}

const flotante = (v: unknown): number | null => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export function revisarMetas(numeros: Numeros, metas: Meta[], hoy: Dia): string[] {
  const renglones: string[] = [];
  for (const m of metas) {
    const nombre = (m.meta ?? '').trim();
    const num = (m.numero ?? '').trim();
    if (!nombre) continue;
    const serie: Serie = new Map([...(numeros.get(num) ?? new Map())].filter(([d]) => d <= hoy));
    const objetivo = flotante(m.objetivo);
    const limite = esDia((m.fecha ?? '').trim()) ? (m.fecha as string).trim() : null;
    if (objetivo === null || limite === null) {
      renglones.push(`- **${nombre}**: le falta el objetivo o la fecha en las metas.`);
      continue;
    }
    if (!serie.size) {
      renglones.push(`- **${nombre}**: todavía no hay números de «${num}».`);
      continue;
    }
    const dias = [...serie.keys()].sort();
    const ultimo = dias[dias.length - 1];
    const cuenta = String(m.cuenta ?? 'ultimo').trim().toLowerCase() || 'ultimo';
    let actual: number;
    let como: string;
    if (/^\d+$/.test(cuenta)) {
      let n = Number(cuenta);
      let inicio = sumarDias(ultimo, -(n - 1));
      const primero = dias[0];
      como = `en los ${n} días al ${ultimo}`;
      if (primero > inicio) {
        // Los números empiezan después: se suma lo que hay y se dice, nunca se rellena.
        n = diasEntre(primero, ultimo) + 1;
        inicio = primero;
        como = `en los ${n} días que hay números (desde el ${primero}), al ${ultimo}`;
      }
      const s = suma(serie, inicio, n);
      if (s === null) {
        renglones.push(`- **${nombre}**: faltan días entre ${inicio} y ${ultimo}; no se suma con huecos.`);
        continue;
      }
      actual = s;
    } else {
      actual = serie.get(ultimo) as number;
      como = `al ${ultimo}`;
    }
    const falta = objetivo - actual;
    const quedan = diasEntre(hoy, limite);
    let avance = '';
    const p0 = flotante(m.inicio);
    if (p0 !== null && objetivo !== p0) avance = ` (${pct((actual - p0) / (objetivo - p0))} del camino desde ${g(p0)})`;
    renglones.push(
      `- **${nombre}**: ${g(actual)} ${como}; la meta es ${g(objetivo)} para el ${limite}${avance}. ` +
        (falta > 0 ? `Faltan ${g(falta)} y quedan ${quedan} días.` : 'Ya se llegó.'),
    );
  }
  return renglones;
}

export function cortadas(numeros: Numeros, nombres: Iterable<string>, hoy: Dia): string[] {
  const avisos: string[] = [];
  for (const num of [...new Set(nombres)].sort()) {
    const serie = numeros.get(num);
    if (!serie || !serie.size) continue;
    const antes = [...serie.keys()].filter((d) => d <= hoy).sort();
    const ultimo = antes[antes.length - 1];
    if (ultimo && diasEntre(ultimo, hoy) > CORTE) {
      avisos.push(`- «${num}» no trae números desde el ${ultimo}. Revisa la conexión antes de creerle a cualquier respuesta.`);
    }
  }
  return avisos;
}

/** Los días sueltos que se dispararon y la mejor semana del año, para preguntarle al dueño qué pasó. */
export function picos(numeros: Numeros, hoy: Dia, cuantos = 3): string[] {
  const salida: string[] = [];
  for (const [num, serie] of [...numeros].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const dias = [...serie.keys()].filter((d) => d <= hoy && diasEntre(d, hoy) <= HISTORIA).sort();
    const hallados: [number, Dia, number, number][] = [];
    for (const d of dias) {
      const antes: number[] = [];
      for (let i = 1; i < 29; i++) {
        const v = serie.get(sumarDias(d, -i));
        if (v !== undefined) antes.push(v);
      }
      if (antes.length < 20) continue;
      const med = mediana(antes);
      const mad = Math.max(mediana(antes.map((x) => Math.abs(x - med))), 1);
      const v = serie.get(d) as number;
      if (v > med + 4 * mad && v >= 2 * Math.max(med, 1)) hallados.push([(v - med) / mad, d, v, med]);
    }
    hallados.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0));
    for (const [, d, v, med] of hallados.slice(0, cuantos)) {
      salida.push(`- ${num}, el ${d}: ${g(v)} contra ${g(med)} de un día normal. ¿Qué hiciste ese día o el anterior?`);
    }
    const semanas = dias.map((d) => [suma(serie, d, 7), d] as const).filter((x): x is readonly [number, Dia] => x[0] !== null);
    if (semanas.length >= 60) {
      const medS = mediana(semanas.map(([s]) => s));
      let [mejor, desde] = semanas[0];
      for (const [s, d] of semanas) if (s > mejor || (s === mejor && d > desde)) [mejor, desde] = [s, d];
      if (mejor > 0 && mejor >= 1.5 * medS) {
        salida.push(`- ${num}, la mejor semana arrancó el ${desde}: ${g(mejor)} contra ${g(medS)} de una semana normal. ¿Qué cambió ese día?`);
      }
    }
  }
  return salida;
}

export interface Veredictos {
  version: string;
  hoy: Dia;
  cortadas: string[];
  metas: string[];
  pruebas: Renglon[];
  texto: string;
}

/** Lo que el juez de Python escribe en veredictos.md, como datos y como texto. */
export function veredictos(numeros: Numeros, pruebas: Prueba[], metas: Meta[], hoy: Dia): Veredictos {
  const nombres = [...pruebas.map((p) => p.numero.trim()), ...metas.map((m) => (m.numero ?? '').trim()).filter(Boolean)];
  const avisos = cortadas(numeros, nombres, hoy);
  const rm = revisarMetas(numeros, metas, hoy);
  const rp = revisarPruebas(numeros, pruebas, hoy);
  const partes = [`# Veredictos al ${hoy}`, '', `Juez ${VERSION}. Lo escribe el código; no se edita a mano.`, ''];
  if (avisos.length) partes.push('## Se cortó una fuente', '', ...avisos, '');
  partes.push('## Metas', '', ...(rm.length ? rm : ['- No hay metas todavía. Pide una al dueño: un número y una fecha.']), '');
  partes.push('## Pruebas', '');
  if (!rp.length) partes.push('- No hay pruebas todavía.');
  for (const r of rp) partes.push(`- **Prueba ${r.id}** (${r.que}): **${r.respuesta}**. ${r.detalle.slice(0, 1).toUpperCase() + r.detalle.slice(1)}.`);
  return { version: VERSION, hoy, cortadas: avisos, metas: rm, pruebas: rp, texto: partes.join('\n') + '\n' };
}
