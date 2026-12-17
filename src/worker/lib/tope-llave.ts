/**
 * Tope de llamadas por llave y sitio en todo el API con llave (/api/v1/read, summary, seo, ia, /mcp).
 *
 * Por qué (INT-2426, 2026-12-16): una sesión de agente recorrió ~3,300 páginas una por una contra
 * /api/v1/read/breakdown, ~14 llamadas por segundo; en 5 minutos leyó 20 M de filas y agotó el
 * límite gratis de D1 (5 M al día) hasta las 00:00 UTC. La regla ya estaba escrita en
 * gnb-meta (skill contrato-automatizacion: «Todo loop tiene tope», «Primero el costo») y en el
 * curso («Ponle límites antes de darle llaves»), pero la API aceptaba la llamada 4,000 igual que la
 * primera. Una regla escrita la cumple quien la lee; esta la cumple cualquiera que llame.
 *
 * Dos capas:
 *  1. Por minuto, en memoria del isolate: corta la ráfaga sin escribir nada en D1.
 *  2. Por día (UTC, el mismo reloj del límite de D1), en la tabla topes_llave: sobrevive a que
 *     Cloudflare reparta las llamadas entre isolates.
 *
 * Si un agente necesita muchas páginas, la respuesta es una sola llamada agregada
 * (breakdown con dim y limit), no subir estos números.
 */
export const POR_MINUTO = 60;
export const POR_DIA = 3000;
const MINUTO_MS = 60_000;

export type Tope = { ok: true } | { ok: false; segundos: number; motivo: string };

const ventanas = new Map<string, { n: number; desde: number }>();

/** Capa 1: true si esta llave ya pasó su tope del minuto en este isolate. */
export function topeMinuto(id: string, now = Date.now()): { ok: true } | { ok: false; segundos: number } {
  const v = ventanas.get(id);
  if (!v || now - v.desde >= MINUTO_MS) {
    if (ventanas.size > 5000) ventanas.clear();
    ventanas.set(id, { n: 1, desde: now });
    return { ok: true };
  }
  v.n++;
  if (v.n <= POR_MINUTO) return { ok: true };
  return { ok: false, segundos: Math.max(1, Math.ceil((v.desde + MINUTO_MS - now) / 1000)) };
}

/** Solo para tests. */
export function reiniciarTopes() {
  ventanas.clear();
}

/** Hash corto de la llave: en D1 nunca queda la llave en claro. */
export async function idLlave(llave: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(llave));
  return [...new Uint8Array(h).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const diaUtc = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Capa 2: cuenta la llamada del día en un solo paso atómico; al llegar al tope ya no cuenta ni pasa. */
export async function topeDia(db: D1Database, llave: string, sitio: string, now = Date.now()): Promise<{ ok: true } | { ok: false; segundos: number }> {
  const dia = diaUtc(now);
  const [, sumada] = await db.batch([
    db.prepare('DELETE FROM topes_llave WHERE dia < ?').bind(dia),
    db
      .prepare(
        `INSERT INTO topes_llave (llave, sitio, dia, n) VALUES (?, ?, ?, 1)
         ON CONFLICT (llave, sitio, dia) DO UPDATE SET n = n + 1 WHERE n < ?
         RETURNING n`,
      )
      .bind(llave, sitio, dia, POR_DIA),
  ]);
  if ((sumada.results?.length ?? 0) > 0) return { ok: true };
  const manana = Date.parse(`${dia}T00:00:00Z`) + 24 * 3600_000;
  return { ok: false, segundos: Math.max(1, Math.ceil((manana - now) / 1000)) };
}

/** Las dos capas juntas, con el mensaje que lee el agente. */
export async function revisarTope(db: D1Database, llave: string, sitio: string, now = Date.now()): Promise<Tope> {
  const id = await idLlave(llave);
  const m = topeMinuto(`${id}:${sitio}`, now);
  if (!m.ok) {
    return {
      ok: false,
      segundos: m.segundos,
      motivo: `Tope de la llave: ${POR_MINUTO} llamadas por minuto por sitio. Espera ${m.segundos} s. Si recorres páginas una por una, pide lo agregado en una llamada (breakdown con dim y limit) en vez de filtrar página por página.`,
    };
  }
  const d = await topeDia(db, id, sitio, now);
  if (!d.ok) {
    return {
      ok: false,
      segundos: d.segundos,
      motivo: `Tope de la llave: ${POR_DIA} llamadas al día por sitio (se reinicia a las 00:00 UTC). Revisa si un ciclo está pidiendo lo mismo una y otra vez.`,
    };
  }
  return { ok: true };
}
