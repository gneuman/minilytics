import { afterEach, describe, expect, it, vi } from 'vitest';
import { moverCreditos, saldoCreditos } from '../src/worker/creditos';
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
  it('lista herramientas de solo lectura (salvo correr la auditoría, que cobra, y la meta del negocio), sin parámetro de sitio', async () => {
    const r: any = await rpc('tools/list');
    const names = r.result.tools.map((t: any) => t.name);
    expect(names).toContain('get_overview');
    expect(names).toContain('get_bot_traffic');
    expect(names).not.toContain('list_sites');
    for (const t of r.result.tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.inputSchema.properties.site).toBeUndefined();
      // Escriben solo la auditoría (gasta créditos, por eso destructiveHint), la meta de Timón (versión nueva, nunca borra)
      // y las de visibilidad en IA que agregan preguntas, preguntan (con confirm) o guardan un reporte (GRO-1166).
      // El cerebro de marketing (GRO-1447) escribe su cuaderno, sin borrar ni gastar.
      const escriben = ['run_site_audit', 'seo_save_context', 'ai_add_questions', 'ai_check', 'report_save',
        'cerebro_set_goal', 'cerebro_log_test', 'cerebro_add_idea', 'cerebro_save_learned', 'cerebro_save_week', 'cerebro_add_numbers'];
      expect(t.annotations.readOnlyHint).toBe(!escriben.includes(t.name));
      expect(t.annotations.destructiveHint).toBe(t.name === 'run_site_audit');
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

describe('auditoría técnica por MCP: precio primero, cobra solo con el sí', () => {
  afterEach(() => vi.unstubAllGlobals());
  const sitio = { id: 's', name: 'S', domain: 's.com', timezone: 'UTC', currency: 'USD', api_key: 'ml_s', created_at: 0, client_id: 'c1' } as Site;
  async function preparar() {
    const e = { DB: d1(), SESSION_SECRET: 'x', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' } as any;
    await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0)").run();
    await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, timezone, currency, created_at, client_id) VALUES ('s', 'S', 's.com', 'ml_s', 'UTC', 'USD', 0, 'c1')").run();
    return e;
  }
  const llamar = (e: Env, name: string, args: unknown = {}) => handleRpc(e, sitio, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, 'audit-' + Math.random()) as Promise<any>;
  const datos = (r: any) => JSON.parse(r.result.content[0].text);
  function sitioFalso() {
    const llamadas: string[] = [];
    vi.stubGlobal('fetch', async (u: string | URL | Request) => {
      const url = String(u instanceof Request ? u.url : u);
      llamadas.push(url);
      if (url.endsWith('/sitemap.xml')) return new Response('<urlset><url><loc>https://s.com/</loc></url><url><loc>https://s.com/a</loc></url></urlset>', { headers: { 'content-type': 'application/xml' } });
      if (url.startsWith('https://s.com/')) return new Response('<title>Página de prueba</title><h1>x</h1>', { headers: { 'content-type': 'text/html' } });
      if (url.includes('lighthouse')) return Response.json({ status_code: 20000, cost: 0.005, tasks: [{ status_code: 20000, cost: 0.005, result: [{ categories: { performance: { score: 0.9 } }, audits: {} }] }] });
      if (url.includes('backlinks/summary')) return Response.json({ status_code: 20000, cost: 0.02, tasks: [{ status_code: 20000, cost: 0.02, result: [{ referring_domains: 5, backlinks: 50, broken_backlinks: 0, rank: 10 }] }] });
      throw new Error('fetch inesperado: ' + url);
    });
    return llamadas;
  }

  it('sin auditoría todavía lo dice; la cotización da precio, saldo y si alcanza, sin gastar', async () => {
    const e = await preparar();
    const llamadas = sitioFalso();
    expect(datos(await llamar(e, 'get_site_audit'))).toMatchObject({ audit: null });
    const q = datos(await llamar(e, 'quote_site_audit'));
    expect(q).toMatchObject({ seo_on: true, included: false, max_price_usd: 0.4, credits_balance_usd: 0, covered: false, already_this_month: false });
    expect(q.notes).toMatch(/Not enough credits/);
    expect(llamadas).toHaveLength(0);
  });

  it('sin cotización, con una vencida, usada o de otro sitio no corre ni cobra', async () => {
    const e = await preparar();
    const llamadas = sitioFalso();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    expect((await llamar(e, 'run_site_audit')).result.content[0].text).toMatch(/"quote_id" is required/);
    expect((await llamar(e, 'run_site_audit', { quote_id: 'inventada' })).result.content[0].text).toMatch(/does not exist, expired/);
    const q = datos(await llamar(e, 'quote_site_audit'));
    expect(q.quote_id).toMatch(/\w+/);
    // Expired: 16 minutes later.
    await e.DB.prepare('UPDATE seo_cache SET fetched_at = fetched_at - ? WHERE key = ?').bind(16 * 60_000, 'mcp:cotizacion:' + q.quote_id).run();
    expect((await llamar(e, 'run_site_audit', { quote_id: q.quote_id })).result.content[0].text).toMatch(/expired/);
    // Another site's quote.
    await e.DB.prepare("INSERT INTO seo_cache (key, value, fetched_at) VALUES ('mcp:cotizacion:ajena', ?, ?)").bind(JSON.stringify({ site: 'otro', precio: 1 }), Date.now()).run();
    expect((await llamar(e, 'run_site_audit', { quote_id: 'ajena' })).result.isError).toBe(true);
    expect(llamadas).toHaveLength(0);
    expect(await saldoCreditos(e, 'c1')).toBe(5);
  });

  it('sin saldo no da cotización; si el precio sube después de cotizar, no corre', async () => {
    const e = await preparar();
    sitioFalso();
    expect(datos(await llamar(e, 'quote_site_audit'))).toMatchObject({ quote_id: null, covered: false });
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const q = datos(await llamar(e, 'quote_site_audit'));
    await e.DB.prepare("INSERT INTO ajustes (k, v) VALUES ('dfs_multiplicador', '10') ON CONFLICT(k) DO UPDATE SET v = excluded.v").run();
    expect((await llamar(e, 'run_site_audit', { quote_id: q.quote_id })).result.content[0].text).toMatch(/more than the 0.4 USD quoted/);
    expect(await saldoCreditos(e, 'c1')).toBe(5);
  });

  it('con la cotización aceptada cobra una sola vez y devuelve lo que no usó', async () => {
    const e = await preparar();
    sitioFalso();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const q = datos(await llamar(e, 'quote_site_audit'));
    expect(q).toMatchObject({ max_price_usd: 0.4, covered: true });
    const r = datos(await llamar(e, 'run_site_audit', { quote_id: q.quote_id }));
    expect(r).toMatchObject({ already_existed: false, audit: { title: expect.stringMatching(/^Salud del sitio/) } });
    // 2 Lighthouse (0.005) + backlinks (0.02) = 0.03 × 5 = 0.15
    expect(r.credits_left_usd).toBeCloseTo(4.85, 2);
    expect(datos(await llamar(e, 'get_site_audit')).audit.id).toBe(r.audit.id);

    // The same month: no quote needed, returns the one already made, free.
    expect(datos(await llamar(e, 'quote_site_audit'))).toMatchObject({ already_this_month: true, max_price_usd: 0, quote_id: null });
    expect(datos(await llamar(e, 'run_site_audit'))).toMatchObject({ already_existed: true, audit: { id: r.audit.id } });
    expect(await saldoCreditos(e, 'c1')).toBeCloseTo(4.85, 2);
  });

  it('con el SEO apagado no corre ni cobra', async () => {
    const e = await preparar();
    await e.DB.prepare("UPDATE sites SET seo_activo = 0 WHERE id = 's'").run();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    expect(datos(await llamar(e, 'quote_site_audit'))).toMatchObject({ seo_on: false, quote_id: null });
    await e.DB.prepare('UPDATE sites SET seo_activo = 1').run();
    const q = datos(await llamar(e, 'quote_site_audit'));
    await e.DB.prepare('UPDATE sites SET seo_activo = 0').run();
    const r = await llamar(e, 'run_site_audit', { quote_id: q.quote_id });
    expect(r.result.content[0].text).toMatch(/SEO is switched off/);
    expect(await saldoCreditos(e, 'c1')).toBe(5);
  });
});
