/**
 * Tope de FILAS LEÍDAS de D1 en el API con llave, no solo de llamadas.
 *
 * Por qué (2026-12-25): el límite gratis de D1 es de la CUENTA entera (5 M de filas leídas al día,
 * se reinicia a las 00:00 UTC) y, al pasarlo, no solo cae Minilytics: también la agenda y las demás
 * apps con D1 de la cuenta. Ya pasó el 27-nov, el 16-dic y el 25-dic. El tope de llamadas
 * (tope-llave.ts, 3,000 al día por llave) no protegía la cuenta: un breakdown de 30 días lee ~6 mil
 * filas, así que 3,000 llamadas son ~18 M de filas, más del triple del límite.
 *
 * Aquí se cuenta lo que cada llamada leyó de verdad (meta.rows_read de D1) y se corta antes de que el
 * API se coma la cuenta:
 *  - por llave y sitio, al día: FILAS_POR_LLAVE_DIA;
 *  - todo el API con llave junto, al día: FILAS_API_DIA. Lo que sobra queda para el tablero, la
 *    recolección de visitas y las otras apps de la cuenta.
 * Se guarda en la columna `filas` de topes_llave (la misma fila que cuenta las llamadas).
 */
export const FILAS_POR_LLAVE_DIA = 1_000_000;
export const FILAS_API_DIA = 2_500_000;

export type Contador = { filas: number };

const REAL = Symbol('d1-real');
const CONTADO = Symbol('d1-contado');

const sumar = (acc: Contador, r: unknown) => {
  const n = Number((r as { meta?: { rows_read?: number } } | null)?.meta?.rows_read);
  if (Number.isFinite(n) && n > 0) acc.filas += n;
};

function envolver(stmt: D1PreparedStatement, acc: Contador): D1PreparedStatement {
  const w = {
    [REAL]: stmt,
    bind: (...a: unknown[]) => envolver(stmt.bind(...a), acc),
    async all<T>() {
      const r = await stmt.all<T>();
      sumar(acc, r);
      return r;
    },
    async run<T>() {
      const r = await stmt.run<T>();
      sumar(acc, r);
      return r;
    },
    // first() de D1 no regresa meta: se pide con all() (D1 lee lo mismo) para poder contarlo.
    async first<T>(col?: string) {
      const r = await stmt.all<Record<string, unknown>>();
      sumar(acc, r);
      const fila = r.results?.[0] ?? null;
      if (col === undefined) return fila as T | null;
      return (fila ? (fila[col] as T) : null) ?? null;
    },
    raw: (...a: unknown[]) => (stmt.raw as (...x: unknown[]) => unknown)(...a),
  };
  return w as unknown as D1PreparedStatement;
}

/** Un D1 que suma en `acc` las filas que leen sus consultas. Ya envuelto, se regresa igual. */
export function contarFilas(db: D1Database, acc: Contador): D1Database {
  if ((db as unknown as Record<symbol, unknown>)[CONTADO]) return db;
  const w = {
    [CONTADO]: true,
    prepare: (sql: string) => envolver(db.prepare(sql), acc),
    async batch<T>(stmts: D1PreparedStatement[]) {
      const reales = stmts.map((s) => ((s as unknown as Record<symbol, D1PreparedStatement>)[REAL] ?? s));
      const out = await db.batch<T>(reales);
      for (const r of out) sumar(acc, r);
      return out;
    },
    exec: (sql: string) => db.exec(sql),
    dump: () => (db as unknown as { dump: () => Promise<ArrayBuffer> }).dump(),
  };
  return w as unknown as D1Database;
}

export const yaContado = (db: D1Database) => !!(db as unknown as Record<symbol, unknown>)[CONTADO];

const diaUtc = (now: number) => new Date(now).toISOString().slice(0, 10);

export type TopeFilas = { ok: true } | { ok: false; segundos: number; motivo: string };

/**
 * ¿Esta llave (hash) en este sitio, y el API entero, tienen todavía filas para hoy?
 * Por llave Y sitio, como el tope de llamadas: la llave maestra la comparten todos los flujos de todos
 * los sitios y 1 M para toda la operación cortaría llamadas legítimas. La cuenta la protege el total.
 * Sin `sitio`, suma todos los sitios de la llave.
 */
export async function revisarFilas(db: D1Database, llave: string, now = Date.now(), sitio?: string): Promise<TopeFilas> {
  const dia = diaUtc(now);
  const r = await db
    .prepare('SELECT COALESCE(SUM(filas), 0) AS total, COALESCE(SUM(CASE WHEN llave = ? AND (? IS NULL OR sitio = ?) THEN filas ELSE 0 END), 0) AS mia FROM topes_llave WHERE dia = ?')
    .bind(llave, sitio ?? null, sitio ?? null, dia)
    .first<{ total: number; mia: number }>();
  const segundos = Math.max(1, Math.ceil((Date.parse(`${dia}T00:00:00Z`) + 24 * 3600_000 - now) / 1000));
  if (Number(r?.mia) >= FILAS_POR_LLAVE_DIA) {
    return {
      ok: false,
      segundos,
      motivo: `Tope de la llave: ${FILAS_POR_LLAVE_DIA.toLocaleString('en-US')} filas leídas de la base al día (se reinicia a las 00:00 UTC). Pide lo agregado en menos llamadas: el límite de la base es de toda la cuenta y al pasarlo se caen también la agenda y las demás apps.`,
    };
  }
  if (Number(r?.total) >= FILAS_API_DIA) {
    return {
      ok: false,
      segundos,
      motivo: `El API ya leyó ${FILAS_API_DIA.toLocaleString('en-US')} filas hoy entre todas las llaves (se reinicia a las 00:00 UTC). Se corta aquí para no tumbar la base de toda la cuenta.`,
    };
  }
  return { ok: true };
}

/** Suma las filas que leyó la llamada a la fila del día de esa llave y sitio. */
export async function anotarFilas(db: D1Database, llave: string, sitio: string, filas: number, now = Date.now()) {
  if (!(filas > 0)) return;
  await db
    .prepare(
      `INSERT INTO topes_llave (llave, sitio, dia, n, filas) VALUES (?, ?, ?, 0, ?)
       ON CONFLICT (llave, sitio, dia) DO UPDATE SET filas = filas + excluded.filas`,
    )
    .bind(llave, sitio, diaUtc(now), Math.round(filas))
    .run();
}
