import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import app from '../src/worker/index';
import type { Env, Site } from '../src/worker/env';
import { handleRpc } from '../src/worker/mcp';
import { rutaDe, SEO_TOOLS } from '../src/worker/mcp-seo';
// @ts-expect-error: script de Node sin tipos
import { armar } from '../scripts/skills/armar.mjs';
import { d1 } from './d1';

/** Timón en el MCP: herramientas de SEO gratis y de solo lectura, y la skill en tres partes como prompts. */

const site = { id: 's1', name: 'Uno', domain: 'uno.mx', timezone: 'UTC', currency: 'MXN', api_key: 'ml_k', created_at: 0 } as Site;
const rpc = (method: string, params?: unknown) => handleRpc({} as Env, site, { jsonrpc: '2.0', id: 1, method, params }, 'test');

describe('herramientas de SEO', () => {
  it('salen en tools/list, todas de solo lectura', async () => {
    const r: any = await rpc('tools/list');
    const seo = r.result.tools.filter((t: any) => t.name.startsWith('seo_'));
    expect(seo.map((t: any) => t.name)).toEqual(['seo_next', 'seo_context', 'seo_save_context', 'seo_summary', 'seo_opportunities', 'seo_indexing', 'seo_changes', 'seo_weekly', 'seo_positions', 'seo_redirects', 'seo_plan']);
    for (const t of seo) {
      expect(t.annotations.readOnlyHint).toBe(t.name !== 'seo_save_context');
      expect(t.annotations.destructiveHint).toBe(false);
      expect(t.inputSchema.properties.site).toBeUndefined();
    }
  });

  it('cada una va a un GET gratis de la API, nunca a lo que gasta créditos', () => {
    const rutas = SEO_TOOLS.filter((t) => t.name !== 'seo_save_context').map((t) => rutaDe(t.name, {}));
    for (const r of rutas) expect(r).toMatch(/^\/api\/v1\/seo\/(siguiente|contexto|resumen|oportunidades|indexacion|cambios|semanas|posiciones|redirects|plan)\b/);
    expect(rutas.join(' ')).not.toMatch(/serp|volumen|investigar|recoger|\/dr\b/);
  });

  it('acota los argumentos', () => {
    expect(rutaDe('seo_summary', { limit: 9999 })).toBe('/api/v1/seo/resumen?period=90d&limite=300');
    expect(rutaDe('seo_opportunities', { days: 1, brands: ['gnb', ''] })).toBe('/api/v1/seo/oportunidades?dias=7&limite=20&marca=gnb');
    expect(rutaDe('seo_context', { versions: true })).toBe('/api/v1/seo/contexto?versiones=1');
    expect(() => rutaDe('seo_summary', { period: 'custom' })).toThrow();
  });

  it('sin acceso a la API contesta un error legible, no truena', async () => {
    const r: any = await rpc('tools/call', { name: 'seo_next', arguments: {} });
    expect(r.result.isError).toBe(true);
  });
});

describe('la skill de Timón como prompts', () => {
  it('lista la puerta, las cuatro partes, las rutinas y la lista de EEAT', async () => {
    const r: any = await rpc('initialize', {});
    expect(r.result.capabilities.prompts).toBeDefined();
    const l: any = await rpc('prompts/list');
    expect(l.result.prompts.map((p: any) => p.name)).toEqual(['timon', 'timon_tecnico', 'timon_desarrollo', 'timon_creacion', 'timon_autoridad', 'timon_marca', 'timon_rutinas', 'timon_eeat', 'timon_visibilidad']);
  });

  it('cada parte trae su texto, con el EEAT ya puesto y sin marcadores', async () => {
    const texto = async (name: string, args?: unknown) => ((await rpc('prompts/get', { name, arguments: args })) as any).result.messages[0].content.text as string;
    expect(await texto('timon')).toContain('seo_next');
    const creacion = await texto('timon_creacion');
    expect(creacion).toContain('Antes de publicar');
    expect(creacion).toContain('Danny Postma');
    expect(creacion).toContain('Toda página nueva pasa los 8 pasos');
    expect(creacion).toContain('## Pendientes');
    expect(creacion).toContain('Artículo del blog');
    expect(creacion).toContain('## Marca');
    expect(await texto('timon_marca')).toContain('DESIGN.md');
    // Visibilidad en IA (GRO-1166): cotizar antes de gastar y solo hechos del cliente.
    expect(await texto('timon_visibilidad')).toMatch(/ai_quote[\s\S]*ai_check/);
    expect(await texto('timon_visibilidad')).toContain('Solo hechos que dio el cliente');
    expect(await texto('timon_rutinas')).toMatch(/Diaria[\s\S]*Semanal[\s\S]*Mensual/);
    expect(await texto('timon_desarrollo')).toContain('Si una falta, dilo en la entrega');
    for (const p of ['timon', 'timon_tecnico', 'timon_desarrollo', 'timon_creacion', 'timon_autoridad', 'timon_marca', 'timon_rutinas', 'timon_eeat', 'timon_visibilidad']) {
      const t = await texto(p);
      expect(t).not.toMatch(/\{\{|<!--/);
    }
    expect(await texto('timon', { tarea: 'mejorar /precios/' })).toContain('mejorar /precios/');
    const malo: any = await rpc('prompts/get', { name: 'no_existe' });
    expect(malo.error.code).toBe(-32602);
  });

  it('el archivo generado está al día con skills/timon/*.md', () => {
    expect(readFileSync(join(__dirname, '..', 'src', 'worker', 'timon-skills.gen.ts'), 'utf8')).toBe(armar());
  });
});

describe('POST /mcp con herramientas de SEO', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
  const setup = async () => {
    const DB = d1();
    await DB.prepare("INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES ('s1', 'Uno', 'uno.mx', 'UTC', 'MXN', 'ml_llave_de_prueba', 0)").run();
    await DB.prepare("INSERT INTO seo_contexto (site_id, actualizado, texto, quien) VALUES ('s1', 1, 'Vendemos oficinas flexibles a PyMEs en la Ciudad de México', 'test')").run();
    return { DB, ASSETS: { fetch: async () => new Response('') }, ADMIN_PASSWORD: 'pw', SESSION_SECRET: 'secret-secret-secret-secret-secret' } as any;
  };
  const call = async (e: any, name: string, args: Record<string, unknown> = {}, key = 'ml_llave_de_prueba') => {
    const r = await app.fetch(
      new Request('https://a.example/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      }),
      e,
      ctx,
    );
    return (await r.json()) as any;
  };

  it('contesta lo mismo que la API, con la llave del sitio', async () => {
    const e = await setup();
    const ctxto = await call(e, 'seo_context');
    expect(ctxto.result.isError).toBeUndefined();
    expect(JSON.parse(ctxto.result.content[0].text).contexto.texto).toContain('oficinas flexibles');
    const corto = await call(e, 'seo_save_context', { text: 'muy corto' });
    expect(corto.result.isError).toBe(true);
    const meta = '# Meta de Uno\n## Oferta\nOficinas flexibles para PyMEs en la Ciudad de México, la acción es agendar visita';
    const guardado = await call(e, 'seo_save_context', { text: meta });
    expect(guardado.result.isError).toBeUndefined();
    const despues = JSON.parse((await call(e, 'seo_context', { versions: true })).result.content[0].text);
    expect(despues.contexto.texto).toBe(meta);
    expect(despues.contexto.quien).toBe('mcp');
    expect(despues.versiones).toHaveLength(2);
    const idx = await call(e, 'seo_indexing');
    expect(JSON.parse(idx.result.content[0].text).resumen.arreglar).toBe(0);
  });
});
