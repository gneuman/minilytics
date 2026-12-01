// La llave maestra (mla_) lee y escribe cualquier sitio con x-sitio, en todas las rutas del API.
// Gabriel lo corrigió dos veces (GRO-1046, 2026-12-01): «necesito poder ver TODOS los sitios con mi API maestra».
import { describe, expect, it } from 'vitest';
import { nuevaLlaveAgentes } from '../src/worker/agentes';
import { requireApiKey, siteFromApiKey } from '../src/worker/env';
import { handleGoalApi } from '../src/worker/payments';
import { d1 } from './d1';

async function montar() {
  const e = { DB: d1(), SESSION_SECRET: 's' } as any;
  for (const id of ['uno', 'dos'])
    await e.DB.prepare('INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, id, `${id}.com`, 'UTC', 'USD', `ml_${id}`, Date.now()).run();
  return { e, maestra: await nuevaLlaveAgentes(e) };
}

/** The bits of a Hono Context these functions read. */
function ctx(e: any, headers: Record<string, string>, query: Record<string, string> = {}, body: unknown = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const vars: Record<string, unknown> = {};
  return {
    env: e,
    req: { header: (n: string) => h[n.toLowerCase()], query: (n: string) => query[n], json: async () => body },
    set: (k: string, v: unknown) => (vars[k] = v),
    get: (k: string) => vars[k],
    json: (b: unknown, status = 200) => ({ status, body: b }),
    vars,
  } as any;
}

describe('llave maestra (mla_) en todo el API', () => {
  it('abre cualquier sitio por id o por dominio', async () => {
    const { e, maestra } = await montar();
    expect((await siteFromApiKey(ctx(e, { authorization: `Bearer ${maestra}`, 'x-sitio': 'uno' })))?.id).toBe('uno');
    expect((await siteFromApiKey(ctx(e, { authorization: `Bearer ${maestra}`, 'x-sitio': 'https://www.dos.com/' })))?.id).toBe('dos');
    expect((await siteFromApiKey(ctx(e, { authorization: `Bearer ${maestra}` }, { sitio: 'dos' })))?.id).toBe('dos');
  });

  it('la llave de un sitio sigue abriendo solo ese sitio', async () => {
    const { e } = await montar();
    expect((await siteFromApiKey(ctx(e, { authorization: 'Bearer ml_uno', 'x-sitio': 'dos' })))?.id).toBe('uno');
  });

  it('una mla_ falsa o un sitio que no existe no abren nada', async () => {
    const { e } = await montar();
    expect(await siteFromApiKey(ctx(e, { authorization: 'Bearer mla_falsa', 'x-sitio': 'uno' }))).toBeNull();
    const { e: e2, maestra } = await montar();
    expect(await siteFromApiKey(ctx(e2, { authorization: `Bearer ${maestra}`, 'x-sitio': 'nadie' }))).toBeNull();
  });

  it('sin x-sitio contesta 400 diciendo qué falta, no un 401 mudo', async () => {
    const { e, maestra } = await montar();
    const r: any = await requireApiKey(ctx(e, { authorization: `Bearer ${maestra}` }), async () => {});
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/x-sitio/);
  });

  it('cada falla dice su causa: llave mala 401, sitio que no existe 404, también en /goals', async () => {
    const { e, maestra } = await montar();
    const goal = (h: Record<string, string>) => handleGoalApi(ctx(e, h, {}, { email: 'a@x.com', name: 'g' })) as any;
    expect((await goal({ authorization: 'Bearer mla_falsa' })).status).toBe(401);
    expect((await goal({ authorization: `Bearer ${maestra}` })).status).toBe(400);
    const r = await goal({ authorization: `Bearer ${maestra}`, 'x-sitio': 'nadie.com' });
    expect(r.status).toBe(404);
    expect(r.body.error).toMatch(/nadie\.com/);
  });

  it('escribe: /api/v1/goals acepta la maestra (ya no da «invalid api key»)', async () => {
    const { e, maestra } = await montar();
    const r: any = await handleGoalApi(ctx(e, { authorization: `Bearer ${maestra}`, 'x-sitio': 'uno' }, {}, { email: 'nadie@x.com', name: 'reserva_completada' }));
    expect(r.status).toBe(404); // pasó la llave; solo no hay visitante con ese correo
    expect(r.body.error).toBe('visitor not found');
  });
});
