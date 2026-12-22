import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { limpiarComprador, nivelDe, porValor } from '../src/worker/lib/comprador';
import { analizar, type Fila } from '../src/worker/lib/oportunidades';
import { siguiente } from '../src/worker/lib/siguiente';
import { seoComprador, seoGuardarComprador } from '../src/worker/seo-control';
import { d1 } from './d1';

const f = (query: string, page: string, clicks: number, impressions: number, position: number): Fila => ({ query, page, clicks, impressions, position });
const c = limpiarComprador({ venta: ['https://acme.mx/Diagnostico/', '/precios/'], temas: ['automatiz*', 'cuánto cuesta', '*', 5], fuera: ['Airtable'] })!;

describe('comprador', () => {
  it('cleans the lists and is null when empty', () => {
    expect(c).toEqual({ venta: ['/Diagnostico', '/precios'], temas: ['automatiz*', 'cuanto cuesta'], fuera: ['airtable'] });
    expect(limpiarComprador({ venta: [], temas: ['*'] })).toBeNull();
    expect(limpiarComprador('x')).toBeNull();
  });

  it('gives each search its level', () => {
    const n = (busqueda: string | null, pagina: string | null) => nivelDe(c, { busqueda, pagina });
    expect(n('lo que sea', '/precios/')).toBe(3);
    expect(n('automatización de ventas', '/x/')).toBe(2);
    expect(n(null, '/cuanto-cuesta-un-crm/')).toBe(2);
    expect(n('cuanto cuesta airtable', '/x/')).toBe(0);
    expect(n('crm', '/x/')).toBe(1);
    expect(nivelDe(null, { busqueda: 'airtable', pagina: null })).toBe(1);
  });

  it('matches whole words only', () => {
    const p = limpiarComprador({ temas: ['precio'] });
    expect(nivelDe(p, { busqueda: 'precioso', pagina: null })).toBe(1);
    expect(nivelDe(p, { busqueda: 'precio crm', pagina: null })).toBe(2);
  });

  const filas = [f('airtable gratis', '/airtable/', 0, 5000, 8), f('crm', '/crm/', 0, 900, 8), f('automatizar cobranza', '/cobranza/', 0, 12, 9)];
  it('orders by buyer, then clicks, and shows buyer searches with few impressions', () => {
    expect(analizar(filas, []).casiPrimera.map((a) => a.clave)).toEqual(['airtable gratis', 'crm']);
    const r = analizar(filas, [], { comprador: c });
    expect(r.casiPrimera.map((a) => [a.clave, a.nivel])).toEqual([['automatizar cobranza', 2], ['crm', 1], ['airtable gratis', 0]]);
    expect(r.acciones[0].clave).toBe('automatizar cobranza');
  });

  it('breaks ties between buyers by who is seen more', () => {
    const x = (nivel: 1 | 2, impresiones: number) => ({ nivel, clicsExtra: 0, datos: { impresiones } });
    expect([x(2, 10), x(1, 99), x(2, 20)].sort(porValor).map((y) => y.datos.impresiones)).toEqual([20, 10, 99]);
  });

  it('the next step never sends anyone to work on what does not buy', () => {
    const base = { hoy: Date.parse('2026-12-22'), contexto: { texto: 'x'.repeat(50), actualizado: Date.parse('2026-12-20') }, indexacion: [], cambios: [], articulos: [], hayPlan: true };
    const op = (clave: string, nivel: 0 | 1 | 2, clicsExtra: number) => ({ tipo: 'casi_primera', clave, pagina: `/${clave}/`, busqueda: clave, que: clave, clicsExtra, nivel });
    expect(siguiente({ ...base, oportunidades: [op('airtable', 0, 90), op('crm', 1, 50), op('cobranza', 2, 1)] }).trabajos.map((t) => t.que)).toEqual(['cobranza', 'crm']);
    expect(siguiente({ ...base, oportunidades: [op('airtable', 0, 90)] }).paso).toBe('crear');
  });

  it('saves, reads and clears it per site', async () => {
    const app = new Hono<any>();
    app.use('*', async (x, next) => (x.set('site', { id: 's1', domain: 'acme.mx' }), next()));
    app.get('/', seoComprador as any);
    app.put('/', seoGuardarComprador as any);
    const env = { DB: d1() };
    const put = (b: unknown) => app.request('/', { method: 'PUT', body: JSON.stringify(b) }, env);
    const get = async () => ((await (await app.request('/', {}, env)).json()) as any).comprador;
    expect(await get()).toBeNull();
    expect((await put({})).status).toBe(400);
    expect((await put({ venta: ['/precios/'], temas: ['CRM'] })).status).toBe(200);
    expect(await get()).toEqual({ venta: ['/precios'], temas: ['crm'], fuera: [] });
    await put({ venta: [] });
    expect(await get()).toBeNull();
  });
});
