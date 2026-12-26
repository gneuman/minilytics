/**
 * Visitas que casi seguro son bots y no se cuentan como visitas reales (2026-12-26).
 *
 * Por qué: en gabrielneuman.com, del 19 al 26-dic, Singapur fue el país #1 con 971 visitantes de 2,855
 * (34 %). 971 visitas de 971 visitantes distintos (nadie volvió), 981 páginas, 98.8 % de rebote,
 * 0.16 s de duración promedio, 99.7 % Chrome, 97 % Windows de escritorio, 90 % sin fuente (Directo),
 * 0 metas y 0 pagos. México, en la misma semana: 1.5 páginas por visita y 99 s de duración.
 * El filtro de redes de hosting (lib/ua.ts, `isDatacenter`) no los atrapa: llegan desde una red que no
 * está en la lista, y la red no se guardaba (desde ahora va en `sessions.red`).
 *
 * Qué cuenta como bot: escritorio, desde uno de estos países, una sola página y ninguna meta. No se
 * borra nada: la fila sigue en D1 y la regla solo la deja fuera de los números. Una visita de Singapur
 * desde el celular, con dos páginas o con una meta, sí cuenta.
 *
 * Dónde NO se aplica, a propósito: el desglose de páginas y el embudo sin filtros leen `events` sin unir con
 * `sessions`. Unirlos siempre sumaría lecturas de D1 (límite de 5 M/día de toda la cuenta). Ahí los bots siguen
 * sumando ~1 página vista cada uno. Tampoco en «en línea ahora» (ventana de 5 min).
 */
export const PAISES_BOT = ['SG'] as const;

/** Condición SQL que deja fuera las visitas de bot probable. `a` es el alias de `sessions` ('s.' o ''). */
export function sinBotsSql(a = 's.'): string {
  const paises = PAISES_BOT.map((p) => `'${p}'`).join(', ');
  // COALESCE: con país o dispositivo NULL, NOT(NULL AND …) da NULL y la fila se perdería.
  return `NOT (COALESCE(${a}country, '') IN (${paises}) AND COALESCE(${a}device, '') = 'Desktop' AND ${a}pageviews <= 1 AND ${a}goals = 0)`;
}

/** La misma regla para una visita ya leída (pruebas y reportes). */
export function esBotProbable(s: { country: string | null; device: string | null; pageviews: number; goals: number }): boolean {
  return (PAISES_BOT as readonly string[]).includes(s.country ?? '') && s.device === 'Desktop' && s.pageviews <= 1 && s.goals === 0;
}
