import { describe, expect, it } from 'vitest';
import { MERCADO_MX, mercadoDe, recoger, serp, volumen, type Serp } from '../src/worker/lib/dataforseo';
import { normalizar } from '../src/worker/lib/investigar';
import { busquedasFijas } from '../src/worker/rankings';
import { d1 } from './d1';

const env = () => ({ DB: d1(), SESSION_SECRET: 'secreto-de-prueba', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' }) as any;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const creada = (id: string, cost = 0.0006) => json({ status_code: 20000, cost, tasks: [{ id, status_code: 20100, cost, result: null }] });
const lista = (result: any[]) => json({ status_code: 20000, tasks: [{ status_code: 20000, result }] });
const EEUU = { ubicacion: 2840, idioma: 'en' };

describe('Mercado de SEO por sitio', () => {
  it('un sitio sin mercado sigue en Google México en español', () => {
    expect(mercadoDe(null)).toEqual(MERCADO_MX);
    expect(mercadoDe({ seo_ubicacion: null, seo_idioma: null })).toEqual(MERCADO_MX);
    expect(mercadoDe({ seo_ubicacion: 2840, seo_idioma: 'en' })).toEqual(EEUU);
  });

  it('la búsqueda va a la ubicación e idioma del sitio y no comparte caché con México', async () => {
    const e = env();
    const cuerpos: any[] = [];
    const fetcher = (async (u: string, init?: RequestInit) => {
      if (u.includes('task_post')) {
        cuerpos.push(JSON.parse(String(init!.body))[0]);
        return creada(`t-${cuerpos.length}`);
      }
      return lista([{ items: [{ type: 'organic', rank_group: 1, domain: 'uno.com', url: 'https://uno.com', title: 'Uno' }] }]);
    }) as any;

    await serp(e, 'designer storage bozeman', { fetcher, mercado: EEUU });
    expect(cuerpos[0]).toMatchObject({ location_code: 2840, language_code: 'en' });
    await recoger(e, { fetcher });
    const us = (await serp(e, 'designer storage bozeman', { fetcher, mercado: EEUU })) as Serp;
    expect(us.deCache).toBe(true);

    // La misma búsqueda en México es otra respuesta: se pide aparte.
    const mx = await serp(e, 'designer storage bozeman', { fetcher });
    expect('pendiente' in mx).toBe(true);
    expect(cuerpos[1]).toMatchObject({ location_code: 2484, language_code: 'es' });
  });

  it('el volumen se recoge bajo la llave del mercado que lo pidió', async () => {
    const e = env();
    const pedidas: any[] = [];
    const fetcher = (async (u: string, init?: RequestInit) => {
      if (u.includes('task_post')) {
        pedidas.push(JSON.parse(String(init!.body))[0]);
        return creada(`v-${pedidas.length}`, 0.05);
      }
      return lista([{ keyword: 'white glove installation', search_volume: 90, cpc: 4, competition: 'LOW' }]);
    }) as any;
    await volumen(e, ['white glove installation'], { fetcher, mercado: EEUU });
    expect(pedidas[0]).toMatchObject({ location_code: 2840, language_code: 'en' });
    await recoger(e, { fetcher });
    const r = await volumen(e, ['white glove installation'], { fetcher, mercado: EEUU });
    expect(r.palabras).toEqual([{ keyword: 'white glove installation', volumen: 90, cpc: 4, competencia: 'LOW' }]);
    expect((await volumen(e, ['white glove installation'], { fetcher })).pendientes).toEqual(['white glove installation']);
  });

  it('la investigación guarda el mercado solo cuando no es México (las de antes conservan su caché)', () => {
    expect(normalizar({ semillas: ['crm'] }, 'yo.com')).not.toHaveProperty('mercado');
    expect(normalizar({ semillas: ['crm'] }, 'yo.com', EEUU).mercado).toEqual(EEUU);
  });

  it('las búsquedas fijas se limpian, sin repetidas y hasta 50', () => {
    expect(busquedasFijas('  Designer Storage  Bozeman\n\ndesigner storage bozeman\r\nWhite glove Whitefish ')).toEqual([
      'designer storage bozeman',
      'white glove whitefish',
    ]);
    expect(busquedasFijas(Array.from({ length: 60 }, (_, i) => `k${i}`).join('\n'))).toHaveLength(50);
    expect(busquedasFijas(null)).toEqual([]);
  });
});
