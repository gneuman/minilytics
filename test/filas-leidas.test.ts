// El límite gratis de D1 (5 M filas leídas al día) es de toda la cuenta: al pasarlo cae también la agenda.
// Pasó el 27-nov, el 16-dic y el 25-dic. El tope de llamadas no alcanzaba (3,000 × ~6 mil filas = 18 M):
// aquí se cuenta y se corta por filas leídas. Si este test truena, alguien quitó el tope por filas.
import { beforeEach, describe, expect, it } from 'vitest';
import { conTopeFilas, requireApiKey } from '../src/worker/env';
import { FILAS_API_DIA, FILAS_POR_LLAVE_DIA, anotarFilas, contarFilas, revisarFilas } from '../src/worker/lib/filas-leidas';
import { idLlave, reiniciarTopes } from '../src/worker/lib/tope-llave';
import { d1 } from './d1';

/** Un D1 que, como el de Cloudflare, dice en meta cuántas filas leyó cada consulta. */
function conFilas(db: D1Database, porConsulta: number): D1Database {
  const prep = db.prepare.bind(db);
  const envolver = (s: any): any => ({
    bind: (...a: unknown[]) => envolver(s.bind(...a)),
    all: async () => ({ ...(await s.all()), meta: { rows_read: porConsulta } }),
    run: async () => ({ ...(await s.run()), meta: { rows_read: porConsulta } }),
    first: (c?: string) => s.first(c),
    _s: s,
  });
  return { ...db, prepare: (q: string) => envolver(prep(q)), batch: db.batch.bind(db) } as any;
}

async function montar() {
  const e = { DB: d1(), SESSION_SECRET: 's' } as any;
  await e.DB.prepare('INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('uno', 'uno', 'uno.com', 'UTC', 'USD', 'ml_uno', Date.now()).run();
  return e;
}

function ctx(e: any) {
  const vars: Record<string, unknown> = {};
  return {
    env: e,
    req: { header: (n: string) => (n.toLowerCase() === 'authorization' ? 'Bearer ml_uno' : undefined), query: () => undefined },
    set: (k: string, v: unknown) => (vars[k] = v),
    get: (k: string) => vars[k],
    header: () => undefined,
    json: (b: unknown, status = 200) => ({ status, body: b }),
  } as any;
}

beforeEach(() => reiniciarTopes());

describe('tope por filas leídas', () => {
  it('cuenta las filas de all, run, first y batch', async () => {
    const acc = { filas: 0 };
    const db = contarFilas(conFilas(d1(), 7), acc);
    await db.prepare('SELECT 1 AS x').all();
    await db.prepare('SELECT 1 AS x').bind().first('x');
    expect(await db.prepare('SELECT 5 AS x').first('x')).toBe(5);
    expect(acc.filas).toBe(21);
  });

  it('la llamada al API suma a su llave lo que leyó', async () => {
    const e = await montar();
    e.DB = conFilas(e.DB, 1234);
    const c = ctx(e);
    await requireApiKey(c, async () => {
      await c.env.DB.prepare('SELECT COUNT(*) AS n FROM events').all();
      await c.env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').all();
    });
    const fila = await e.DB.prepare('SELECT filas FROM topes_llave WHERE sitio = ?').bind('uno').first();
    expect(fila.filas).toBe(2468);
    expect(c.env.DB).toBe(e.DB); // al terminar regresa el D1 de verdad
  });

  it('corta la llave al pasar su tope del día, con 429 y sin llamar al handler', async () => {
    const e = await montar();
    const id = await idLlave('ml_uno');
    await anotarFilas(e.DB, id, 'uno', FILAS_POR_LLAVE_DIA);
    let llamo = false;
    const r: any = await requireApiKey(ctx(e), async () => {
      llamo = true;
    });
    expect(llamo).toBe(false);
    expect(r.status).toBe(429);
    expect(r.body.error).toMatch(/filas leídas/);
  });

  it('corta todo el API al pasar el tope total, aunque esta llave no haya leído nada', async () => {
    const e = await montar();
    await anotarFilas(e.DB, 'otra', 'uno', FILAS_API_DIA);
    const r = await revisarFilas(e.DB, await idLlave('ml_uno'));
    expect(r.ok).toBe(false);
  });

  it('al otro día se reinicia', async () => {
    const e = await montar();
    const now = Date.parse('2026-12-25T20:00:00Z');
    await anotarFilas(e.DB, 'h', 'uno', FILAS_POR_LLAVE_DIA, now);
    expect((await revisarFilas(e.DB, 'h', now)).ok).toBe(false);
    expect((await revisarFilas(e.DB, 'h', now + 5 * 3600_000)).ok).toBe(true);
  });

  it('el tablero también cuenta y se corta (llave «panel»)', async () => {
    const e = await montar();
    e.DB = conFilas(e.DB, 500);
    const c = ctx(e);
    await conTopeFilas(c, 'panel', 'uno', async () => {
      await c.env.DB.prepare('SELECT COUNT(*) AS n FROM events').all();
    });
    expect((await e.DB.prepare('SELECT filas FROM topes_llave WHERE llave = ?').bind('panel').first()).filas).toBe(500);
    await anotarFilas(e.DB, 'panel', 'uno', FILAS_POR_LLAVE_DIA);
    const r: any = await conTopeFilas(ctx(e), 'panel', 'uno', async () => {});
    expect(r.status).toBe(429);
  });

  it('los topes juntos quedan muy abajo del límite de la cuenta', () => {
    expect(FILAS_API_DIA).toBeLessThanOrEqual(2_500_000);
    expect(FILAS_POR_LLAVE_DIA).toBeLessThan(FILAS_API_DIA);
  });
});
