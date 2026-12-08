/**
 * Guardián de 404 (GRO-1099). La página 404 del sitio manda la meta `404`; aquí se cuenta por ruta,
 * se decide qué merece pregunta y se guarda lo que se decidió. La regla vive en lib/guardian404.ts.
 *
 * - GET  /api/v1/guardian404/lista?dias=30   Todas las rutas contadas, con su situación (también en el dashboard).
 * - POST /api/v1/guardian404/barrido         Lo que n8n tiene que avisar hoy (máximo 10). Lo marca como avisado.
 * - POST /api/v1/guardian404/issue           {clave, issue}: el issue de Linear que abrió n8n para esa clave.
 * - POST /api/v1/guardian404/decisiones      {decisiones: [{issue | clave, estadoLinear}]}: lo que pasó en Linear se vuelve regla.
 * - GET|PUT /api/v1/guardian404/umbral       {personas, externas, dias}.
 */
import type { Context } from 'hono';
import type { AppEnv } from './env';
import { decisionDeLinear, elegir, esExterno, normalizar, situacion, titulo, UMBRAL_DEFAULT, type Conteo, type Estado, type Regla, type Umbral } from './lib/guardian404';

const DAY = 86_400_000;
const quien = (c: Context<AppEnv>) => (c.req.header('x-quien') || c.req.query('quien') || 'api').slice(0, 40);

export async function leerUmbral(db: D1Database, siteId: string): Promise<Umbral> {
  const r = await db.prepare('SELECT personas, externas, dias FROM guardian404_umbral WHERE site_id = ?').bind(siteId).first<Umbral>();
  return r ?? UMBRAL_DEFAULT;
}

export async function leerReglas(db: D1Database, siteId: string): Promise<Map<string, Regla>> {
  const { results } = await db
    .prepare('SELECT clave, tipo, estado, issue, avisada_con, actualizado FROM guardian404 WHERE site_id = ?')
    .bind(siteId)
    .all<Regla>();
  return new Map(results.map((r) => [r.clave, r]));
}

/** Cuántas visitas, personas y personas de fuera tuvo cada ruta 404 desde `desde`. */
export async function contar(db: D1Database, siteId: string, dominio: string, desde: number): Promise<Conteo[]> {
  // Un evento con props cortados (el colector recorta a 1000 caracteres) no es JSON válido: se salta.
  const REF = `CASE WHEN json_valid(props) THEN json_extract(props, '$.referer') END`;
  const [base, refs] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT lower(path) AS ruta, COUNT(*) AS visitas, COUNT(DISTINCT visitor_id) AS personas, MIN(ts) AS primera, MAX(ts) AS ultima
         FROM events WHERE site_id = ? AND type = 'goal' AND name = '404' AND ts >= ? GROUP BY lower(path)`,
      )
      .bind(siteId, desde),
    db
      .prepare(
        `SELECT DISTINCT lower(path) AS ruta, ${REF} AS ref, visitor_id AS v
         FROM events WHERE site_id = ? AND type = 'goal' AND name = '404' AND ts >= ? AND ${REF} <> ''`,
      )
      .bind(siteId, desde),
  ]);
  const porRuta = new Map<string, Conteo>();
  for (const r of base.results) {
    const ruta = normalizar(String(r.ruta));
    const prev = porRuta.get(ruta);
    const c: Conteo = prev ?? { ruta, visitas: 0, personas: 0, externas: 0, referers: [], primera: Number(r.primera), ultima: Number(r.ultima) };
    c.visitas += Number(r.visitas);
    c.personas += Number(r.personas);
    c.primera = Math.min(c.primera, Number(r.primera));
    c.ultima = Math.max(c.ultima, Number(r.ultima));
    porRuta.set(ruta, c);
  }
  // Personas de fuera, sin contar dos veces a quien llegó desde dos sitios distintos.
  const deFuera = new Map<string, { personas: Set<string>; refs: Map<string, number> }>();
  for (const r of refs.results) {
    const ref = String(r.ref ?? '');
    if (!esExterno(ref, dominio)) continue;
    const ruta = normalizar(String(r.ruta));
    const m = deFuera.get(ruta) ?? { personas: new Set<string>(), refs: new Map<string, number>() };
    m.personas.add(String(r.v));
    m.refs.set(ref, (m.refs.get(ref) ?? 0) + 1);
    deFuera.set(ruta, m);
  }
  for (const [ruta, m] of deFuera) {
    const c = porRuta.get(ruta);
    if (!c) continue;
    c.externas = m.personas.size;
    c.referers = [...m.refs].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([ref]) => ref);
  }
  return [...porRuta.values()].sort((a, b) => b.personas - a.personas || b.visitas - a.visitas);
}

/** La lista completa (para la pestaña «404» y para quien la pida por API). */
export async function lista(db: D1Database, siteId: string, dominio: string, dias: number) {
  const [u, reglas] = await Promise.all([leerUmbral(db, siteId), leerReglas(db, siteId)]);
  const conteos = await contar(db, siteId, dominio, Date.now() - dias * DAY);
  // La situación se juzga contra la ventana del umbral, no contra la de la lista.
  const enVentana = new Map((await contar(db, siteId, dominio, Date.now() - u.dias * DAY)).map((c) => [c.ruta, c]));
  const filas = conteos.map((c) => {
    const v = enVentana.get(c.ruta) ?? { ...c, personas: 0, externas: 0 };
    const r = reglas.get(c.ruta);
    return { ...c, situacion: situacion(v, reglas, u), issue: r?.issue ?? null };
  });
  const patrones = [...reglas.values()].filter((r) => r.tipo === 'patron');
  return { dias, umbral: u, filas, patrones };
}

export async function barrido(db: D1Database, siteId: string, dominio: string, por: string) {
  const [u, reglas] = await Promise.all([leerUmbral(db, siteId), leerReglas(db, siteId)]);
  const conteos = await contar(db, siteId, dominio, Date.now() - u.dias * DAY);
  const now = Date.now();
  const elegidos = elegir(conteos, reglas, u, undefined, now);
  const { totales } = elegidos;
  let avisos = elegidos.avisos;
  if (avisos.length) {
    // Candado: si otro barrido tocó la clave en el último minuto (n8n reintentó), esta corrida no la avisa.
    const res = await db.batch(
      avisos.map((a) =>
        db
          .prepare(
            `INSERT INTO guardian404 (site_id, clave, tipo, estado, issue, avisada_con, quien, creado, actualizado) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)
             ON CONFLICT (site_id, clave) DO UPDATE SET avisada_con = excluded.avisada_con, actualizado = excluded.actualizado
             WHERE guardian404.actualizado < ?`,
          )
          .bind(siteId, a.clave, a.tipo, a.tipo === 'patron' ? 'propuesta' : 'avisada', a.personas, por, now, now, now - 60_000),
      ),
    );
    avisos = avisos.filter((_, i) => (res[i]?.meta.changes ?? 0) > 0);
  }
  return {
    umbral: u,
    totales,
    avisos: avisos.map((a) => ({ ...a, titulo: titulo(a, dominio), url: a.tipo === 'ruta' ? `https://${dominio}${a.clave}` : null })),
  };
}

export async function guardarIssue(db: D1Database, siteId: string, clave: string, issue: string) {
  if (!/^[A-Z][A-Z0-9]*-\d+$/.test(issue)) throw new Error('issue debe ser un identificador de Linear, como GRO-123');
  const r = await db
    .prepare('UPDATE guardian404 SET issue = ?, actualizado = ? WHERE site_id = ? AND clave = ?')
    .bind(issue, Date.now(), siteId, clave)
    .run();
  if (!r.meta.changes) throw new Error(`El guardián no tiene la clave «${clave}»: llega por el barrido`);
}

/**
 * Lo que pasó en Linear se vuelve regla. Solo cambia claves que el guardián conoce, y nunca regresa
 * una decisión a «sin decidir». Devuelve cuántas cambiaron.
 */
export async function aplicarDecisiones(db: D1Database, siteId: string, decisiones: unknown, por: string) {
  if (!Array.isArray(decisiones)) throw new Error('decisiones debe ser una lista de {issue o clave, estadoLinear}');
  const reglas = await leerReglas(db, siteId);
  const now = Date.now();
  const cambios: { clave: string; antes: Estado; despues: Estado }[] = [];
  const stmts: D1PreparedStatement[] = [];
  const porIssue = new Map([...reglas.values()].filter((r) => r.issue).map((r) => [r.issue!, r]));
  for (const d of decisiones.slice(0, 200)) {
    const clave = typeof d?.clave === 'string' ? d.clave : '';
    const r = (typeof d?.issue === 'string' ? porIssue.get(d.issue) : undefined) ?? reglas.get(clave) ?? reglas.get(normalizar(clave));
    if (!r || typeof d?.estadoLinear !== 'string') continue;
    const nuevo = decisionDeLinear(r.tipo, d.estadoLinear);
    if (!nuevo || nuevo === r.estado) continue;
    cambios.push({ clave: r.clave, antes: r.estado, despues: nuevo });
    stmts.push(db.prepare('UPDATE guardian404 SET estado = ?, quien = ?, actualizado = ? WHERE site_id = ? AND clave = ?').bind(nuevo, por, now, siteId, r.clave));
  }
  if (stmts.length) await db.batch(stmts);
  return { cambios };
}

export async function guardarUmbral(db: D1Database, siteId: string, body: Partial<Umbral>) {
  const ent = (v: unknown, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Cada valor del umbral debe ser un entero entre ${min} y ${max}`);
    return n;
  };
  const u: Umbral = { personas: ent(body.personas, 1, 10000), externas: ent(body.externas, 1, 10000), dias: ent(body.dias, 1, 90) };
  await db
    .prepare('INSERT INTO guardian404_umbral (site_id, personas, externas, dias) VALUES (?, ?, ?, ?) ON CONFLICT (site_id) DO UPDATE SET personas = excluded.personas, externas = excluded.externas, dias = excluded.dias')
    .bind(siteId, u.personas, u.externas, u.dias)
    .run();
  return u;
}

// ---------- handlers (la ruta carga el sitio en c.get('site'))

const dias = (c: Context<AppEnv>) => Math.min(90, Math.max(1, Number(c.req.query('dias')) || 30));

export const g404Lista = async (c: Context<AppEnv>) => c.json(await lista(c.env.DB, c.get('site').id, c.get('site').domain, dias(c)));
export const g404Barrido = async (c: Context<AppEnv>) => c.json(await barrido(c.env.DB, c.get('site').id, c.get('site').domain, quien(c)));
export async function g404Issue(c: Context<AppEnv>) {
  const b = await c.req.json().catch(() => ({}));
  try {
    await guardarIssue(c.env.DB, c.get('site').id, String(b.clave ?? ''), String(b.issue ?? ''));
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
}
export async function g404Decisiones(c: Context<AppEnv>) {
  const b = await c.req.json().catch(() => ({}));
  try {
    return c.json(await aplicarDecisiones(c.env.DB, c.get('site').id, b.decisiones, quien(c)));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
}
export const g404Umbral = async (c: Context<AppEnv>) => c.json(await leerUmbral(c.env.DB, c.get('site').id));
export async function g404GuardarUmbral(c: Context<AppEnv>) {
  try {
    return c.json(await guardarUmbral(c.env.DB, c.get('site').id, await c.req.json().catch(() => ({}))));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
}
