import { afterEach, describe, expect, it, vi } from 'vitest';
import { movimientos, moverCreditos, prepagar, saldoCreditos, seoDelSitio } from '../src/worker/creditos';
import { correr } from '../src/worker/flujos';
import { d1 } from './d1';

async function env() {
  const e = { DB: d1(), SESSION_SECRET: 'secreto-de-prueba', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' } as any;
  await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0)").run();
  await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, timezone, currency, created_at, client_id) VALUES ('s', 'S', 's.com', 'ml_s', 'UTC', 'USD', 0, 'c1')").run();
  return e;
}
const site = { id: 's', name: 'S', domain: 's.com', timezone: 'UTC', currency: 'USD', api_key: 'ml_s', dodo_webhook_secret: null, stripe_webhook_secret: null, created_at: 0, client_id: 'c1' };

describe('prepago (INT-2288)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('toma el máximo antes y devuelve lo que no se usó, una sola vez', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 10, 'Recarga');
    const pago = await prepagar(e, site, 0.1, 'Prueba', 'r1');
    expect(pago.cobrado).toBe(0.5); // 0.1 × 5
    expect(await saldoCreditos(e, 'c1')).toBe(9.5);
    expect(await pago.cerrar(0.03)).toBe(0.35);
    expect(await pago.cerrar(0)).toBe(0);
    expect(await saldoCreditos(e, 'c1')).toBe(9.85);
    expect((await movimientos(e, 'c1')).map((m: any) => m.concepto)).toEqual(expect.arrayContaining(['Prueba', 'Prueba: lo que no se usó']));
  });

  it('nunca devuelve más de lo que tomó', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 10, 'Recarga');
    const pago = await prepagar(e, site, 0.1, 'Prueba');
    expect(await pago.cerrar(5)).toBe(0);
    expect(await saldoCreditos(e, 'c1')).toBe(9.5);
  });

  it('sin créditos o con el SEO del sitio apagado se niega sin mover nada; un sitio propio no paga, pero también se apaga', async () => {
    const e = await env();
    await expect(prepagar(e, site, 0.1, 'Prueba')).rejects.toThrow(/Faltan créditos/);
    await moverCreditos(e, 'c1', 10, 'Recarga');
    await e.DB.prepare("UPDATE sites SET seo_activo = 0 WHERE id = 's'").run();
    await expect(prepagar(e, site, 0.1, 'Prueba')).rejects.toThrow(/apagado/);
    expect(await saldoCreditos(e, 'c1')).toBe(10);
    await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, created_at) VALUES ('mio', 'Mío', 'mio.com', 'ml_mio', 0)").run();
    expect((await prepagar(e, { id: 'mio', client_id: null }, 0.1, 'Prueba')).cobrado).toBe(0);
    await e.DB.prepare("UPDATE sites SET seo_activo = 0 WHERE id = 'mio'").run();
    await expect(prepagar(e, { id: 'mio', client_id: null }, 0.1, 'Prueba')).rejects.toThrow(/apagado/);
  });

  it('dice el SEO de cada sitio para el filtro de n8n', () => {
    expect(seoDelSitio({ client_id: null, seo_activo: 1, seo_incluido: null })).toBe('propio');
    expect(seoDelSitio({ client_id: null, seo_activo: 0, seo_incluido: null })).toBe('apagado');
    expect(seoDelSitio({ client_id: 'c', seo_activo: 0, seo_incluido: 1 })).toBe('apagado');
    expect(seoDelSitio({ client_id: 'c', seo_activo: 1, seo_incluido: 0 })).toBe('activo');
    expect(seoDelSitio({ client_id: 'c', seo_activo: 1, seo_incluido: 1 })).toBe('incluido');
  });

  it('competencia: si DataForSEO falla a la mitad, el cliente recupera todo', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    let saldoDurante: number | null = null;
    vi.stubGlobal('fetch', async (u: string | URL | Request) => {
      const url = String(u instanceof Request ? u.url : u);
      saldoDurante ??= await saldoCreditos(e, 'c1');
      if (url.includes('competitors_domain')) return Response.json({ status_code: 20000, cost: 0.01, tasks: [{ status_code: 20000, cost: 0.01, result: [{ items: [{ domain: 'b.com', intersections: 9 }] }] }] });
      return Response.json({ status_code: 50000, status_message: 'Internal error' }, { status: 500 });
    });
    await expect(correr(e, site, 'competencia_mes', 'test')).rejects.toThrow();
    expect(saldoDurante).toBeLessThan(5); // ya se había tomado antes de llamar
    expect(await saldoCreditos(e, 'c1')).toBe(5);
  });

  it('salud y competencia no llaman a nadie con el SEO apagado', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    await e.DB.prepare("UPDATE sites SET seo_activo = 0 WHERE id = 's'").run();
    const llamadas: string[] = [];
    vi.stubGlobal('fetch', async (u: string | URL | Request) => {
      llamadas.push(String(u));
      throw new Error('no debería llamar');
    });
    await expect(correr(e, site, 'salud_mes', 'test')).rejects.toThrow(/apagado/);
    await expect(correr(e, site, 'competencia_mes', 'test')).rejects.toThrow(/apagado/);
    expect(llamadas).toEqual([]);
  });
});

describe('catálogo de Flujos (INT-2288)', () => {
  it('dice en la tarjeta si no corre por SEO apagado o por créditos', async () => {
    const { catalogo } = await import('../src/worker/flujos');
    const e = await env();
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 500 }));
    const bloqueo = async () => Object.fromEntries((await catalogo(e, site)).flujos.filter((f: any) => f.bloqueo).map((f: any) => [f.id, f.bloqueo]));
    expect(await bloqueo()).toEqual({ salud_mes: 'Faltan créditos', competencia_mes: 'Faltan créditos' });
    await moverCreditos(e, 'c1', 5, 'Recarga');
    expect(await bloqueo()).toEqual({});
    await e.DB.prepare("UPDATE sites SET seo_activo = 0 WHERE id = 's'").run();
    expect(await bloqueo()).toEqual({ salud_mes: 'SEO apagado', competencia_mes: 'SEO apagado' });
    // Own site: no credits needed, but its SEO switches off too.
    await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, created_at, seo_activo) VALUES ('mio', 'Mío', 'mio.com', 'ml_mio', 0, 0)").run();
    const mio = { ...site, id: 'mio', domain: 'mio.com', client_id: null };
    const c = await catalogo(e, mio);
    expect(c.sitio.seoActivo).toBe(false);
    expect(c.flujos.find((f: any) => f.id === 'salud_mes')?.bloqueo).toBe('SEO apagado');
    vi.unstubAllGlobals();
  });
});
