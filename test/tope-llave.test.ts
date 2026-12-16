// Todo loop tiene tope, y lo exige la API (INT-2426, 2026-12-16): una sesión recorrió ~3,300 páginas
// contra /api/v1/read/breakdown y agotó las lecturas gratis de D1. La regla estaba escrita
// (contrato-automatizacion) pero nada la hacía cumplir. Si este test truena, alguien quitó el tope.
import { beforeEach, describe, expect, it } from 'vitest';
import { requireApiKey } from '../src/worker/env';
import { POR_DIA, POR_MINUTO, reiniciarTopes, revisarTope, topeDia, topeMinuto } from '../src/worker/lib/tope-llave';
import { d1 } from './d1';

async function montar() {
  const e = { DB: d1(), SESSION_SECRET: 's' } as any;
  await e.DB.prepare('INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('uno', 'uno', 'uno.com', 'UTC', 'USD', 'ml_uno', Date.now()).run();
  return e;
}

function ctx(e: any, headers: Record<string, string>) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const vars: Record<string, unknown> = {};
  const salida: Record<string, string> = {};
  return {
    env: e,
    req: { header: (n: string) => h[n.toLowerCase()], query: () => undefined },
    set: (k: string, v: unknown) => (vars[k] = v),
    get: (k: string) => vars[k],
    header: (k: string, v: string) => (salida[k] = v),
    json: (b: unknown, status = 200) => ({ status, body: b, headers: salida }),
    vars,
  } as any;
}

beforeEach(() => reiniciarTopes());

describe('tope por llave en el API', () => {
  it('por minuto: deja pasar el tope y corta la siguiente, por llave y por separado', () => {
    const now = 1_000_000;
    for (let i = 0; i < POR_MINUTO; i++) expect(topeMinuto('k', now).ok).toBe(true);
    const r = topeMinuto('k', now + 1000);
    expect(r.ok).toBe(false);
    expect(topeMinuto('otra', now).ok).toBe(true);
    expect(topeMinuto('k', now + 60_000).ok).toBe(true);
  });

  it('por día: cuenta en D1 y al llegar al tope ya no suma ni pasa', async () => {
    const e = await montar();
    const now = Date.parse('2026-12-16T10:21:00Z');
    await e.DB.prepare('INSERT INTO topes_llave (llave, sitio, dia, n) VALUES (?, ?, ?, ?)').bind('h', 'uno', '2026-12-16', POR_DIA - 1).run();
    expect((await topeDia(e.DB, 'h', 'uno', now)).ok).toBe(true);
    const r = await topeDia(e.DB, 'h', 'uno', now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.segundos).toBe(13 * 3600 + 39 * 60); // hasta las 00:00 UTC
    const fila = await e.DB.prepare('SELECT n FROM topes_llave WHERE llave = ?').bind('h').first();
    expect(fila.n).toBe(POR_DIA);
    // Al otro día se reinicia y la fila vieja se borra.
    expect((await topeDia(e.DB, 'h', 'uno', now + 24 * 3600_000)).ok).toBe(true);
    const n = await e.DB.prepare('SELECT COUNT(*) AS n FROM topes_llave').first();
    expect(n.n).toBe(1);
  });

  it('en D1 nunca queda la llave en claro', async () => {
    const e = await montar();
    await revisarTope(e.DB, 'ml_uno', 'uno');
    const fila = await e.DB.prepare('SELECT llave FROM topes_llave').first();
    expect(fila.llave).not.toContain('ml_uno');
    expect(fila.llave).toMatch(/^[0-9a-f]{24}$/);
  });

  it('el caso del 16-dic: una ráfaga contra el API recibe 429 con Retry-After y dice cómo pedirlo junto', async () => {
    const e = await montar();
    let pasaron = 0;
    let ultimo: any;
    for (let i = 0; i < 200; i++) {
      const c = ctx(e, { authorization: 'Bearer ml_uno' });
      ultimo = await requireApiKey(c, async () => {
        pasaron++;
      });
    }
    expect(pasaron).toBe(POR_MINUTO);
    expect(ultimo.status).toBe(429);
    expect(Number(ultimo.headers['Retry-After'])).toBeGreaterThan(0);
    expect(ultimo.body.error).toMatch(/una llamada/);
  });
});
