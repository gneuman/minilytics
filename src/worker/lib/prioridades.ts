/**
 * Qué páginas hay que cuidar y qué atacar primero (sobre lib/paginas.ts). Puras: sin D1 ni Google.
 *
 * - Por cuidar: ya trae clics o vende. Cada semana se compara con sus 4 anteriores, para avisar
 *   antes de que la caída se note en los 28 días.
 * - Prioridad: una sola tarea por página, primero lo que vende y luego los clics en juego (el mismo
 *   orden de lib/comprador.ts). Lo que nunca compra y lo que está en medición no entra.
 * - Vende de verdad (2026-12-24): una página donde alguien dejó una conversión en 90 días (clic al
 *   diagnóstico, alta al newsletter…) cuenta como página que vende, aunque no esté en la ficha, y entre
 *   las que venden va primero la que más conversiones trae.
 */
import { nivelDe, porValor, soloRuta, type Comprador, type Nivel } from './comprador';
import { curvaCtr, tramoDe, TRAMOS, type Curva } from './oportunidades';
import type { PaginaSemanas, PaginaTendencia } from './paginas';

/** Clics en 28 días para que una página valga la pena de cuidar. */
export const MIN_CLICS_CUIDAR = 5;
const MIN_IMPRESIONES = 50;
const MIN_IMPRESIONES_CTR = 100;

export type TipoPrioridad = 'recuperar' | 'cuidar' | 'clic' | 'subir';
export interface Cuidar {
  estado: 'bien' | 'alerta';
  /** Qué se movió esta semana, o qué no hacerle si va bien. */
  motivo: string;
}
export interface Prioridad {
  tipo: TipoPrioridad;
  /** Clics cada 28 días que se pueden recuperar o ganar: un estimado, no una promesa. */
  clicsEnJuego: number;
  que: string;
}
export interface PaginaPriorizada extends PaginaTendencia {
  /** 3 vende, 2 tema del cliente ideal, 1 neutral, 0 no compra aquí. */
  nivel: Nivel;
  /** Visitantes que dejaron una conversión en esta página en 90 días (0 si ninguno). */
  conversiones: number;
  cuidar: Cuidar | null;
  prioridad: Prioridad | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
type Semana = [number, number, number];
const suma = (s: Semana[], k: 0 | 1) => s.reduce((a, x) => a + x[k], 0);

/**
 * Cuánto se movió el sitio esta semana contra el promedio de las 4 anteriores (1 = igual): la mediana
 * de sus páginas, para que una sola que se desploma no esconda a las demás. En Navidad baja todo: una
 * página solo está en alerta si cae más que el resto. Se topa en 1 para que una semana buena no vuelva
 * alerta a una página estable. Con menos de 5 páginas con volumen no hay con qué comparar.
 */
export function ritmoDelSitio(paginas: PaginaSemanas[]): number {
  const cambios = paginas
    .map((p) => ({ antes: suma(p.semanas.slice(-5, -1), 0) / 4, ahora: p.semanas[p.semanas.length - 1][0] }))
    .filter((x) => x.antes >= 30)
    .map((x) => x.ahora / x.antes)
    .sort((a, b) => a - b);
  return cambios.length < 5 ? 1 : Math.min(1, cambios[Math.floor(cambios.length / 2)]);
}

/** La alerta temprana: la última semana contra lo que tocaba según las 4 anteriores, o null. */
export function alertaDe(semanas: Semana[], ritmo: number): string | null {
  const [imp, clics, pos] = semanas[semanas.length - 1];
  const antes = semanas.slice(-5, -1);
  const impAntes = suma(antes, 0) / 4;
  const clicsAntes = suma(antes, 1) / 4;
  if (clicsAntes >= 3 && clics <= clicsAntes * ritmo * 0.5) return `Esta semana trajo ${clics} clics y venía trayendo ${r1(clicsAntes)} por semana.`;
  if (impAntes >= 30 && imp <= impAntes * ritmo * 0.6) return `Esta semana apareció ${imp} veces y venía apareciendo ${Math.round(impAntes)} por semana.`;
  const posAntes = impAntes ? antes.reduce((a, [i, , p]) => a + i * p, 0) / (impAntes * 4) : 0;
  if (imp >= 20 && impAntes >= 20 && pos - posAntes >= 2) return `Esta semana bajó de la posición ${r1(posAntes)} a la ${r1(pos)}.`;
  return null;
}

/** El CTR al que puede aspirar: el del tramo de arriba (o el suyo, si ya está en los primeros 3). */
function ctrSiguiente(curva: Curva, pos: number): number {
  const i = TRAMOS.indexOf(tramoDe(pos));
  return curva.tramos[Math.max(0, i - 1)].ctr;
}

function prioridadDe(p: PaginaTendencia, cuidar: Cuidar | null, semanas: Semana[], curva: Curva): Prioridad | null {
  const { actual: a, anterior: b } = p;
  if (p.tendencia === 'baja') return { tipo: 'recuperar', clicsEnJuego: Math.max(0, b.clics - a.clics), que: p.sugerencia! };
  if (cuidar?.estado === 'alerta') {
    const falta = (suma(semanas.slice(-5, -1), 1) / 4 - semanas[semanas.length - 1][1]) * 4;
    return { tipo: 'cuidar', clicsEnJuego: Math.max(0, Math.round(falta)), que: `${cuidar.motivo} Revísala antes de que caiga más.` };
  }
  if (a.posicion === null || !a.impresiones) return null;
  const ctr = a.clics / a.impresiones;
  const esperado = curva.de(a.posicion);
  if (a.posicion < 10.5 && a.impresiones >= MIN_IMPRESIONES_CTR && ctr < esperado * 0.5)
    return {
      tipo: 'clic',
      clicsEnJuego: Math.round(a.impresiones * (esperado - ctr)),
      que: `Está en la posición ${a.posicion} pero le dan clic ${r1(ctr * 100)}% de las veces, y lo normal del sitio ahí es ${r1(esperado * 100)}%: mejora el título y la descripción.`,
    };
  if (a.posicion >= 3.5 && a.posicion < 20.5 && a.impresiones >= MIN_IMPRESIONES)
    return {
      tipo: 'subir',
      clicsEnJuego: Math.max(0, Math.round(a.impresiones * (ctrSiguiente(curva, a.posicion) - ctr))),
      que:
        a.posicion >= 10.5
          ? `Está a un paso de la página 1 (posición ${a.posicion}): refuerza el contenido y enlázala desde otras.`
          : `Ya está en la página 1 (posición ${a.posicion}): contesta mejor la búsqueda y enlázala para que suba.`,
    };
  return null;
}

export function priorizar(
  tendencias: PaginaTendencia[],
  semanas: PaginaSemanas[],
  comprador: Comprador | null = null,
  descartes: Set<string> = new Set(),
  /** Ruta (sin diagonal final, como soloRuta) → visitantes con conversión en 90 días. */
  conversionesPor: Map<string, number> = new Map(),
): PaginaPriorizada[] {
  const de = new Map(semanas.map((p) => [p.pagina, p.semanas]));
  const ritmo = ritmoDelSitio(semanas);
  // La curva de CTR del propio sitio, con páginas en lugar de búsquedas.
  const curva = curvaCtr(
    tendencias.filter((p) => p.actual.posicion !== null).map((p) => ({ busqueda: p.pagina, clics: p.actual.clics, impresiones: p.actual.impresiones, ctr: 0, posicion: p.actual.posicion!, paginas: [] })),
  );
  return tendencias.map((p) => {
    const s = de.get(p.pagina)!;
    const conversiones = conversionesPor.get(soloRuta(p.pagina)) ?? 0;
    const nivel: Nivel = conversiones > 0 ? 3 : nivelDe(comprador, { pagina: p.pagina, busqueda: null });
    const importa = Math.max(p.actual.clics, p.anterior.clics) >= MIN_CLICS_CUIDAR || (nivel === 3 && p.tendencia !== 'pocos_datos');
    const alerta = importa ? alertaDe(s, ritmo) : null;
    const cuidar: Cuidar | null = !importa
      ? null
      : alerta
        ? { estado: 'alerta', motivo: alerta }
        : p.tendencia === 'baja'
          ? { estado: 'alerta', motivo: 'Ya viene bajando en los últimos 28 días.' }
          : { estado: 'bien', motivo: 'Va bien: no le cambies la URL ni el título; actualiza sus datos y enlázala desde otras.' };
    const fuera = nivel === 0 || !!p.enMedicion || descartes.has(`prioridad:${p.pagina}`) || descartes.has(`se_apaga:${p.pagina}`);
    return { ...p, nivel, conversiones, cuidar, prioridad: fuera ? null : prioridadDe(p, cuidar, s, curva) };
  });
}

/** Las tareas en orden: primero lo que vende (y entre esas, la que más conversiones trae), luego los
 *  clics en juego y, si empatan, lo que más se ve. */
export function enOrden(paginas: PaginaPriorizada[]): PaginaPriorizada[] {
  const v = (p: PaginaPriorizada) => ({ nivel: p.nivel, clicsExtra: p.prioridad!.clicsEnJuego, datos: { impresiones: p.actual.impresiones } });
  return paginas
    .filter((p) => p.prioridad)
    .sort((a, b) => b.nivel - a.nivel || b.conversiones - a.conversiones || porValor(v(a), v(b)) || b.actual.impresiones - a.actual.impresiones);
}
