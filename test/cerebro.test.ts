import { describe, expect, it } from 'vitest';
import app from '../src/worker/index';
import { lunesDe, siguientePaso } from '../src/worker/cerebro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { d1 } from './d1';

/** El cerebro de marketing por sitio (GRO-1447): nace con el sitio, cada llave ve solo el suyo, y el MCP contesta lo de la API. */

const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
const DIA = 86_400_000;

// El tope de llamadas es por llave y vive en memoria: cada prueba usa llaves nuevas para no toparse con 60 por minuto.
let llaves = { uno: 'ml_uno', dos: 'ml_dos' };
async function setup() {
  const DB = d1();
  const n = Math.random().toString(36).slice(2, 10);
  llaves = { uno: `ml_uno_${n}`, dos: `ml_dos_${n}` };
  await DB.prepare("INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES ('s1', 'Uno', 'uno.mx', 'UTC', 'MXN', ?, 0)").bind(llaves.uno).run();
  await DB.prepare("INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at) VALUES ('s2', 'Dos', 'dos.mx', 'UTC', 'MXN', ?, 0)").bind(llaves.dos).run();
  return { DB, ASSETS: { fetch: async () => new Response('') }, ADMIN_PASSWORD: 'pw', SESSION_SECRET: 'secret-secret-secret-secret-secret' } as any;
}

const pedir = async (e: any, path: string, init: { method?: string; body?: unknown; key?: string } = {}) => {
  const r = await app.fetch(
    new Request(`https://a.example${path}`, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${init.key === 'ml_dos' ? llaves.dos : init.key === 'ml_nada' ? 'ml_nada' : (init.key ?? llaves.uno)}` },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
    e,
    ctx,
  );
  return { status: r.status, body: (await r.json()) as any };
};

const mcp = async (e: any, name: string, args: Record<string, unknown> = {}, key?: string) => {
  const r = await pedir(e, '/mcp', { method: 'POST', key, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
  const res = r.body.result;
  return { error: res.isError ? res.content[0].text : null, data: res.isError ? null : JSON.parse(res.content[0].text) };
};

const hoy = new Date().toISOString().slice(0, 10);
const diaAtras = (n: number) => new Date(Date.now() - n * DIA).toISOString().slice(0, 10);

describe('cerebro de marketing', () => {
  it('nace vacío con el sitio: primero lo que es verdad, después la meta', async () => {
    const e = await setup();
    const r = await pedir(e, '/api/v1/cerebro');
    expect(r.status).toBe(200);
    expect(r.body.siguiente.paso).toBe('verdad');
    await e.DB.prepare("INSERT INTO seo_contexto (site_id, actualizado, texto, quien) VALUES ('s1', 1, 'Vendemos oficinas flexibles a PyMEs en la Ciudad de México', 't')").run();
    const r2 = await mcp(e, 'cerebro_next');
    expect(r2.data.siguiente).toMatchObject({ paso: 'meta', quien: 'persona' });
    expect(r2.data.metas).toEqual([]);
  });

  it('la meta solo la pone el dueño', async () => {
    const e = await setup();
    const meta = { meta: 'Reuniones de venta', numero: 'reuniones', cuenta: 28, inicio: 3, objetivo: 12, fecha: '2027-01-26' };
    expect((await pedir(e, '/api/v1/cerebro/metas', { method: 'PUT', body: { metas: [meta] } })).status).toBe(400);
    const ok = await mcp(e, 'cerebro_set_goal', { goals: [meta], approved_by: 'Dueño' });
    expect(ok.error).toBeNull();
    const malo = await mcp(e, 'cerebro_set_goal', { goals: [{ ...meta, fecha: '26/01/2027' }], approved_by: 'Dueño' });
    expect(malo.error).toMatch(/2027-01-26/);
    const r = await pedir(e, '/api/v1/cerebro');
    expect(r.body.metas).toHaveLength(1);
    expect(r.body.metas[0]).toMatchObject({ numero: 'reuniones', objetivo: 12, quien: 'Dueño' });
  });

  it('cada llave ve y escribe solo su sitio', async () => {
    const e = await setup();
    await mcp(e, 'cerebro_add_idea', { idea: 'Regalo con correo' });
    expect((await pedir(e, '/api/v1/cerebro')).body.cuantas.ideas).toBe(1);
    expect((await pedir(e, '/api/v1/cerebro', { key: 'ml_dos' })).body.cuantas.ideas).toBe(0);
    expect((await pedir(e, '/api/v1/cerebro', { key: 'ml_nada' })).status).toBe(401);
  });

  it('números de fuera: sin ceros inventados y sin pisar un día sin decirlo', async () => {
    const e = await setup();
    const sin = await mcp(e, 'cerebro_add_numbers', { rows: [{ fecha: hoy, numero: 'visitantes', valor: 3 }] });
    expect(sin.error).toMatch(/Minilytics solo/);
    expect((await mcp(e, 'cerebro_add_numbers', { rows: [{ fecha: hoy, numero: 'reuniones', valor: 2 }] })).error).toBeNull();
    expect((await mcp(e, 'cerebro_add_numbers', { rows: [{ fecha: hoy, numero: 'reuniones', valor: 2 }] })).error).toBeNull(); // mismo valor: nada que corregir
    expect((await mcp(e, 'cerebro_add_numbers', { rows: [{ fecha: hoy, numero: 'reuniones', valor: 5 }] })).error).toMatch(/corregir/);
    expect((await mcp(e, 'cerebro_add_numbers', { rows: [{ fecha: hoy, numero: 'reuniones', valor: 5 }], fix: true })).error).toBeNull();
    const vacio = await pedir(e, '/api/v1/cerebro/numeros', { method: 'POST', body: { filas: [{ fecha: hoy, numero: 'reuniones', valor: '' }] } });
    expect(vacio.body.error).toMatch(/nunca en cero/);
  });

  it('el cuaderno no se reescribe y el juez lee los números que cuenta Minilytics', async () => {
    const e = await setup();
    // Visitas de 90 días: 1 persona diaria, 2 el primer día. El primer día con datos abre la serie; hoy no cuenta.
    for (let i = 90; i >= 1; i--) {
      const ts = Date.now() - i * DIA;
      await e.DB.prepare(
        "INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, pageviews, goals, source, channel, country, device) VALUES ('s1', ?, ?, ?, ?, 2, 0, 'Google', 'Organic', 'MX', 'Mobile')",
      ).bind(`v${i}`, `p${i}`, ts, ts).run();
      if (i === 90) {
        await e.DB.prepare("INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, pageviews, goals, source, channel) VALUES ('s1', 'x', 'otro', ?, ?, 2, 0, 'Direct', 'Direct')").bind(ts, ts).run();
      }
      if (i % 10 === 0) {
        await e.DB.prepare("INSERT INTO events (site_id, session_id, visitor_id, ts, type, name, path) VALUES ('s1', ?, ?, ?, 'goal', 'click_diagnostico', '/')").bind(`v${i}`, `p${i}`, ts).run();
      }
    }
    const p = { que: 'Regalo con correo', numero: 'visitantes', espera: 'sube', dias: 14, fecha: diaAtras(20) };
    const uno = await mcp(e, 'cerebro_log_test', p);
    expect(uno).toMatchObject({ error: null, data: { id: '1' } });
    const otra = await pedir(e, '/api/v1/cerebro/pruebas', { method: 'POST', body: { ...p, id: '1' } });
    expect(otra.status).toBe(409);
    await mcp(e, 'cerebro_set_goal', { goals: [{ meta: 'Clics al diagnóstico', numero: 'meta:click_diagnostico', cuenta: 28, objetivo: 10, fecha: '2027-12-31' }], approved_by: 'Dueño' });
    const v = await mcp(e, 'cerebro_verdict');
    expect(v.data.pruebas[0]).toMatchObject({ id: '1', respuesta: 'SIN HISTORIA' }); // 90 días no alcanzan para 60 periodos de 14
    expect(v.data.metas[0]).toMatch(/Clics al diagnóstico\*\*: 2 en los 28 días al/);
    const r = await pedir(e, '/api/v1/cerebro');
    const vis = r.body.numeros.find((n: any) => n.numero === 'visitantes');
    expect(vis).toMatchObject({ desde: diaAtras(90), hasta: diaAtras(1), dias: 90 });
  });

  it('la página de la semana va con su lunes', async () => {
    const e = await setup();
    expect((await mcp(e, 'cerebro_save_week', { lunes: '2027-01-05', texto: 'Lo único de la semana: el regalo.' })).error).toMatch(/2027-01-04/);
    expect((await mcp(e, 'cerebro_save_week', { lunes: '2027-01-04', texto: 'Lo único de la semana: el regalo.' })).error).toBeNull();
    expect((await mcp(e, 'cerebro_week', { lunes: '2027-01-04' })).data.texto).toContain('regalo');
    expect(lunesDe('2027-01-10')).toBe('2027-01-04');
  });

  it('se exporta y se instala igual en otro sitio (el JSON del onboarding)', async () => {
    const e = await setup();
    await mcp(e, 'cerebro_set_goal', { goals: [{ meta: 'Reuniones', numero: 'reuniones', cuenta: 28, objetivo: 12, fecha: '2027-01-26' }], approved_by: 'Dueño' });
    await mcp(e, 'cerebro_log_test', { que: 'Regalo', numero: 'reuniones', espera: 'sube', dias: 28, fecha: '2026-12-29' });
    await mcp(e, 'cerebro_add_idea', { idea: 'Webinar mensual', trabajo: 'medio' });
    await mcp(e, 'cerebro_save_learned', { texto: '# Lo aprendido\n\n## Reglas de la casa\n' });
    await mcp(e, 'cerebro_add_numbers', { rows: [{ fecha: '2026-12-20', numero: 'reuniones', valor: 1 }] });
    const j = (await mcp(e, 'cerebro_export')).data;
    expect(j).toMatchObject({ cerebro: 1, sitio: 'uno.mx' });
    const inst = await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', key: 'ml_dos', body: j });
    expect(inst.body).toMatchObject({ ok: true, metas: 1, pruebas: 1, ideas: 1, numeros: 1 });
    const j2 = (await mcp(e, 'cerebro_export', {}, 'ml_dos')).data;
    for (const k of ['metas', 'pruebas', 'ideas', 'aprendido', 'numeros']) expect(j2[k]).toEqual(j[k]);
    // Volver a instalar lo mismo no duplica nada (la copia diaria desde gnb-meta).
    await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', key: 'ml_dos', body: j });
    expect((await pedir(e, '/api/v1/cerebro', { key: 'ml_dos' })).body.cuantas).toEqual({ pruebas: 1, ideas: 1, semanas: 0 });
    const malo = await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', key: 'ml_dos', body: { ...j, metas: [{ meta: 'x', numero: 'y', objetivo: 1, fecha: '2027-01-01' }] } });
    expect(malo.status).toBe(400); // meta sin quién la aprobó: no se instala nada
  });

  it('el día del alta se puede instalar el cerebro del onboarding', async () => {
    const e = await setup();
    const login = await app.fetch(
      new Request('https://a.example/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.1.1.1' }, body: '{"password":"pw"}' }),
      e,
      ctx,
    );
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const cerebro = { cerebro: 1, aprobada_por: 'Cliente', metas: [{ meta: 'Cotizaciones', numero: 'cotizaciones', cuenta: 28, objetivo: 20, fecha: '2027-03-31' }] };
    const r = await app.fetch(
      new Request('https://a.example/api/sites', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ domain: 'tres.mx', cerebro }) }),
      e,
      ctx,
    );
    const site = (await r.json()) as any;
    expect(site.cerebro_error).toBeUndefined();
    const m = await e.DB.prepare('SELECT meta, quien FROM cerebro_metas WHERE site_id = ?').bind(site.id).all();
    expect(m.results).toEqual([{ meta: 'Cotizaciones', quien: 'Cliente' }]);
  });

  it('una importación mala no deja nada a medias, y la historia larga sí entra', async () => {
    const e = await setup();
    const meta = { meta: 'Reuniones', numero: 'reuniones', cuenta: 28, objetivo: 12, fecha: '2027-01-26' };
    await mcp(e, 'cerebro_set_goal', { goals: [meta], approved_by: 'Dueño' });
    const dup = { cerebro: 1, aprobada_por: 'X', metas: [{ ...meta, objetivo: 99 }], numeros: [{ fecha: '2026-01-01', numero: 'r', valor: 1 }, { fecha: '2026-01-01', numero: 'r', valor: 2 }] };
    expect((await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', body: dup })).status).toBe(400);
    expect((await pedir(e, '/api/v1/cerebro')).body.metas[0].objetivo).toBe(12);
    const sinQuien = { cerebro: 1, aprobada_por: 'Ana', metas: [meta, { ...meta, quien: '' }, { ...meta, objetivo: 5, quien: '' }] };
    expect((await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', body: { ...sinQuien, aprobada_por: '' } })).status).toBe(400);
    expect((await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', body: { cerebro: 1, semanas: [{ fecha: '2027-01-05', texto: 'martes no' }] } })).status).toBe(400);
    expect((await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', body: { cerebro: 1, metas: [] } })).status).toBe(200);
    expect((await pedir(e, '/api/v1/cerebro')).body.metas).toHaveLength(1); // lista vacía = no trae metas
    expect((await pedir(e, '/api/v1/cerebro/metas', { method: 'PUT', body: { metas: [], aprobada_por: 'x' } })).status).toBe(400);
    const largo = Array.from({ length: 2500 }, (_, i) => ({ fecha: new Date(Date.UTC(2020, 0, 1) + i * DIA).toISOString().slice(0, 10), numero: 'contactos', valor: i % 3 }));
    expect((await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', body: { cerebro: 1, numeros: largo } })).body.numeros).toBe(2500);
  });

  it('cambiar una idea cambia solo lo que se manda', async () => {
    const e = await setup();
    await mcp(e, 'cerebro_add_idea', { idea: 'Webinar' });
    await mcp(e, 'cerebro_add_idea', { id: '1', estado: 'aprobada' });
    await mcp(e, 'cerebro_add_idea', { id: '1', idea: 'Webinar mensual' });
    const r = await pedir(e, '/api/v1/cerebro');
    expect(r.body.ideas_abiertas).toEqual([expect.objectContaining({ id: '1', idea: 'Webinar mensual', estado: 'aprobada' })]);
    expect((await mcp(e, 'cerebro_add_idea', { id: '9', estado: 'probada' })).error).toMatch(/No hay idea 9/);
  });

  it('la plantilla del onboarding se instala tal cual', async () => {
    const e = await setup();
    const plantilla = JSON.parse(readFileSync(join(__dirname, '..', 'docs', 'cerebro', 'plantilla.json'), 'utf8'));
    const r = await pedir(e, '/api/v1/cerebro/importar', { method: 'PUT', body: plantilla });
    expect(r.body).toMatchObject({ ok: true, metas: 1, verdad: true });
    expect((await pedir(e, '/api/v1/cerebro')).body.siguiente.paso).toBe('numeros');
  });

  it('el orden de los pasos', () => {
    const base = { contexto: true, metas: [] as any[], numeros: new Map(), pruebas: [] as any[], ideas: [], semanas: [] as any[], hoy: '2027-01-06' };
    const meta = { meta: 'M', numero: 'n', objetivo: 1, fecha: '2027-02-01' } as any;
    expect(siguientePaso({ ...base, contexto: false }).paso).toBe('verdad');
    expect(siguientePaso(base).paso).toBe('meta');
    expect(siguientePaso({ ...base, metas: [meta] }).paso).toBe('numeros');
    const nums = new Map([['n', new Map([['2027-01-01', 1]])]]);
    expect(siguientePaso({ ...base, metas: [meta], numeros: nums }).paso).toBe('prueba');
    const prueba = { fecha: '2027-01-01', dias: 14, que: 'X' } as any;
    expect(siguientePaso({ ...base, metas: [meta], numeros: nums, pruebas: [prueba] }).paso).toBe('semana');
    expect(siguientePaso({ ...base, metas: [meta], numeros: nums, pruebas: [prueba], semanas: [{ fecha: '2027-01-04' }] }).paso).toBe('trabajar');
  });
});
