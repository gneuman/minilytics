import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Site } from '../src/worker/env';
import { handleRpc } from '../src/worker/mcp';
import { moverCreditos, saldoCreditos } from '../src/worker/creditos';
import { PRECIO_ANALISIS_USD, precioAnalisis } from '../src/worker/starter';
// @ts-expect-error: script de Node sin tipos
import { armarStarter } from '../scripts/skills/armar.mjs';
import { d1 } from './d1';

/** AutoridadPro Starter en el conector (GRO-1199): 5 pasos como prompts y el análisis de posts a 2 USD. */

async function env() {
  const e = { DB: d1(), SESSION_SECRET: 'secreto-de-prueba', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' } as any;
  await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0)").run();
  await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, timezone, currency, created_at, client_id, starter_activo) VALUES ('s', 'S', 's.com', 'ml_s', 'UTC', 'USD', 0, 'c1', 1)").run();
  return e;
}
const base = { id: 's', name: 'S', domain: 's.com', timezone: 'UTC', currency: 'USD', api_key: 'ml_s', dodo_webhook_secret: null, stripe_webhook_secret: null, created_at: 0, client_id: 'c1' };
const prendido = { ...base, starter_activo: 1 } as Site;
const apagado = { ...base, starter_activo: 0 } as Site;

let n = 0;
const rpc = (e: any, site: Site, method: string, params?: unknown, fetcher?: typeof fetch) =>
  handleRpc(e, site, { jsonrpc: '2.0', id: ++n, method, params }, `t${n}`) as Promise<any>;
const tool = async (e: any, site: Site, name: string, args: Record<string, unknown>) => {
  const r = await rpc(e, site, 'tools/call', { name, arguments: args });
  return { error: !!r.result?.isError, data: r.result?.isError ? r.result.content[0].text : JSON.parse(r.result.content[0].text), raw: r };
};

/** DataForSEO de mentira: encola, y al recoger contesta según `alRecoger` (en cola, listo o perdido). */
function dfsQueEncola(alRecoger: 'cola' | 'listo' | 'perdido' = 'cola') {
  const llamadas: string[] = [];
  const f = (async (url: string) => {
    const u = String(url);
    llamadas.push(u);
    if (u.includes('task_post')) return new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: `t-${llamadas.length}`, status_code: 20100, cost: 0.0006 }] }));
    if (alRecoger === 'cola') return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 40602 }] }));
    if (alRecoger === 'perdido') return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 40400, status_message: 'Not Found' }] }));
    const result = u.includes('serp/')
      ? [{ items: [{ type: 'organic', rank_group: 1, domain: 'www.rival.mx', url: 'https://rival.mx/a', title: 'Rival' }, { type: 'people_also_ask', items: [{ title: '¿Cuánto cuesta?' }] }] }]
      : [{ keyword: 'cómo cotizar una mudanza', search_volume: 320, cpc: 1.2, competition: 'LOW' }];
    return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, result }] }));
  }) as unknown as typeof fetch;
  return { f, llamadas };
}

describe('precio del análisis', () => {
  it('2 USD fijos a un cliente; gratis con su llave, incluido o sitio propio', () => {
    expect(PRECIO_ANALISIS_USD).toBe(2);
    expect(precioAnalisis({ cliente: true, incluido: false, byok: false })).toEqual({ precio: 2, motivo: 'creditos' });
    expect(precioAnalisis({ cliente: true, incluido: false, byok: true })).toEqual({ precio: 0, motivo: 'llave_propia' });
    expect(precioAnalisis({ cliente: true, incluido: true, byok: false })).toEqual({ precio: 0, motivo: 'incluido' });
    expect(precioAnalisis({ cliente: false, incluido: false, byok: false })).toEqual({ precio: 0, motivo: 'propio' });
  });
});

describe('el interruptor Starter', () => {
  it('apagado: ni prompts ni herramientas de Starter', async () => {
    const e = await env();
    const p = await rpc(e, apagado, 'prompts/list');
    expect(p.result.prompts.some((x: any) => x.name.startsWith('starter'))).toBe(false);
    const t = await rpc(e, apagado, 'tools/list');
    expect(t.result.tools.some((x: any) => x.name.endsWith('post_analysis'))).toBe(false);
    const g = await rpc(e, apagado, 'prompts/get', { name: 'starter' });
    expect(g.error.code).toBe(-32602);
    const c = await rpc(e, apagado, 'tools/call', { name: 'quote_post_analysis', arguments: { search: 'x' } });
    expect(c.error.code).toBe(-32602);
  });

  it('prendido: la puerta y los 5 pasos en orden, y las 3 herramientas', async () => {
    const e = await env();
    const p = await rpc(e, prendido, 'prompts/list');
    expect(p.result.prompts.map((x: any) => x.name).filter((x: string) => x.startsWith('starter'))).toEqual([
      'starter', 'starter_viernes', 'starter_estrellas', 'starter_video_largo', 'starter_semana', 'starter_programar',
    ]);
    const t = await rpc(e, prendido, 'tools/list');
    const names = t.result.tools.map((x: any) => x.name);
    expect(names).toEqual(expect.arrayContaining(['quote_post_analysis', 'run_post_analysis', 'get_post_analysis']));
    const run = t.result.tools.find((x: any) => x.name === 'run_post_analysis');
    expect(run.annotations.destructiveHint).toBe(true);
    const ini = await rpc(e, prendido, 'initialize', {});
    expect(ini.result.instructions).toContain('AutoridadPro Starter');
    const g = await rpc(e, prendido, 'prompts/get', { name: 'starter_semana' });
    expect(g.result.messages[0].content.text).toMatch(/quote_post_analysis[\s\S]*run_post_analysis/);
  });

  it('el archivo generado está al día con skills/starter/*.md', () => {
    expect(readFileSync(join(__dirname, '..', 'src', 'worker', 'starter-skills.gen.ts'), 'utf8')).toBe(armarStarter());
  });
});

describe('cotizar y correr el análisis', () => {
  it('sin créditos no da quote_id ni cobra', async () => {
    const e = await env();
    const q = await tool(e, prendido, 'quote_post_analysis', { search: 'cómo cotizar una mudanza' });
    expect(q.data).toMatchObject({ quote_id: null, price_usd: 2, covered: false, credits_balance_usd: 0 });
  });

  it('cobra 2 USD una sola vez por cotización, y sin quote_id no corre', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const sin = await tool(e, prendido, 'run_post_analysis', {});
    expect(sin.error).toBe(true);
    expect(sin.data).toContain('Nothing was charged');

    const { f, llamadas } = dfsQueEncola();
    const realFetch = globalThis.fetch;
    globalThis.fetch = f;
    try {
      const q = await tool(e, prendido, 'quote_post_analysis', { search: 'cómo cotizar una mudanza' });
      expect(q.data.quote_id).toBeTruthy();
      const r = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      expect(r.error).toBe(false);
      expect(r.data).toMatchObject({ charged_usd: 2, credits_left_usd: 3, ready: false, search: 'cómo cotizar una mudanza' });
      expect(llamadas).toHaveLength(2); // SERP + volumen, en la cola estándar

      const otra = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      expect(otra.error).toBe(true);
      expect(await saldoCreditos(e, 'c1')).toBe(3);

      // Leerlo mientras sigue en cola es gratis y no vuelve a pedir nada.
      const g = await tool(e, prendido, 'get_post_analysis', { analysis_id: r.data.analysis_id });
      expect(g.data.ready).toBe(false);
      expect(llamadas.filter((u) => u.includes('task_post'))).toHaveLength(2);
      expect(await saldoCreditos(e, 'c1')).toBe(3);

      // Otro sitio no lo puede leer.
      const ajeno = await tool(e, { ...prendido, id: 'otro' } as Site, 'get_post_analysis', { analysis_id: r.data.analysis_id });
      expect(ajeno.error).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('cuando DataForSEO regresa, lo trae listo sin volver a cobrar', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const { f, llamadas } = dfsQueEncola('listo');
    const realFetch = globalThis.fetch;
    globalThis.fetch = f;
    try {
      const q = await tool(e, prendido, 'quote_post_analysis', { search: 'cómo cotizar una mudanza' });
      const r = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      const g = await tool(e, prendido, 'get_post_analysis', { analysis_id: r.data.analysis_id });
      expect(g.data).toMatchObject({ ready: true, monthly_searches: 320, people_also_ask: ['¿Cuánto cuesta?'] });
      expect(g.data.top_results[0]).toMatchObject({ posicion: 1, dominio: 'rival.mx' });
      expect(llamadas.filter((u) => u.includes('task_post'))).toHaveLength(2);
      expect(await saldoCreditos(e, 'c1')).toBe(3);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('si DataForSEO pierde la tarea, devuelve los créditos una vez y no la vuelve a pedir', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const { f, llamadas } = dfsQueEncola('perdido');
    const realFetch = globalThis.fetch;
    globalThis.fetch = f;
    try {
      const q = await tool(e, prendido, 'quote_post_analysis', { search: 'mudanzas cdmx' });
      const r = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      expect(await saldoCreditos(e, 'c1')).toBe(3);
      const g = await tool(e, prendido, 'get_post_analysis', { analysis_id: r.data.analysis_id });
      expect(g.data).toMatchObject({ failed: true, ready: false });
      expect(await saldoCreditos(e, 'c1')).toBe(5);
      await tool(e, prendido, 'get_post_analysis', { analysis_id: r.data.analysis_id });
      expect(await saldoCreditos(e, 'c1')).toBe(5);
      expect(llamadas.filter((u) => u.includes('task_post'))).toHaveLength(2);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('dos lecturas al mismo tiempo devuelven una sola vez', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const { f } = dfsQueEncola('perdido');
    const realFetch = globalThis.fetch;
    globalThis.fetch = f;
    try {
      const q = await tool(e, prendido, 'quote_post_analysis', { search: 'mudanzas gdl' });
      const r = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      await Promise.all([1, 2, 3].map(() => tool(e, prendido, 'get_post_analysis', { analysis_id: r.data.analysis_id })));
      expect(await saldoCreditos(e, 'c1')).toBe(5);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('si ya regresó pero su copia venció, no devuelve (se pagó)', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const { f } = dfsQueEncola('listo');
    const realFetch = globalThis.fetch;
    globalThis.fetch = f;
    try {
      const q = await tool(e, prendido, 'quote_post_analysis', { search: 'mudanzas mty' });
      const r = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      // Llega el cron, lo recoge, y la copia vence antes de que alguien lo lea.
      const { recoger } = await import('../src/worker/lib/dataforseo');
      await recoger(e, { fetcher: f });
      await e.DB.prepare("UPDATE seo_cache SET fetched_at = 0 WHERE key LIKE 'dfs:%'").run();
      const g = await tool(e, prendido, 'get_post_analysis', { analysis_id: r.data.analysis_id });
      expect(g.data.failed).toBe(true);
      expect(await saldoCreditos(e, 'c1')).toBe(3);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('con el SEO del sitio apagado no cotiza ni cobra', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    await e.DB.prepare("UPDATE sites SET seo_activo = 0 WHERE id = 's'").run();
    const q = await tool(e, prendido, 'quote_post_analysis', { search: 'x' });
    expect(q.data).toMatchObject({ quote_id: null, covered: false });
    expect(await saldoCreditos(e, 'c1')).toBe(5);
  });

  it('si DataForSEO falla al pedirlo, devuelve los créditos', async () => {
    const e = await env();
    await moverCreditos(e, 'c1', 5, 'Recarga');
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ status_code: 40100, status_message: 'You are not authorized' }), { status: 401 })) as unknown as typeof fetch;
    try {
      const q = await tool(e, prendido, 'quote_post_analysis', { search: 'mudanzas cdmx' });
      const r = await tool(e, prendido, 'run_post_analysis', { quote_id: q.data.quote_id });
      expect(r.error).toBe(true);
      expect(r.data).toContain('given back');
      expect(await saldoCreditos(e, 'c1')).toBe(5);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('un sitio propio no paga', async () => {
    const e = await env();
    await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, created_at, starter_activo) VALUES ('mio', 'Mío', 'mio.com', 'ml_mio', 0, 1)").run();
    const q = await tool(e, { ...prendido, id: 'mio', client_id: null } as Site, 'quote_post_analysis', { search: 'x' });
    expect(q.data).toMatchObject({ price_usd: 0, covered: true });
    expect(q.data.quote_id).toBeTruthy();
  });
});
