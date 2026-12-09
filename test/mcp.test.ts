import { describe, expect, it } from 'vitest';
import app from '../src/worker/index';
import type { Env, Site } from '../src/worker/env';
import { DIMENSIONS, handleRpc, humanize, rateLimited, TOOLS } from '../src/worker/mcp';
import { d1 } from './d1';

/** MCP de solo lectura. Portado de surendrapandar/minilytics (MIT), commits da22a80 y c801d5f, más pruebas del fork. */

const site = { id: 's1', name: 'Uno', domain: 'uno.mx', timezone: 'UTC', currency: 'MXN', api_key: 'ml_k', created_at: 0 } as Site;
const env = {} as Env;
const rpc = (method: string, params?: unknown) => handleRpc(env, site, { jsonrpc: '2.0', id: 1, method, params }, 'test');

describe('protocolo MCP', () => {
  it('negocia la versión del protocolo y describe el servidor', async () => {
    const r: any = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(r.result.protocolVersion).toBe('2025-03-26');
    expect(r.result.serverInfo.name).toBe('minilytics');
    expect(r.result.serverInfo.title).toContain('uno.mx');
    const unknown: any = await rpc('initialize', { protocolVersion: '1999-01-01' });
    expect(unknown.result.protocolVersion).toBe('2025-06-18');
  });
  it('lista herramientas de solo lectura (salvo la meta del negocio), sin parámetro de sitio', async () => {
    const r: any = await rpc('tools/list');
    const names = r.result.tools.map((t: any) => t.name);
    expect(names).toContain('get_overview');
    expect(names).toContain('get_bot_traffic');
    expect(names).not.toContain('list_sites');
    for (const t of r.result.tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.inputSchema.properties.site).toBeUndefined();
      // Lo único que escribe es la meta del negocio de Timón (una versión nueva, nunca borra).
      expect(t.annotations.readOnlyHint).toBe(t.name !== 'seo_save_context');
      expect(t.annotations.destructiveHint).toBe(false);
    }
  });
  it('no contesta notificaciones y rechaza métodos o herramientas desconocidos', async () => {
    expect(await handleRpc(env, site, { jsonrpc: '2.0', method: 'notifications/initialized' }, 'test')).toBeNull();
    expect(((await rpc('nope')) as any).error.code).toBe(-32601);
    expect(((await rpc('tools/call', { name: 'drop_tables' })) as any).error.code).toBe(-32602);
    expect(((await handleRpc(env, site, { id: 1 } as any, 'test')) as any).error.code).toBe(-32600);
  });
  it('convierte una entrada mala en un error legible', async () => {
    const r: any = await rpc('tools/call', { name: 'get_breakdown', arguments: { dimension: 'nada' } });
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toMatch(/Unknown dimension/);
  });
  it('ofrece todos los desgloses del panel', () => {
    const schema = TOOLS.find((t) => t.name === 'get_breakdown')!.inputSchema as any;
    expect(schema.properties.dimension.enum).toEqual(DIMENSIONS);
  });
});

describe('resultados para la IA', () => {
  it('moneda en unidades, segundos y fechas ISO, sin secretos', () => {
    const out = humanize({ amount: 1999, spent: 500, avgDuration: 42_000, ts: 0, api_key: 'ml_x', share_token: 't', lat: 1, props: '{"plan":"pro"}', name: null }, 2);
    expect(out).toEqual({ amount: 19.99, spent: 5, avgDuration: 42, ts: '1970-01-01T00:00:00.000Z', props: { plan: 'pro' } });
  });
});

describe('límite de llamadas', () => {
  it('permite 150 llamadas por ventana y por sitio', () => {
    const now = 1_000_000;
    for (let i = 0; i < 150; i++) expect(rateLimited('k', now)).toBe(false);
    expect(rateLimited('k', now)).toBe(true);
    expect(rateLimited('otra', now)).toBe(false);
    expect(rateLimited('k', now + 5 * 60_000 + 1)).toBe(false);
  });
});

describe('POST /mcp', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
  const setup = async () => {
    const DB = d1();
    await DB.prepare("INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES ('s1', 'Uno', 'uno.mx', 'UTC', 'MXN', 'ml_llave_de_prueba', 0)").run();
    return { DB, ASSETS: { fetch: async () => new Response('') }, ADMIN_PASSWORD: 'pw', SESSION_SECRET: 'secret-secret-secret-secret-secret' } as any;
  };
  const post = (e: any, body: unknown, key?: string) =>
    app.fetch(
      new Request('https://a.example/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify(body),
      }),
      e,
      ctx,
    );

  it('sin llave o con una llave mala da 401', async () => {
    const e = await setup();
    expect((await post(e, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(401);
    expect((await post(e, { jsonrpc: '2.0', id: 1, method: 'ping' }, 'ml_otra')).status).toBe(401);
  });

  it('con la llave del sitio contesta las herramientas de ese sitio', async () => {
    const e = await setup();
    const r = await post(e, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_overview', arguments: { period: '7d', compare: true } } }, 'ml_llave_de_prueba');
    expect(r.status).toBe(200);
    const body: any = await r.json();
    expect(body.result.isError).toBeUndefined();
    const data = JSON.parse(body.result.content[0].text);
    expect(data.site).toEqual({ id: 's1', domain: 'uno.mx' });
    expect(data.series[0]).toHaveProperty('prevVisitors');
    const bots: any = await (await post(e, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_bot_traffic', arguments: {} } }, 'ml_llave_de_prueba')).json();
    expect(JSON.parse(bots.result.content[0].text).total.requests).toBe(0);
  });

  it('GET no abre un flujo: 405', async () => {
    const e = await setup();
    const r = await app.fetch(new Request('https://a.example/mcp', { headers: { authorization: 'Bearer ml_llave_de_prueba' } }), e, ctx);
    expect(r.status).toBe(405);
  });
});
