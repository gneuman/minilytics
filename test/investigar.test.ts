import { describe, expect, it } from 'vitest';
import { gastoDelMes, guardarAjuste, leerSerp } from '../src/worker/lib/dataforseo';
import { estimar, investigacionGuardada, investigar, normalizar } from '../src/worker/lib/investigar';
import { d1 } from './d1';

const env = () => ({ DB: d1(), SESSION_SECRET: 's', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' }) as any;
const json = (body: unknown) => new Response(JSON.stringify(body));
const ok = (cost: number, result: any) => json({ status_code: 20000, tasks: [{ status_code: 20000, cost, result: [result] }] });
const kw = (keyword: string, volumen: number, dif = 20) => ({
  keyword,
  keyword_info: { search_volume: volumen, cpc: 1.2 },
  keyword_properties: { keyword_difficulty: dif },
  search_intent_info: { main_intent: 'commercial' },
});
const rank = (keyword: string, volumen: number, pos: number) => ({ keyword_data: kw(keyword, volumen), ranked_serp_element: { serp_item: { rank_group: pos } } });

describe('investigación de palabras', () => {
  it('valida y ordena la petición, y quita el propio de los competidores', () => {
    const p = normalizar({ semillas: [' Automatizar  Procesos', 'agentes ia'], competidores: ['https://www.otro.mx/blog', 'gabrielneuman.com'] }, 'gabrielneuman.com');
    expect(p).toEqual({ semillas: ['agentes ia', 'automatizar procesos'], competidores: ['otro.mx'], propio: 'gabrielneuman.com', limiteIdeas: 500, limiteDominio: 300 });
    expect(() => normalizar({ semillas: [] }, null)).toThrow(/semillas/);
    expect(() => normalizar({ semillas: ['x'], competidores: ['a.com', 'b.com', 'c.com', 'd.com'] }, null)).toThrow(/3 competidores/);
  });

  it('el estimado es el máximo: una tarea de ideas y una por dominio', () => {
    const e = estimar(normalizar({ semillas: ['crm'], competidores: ['a.com'], limiteIdeas: 1000, limiteDominio: 300 }, 'yo.com'));
    // ideas 0.012 + 1000 × 0.00012 = 0.132; cada dominio 0.012 + 300 × 0.00012 = 0.048
    expect(e.partes.map((x) => x.maximoUsd)).toEqual([0.132, 0.048, 0.048]);
    expect(e.maximoUsd).toBe(0.228);
  });

  it('junta ideas y posiciones, cuenta el hueco, anota el costo real y no paga dos veces', async () => {
    const e = env();
    const urls: string[] = [];
    const fetcher = (async (u: string, init?: RequestInit) => {
      urls.push(u);
      const t = JSON.parse(String(init!.body))[0];
      if (u.includes('keyword_ideas')) return ok(0.05, { items: [kw('automatizar procesos', 900), kw('crm para pymes', 300)] });
      if (t.target === 'otro.mx') return ok(0.02, { items: [rank('crm para pymes', 300, 3), rank('agente de ventas', 200, 8)] });
      return ok(0.01, { items: [rank('crm para pymes', 300, 35)] });
    }) as any;
    const p = normalizar({ semillas: ['automatizar'], competidores: ['otro.mx'] }, 'yo.com');
    const r = await investigar(e, p, { owner: 'admin', quien: 'prueba', fetcher });
    expect(urls.every((u) => u.includes('dataforseo_labs/google/'))).toBe(true);
    expect(r.costoUsd).toBe(0.08);
    expect(r.palabras.map((w) => w.keyword)).toEqual(['automatizar procesos', 'crm para pymes', 'agente de ventas']);
    expect(r.palabras[1].posiciones).toEqual({ 'otro.mx': 3, 'yo.com': 35 });
    expect(r.palabras[1].fuentes).toEqual(['ideas', 'otro.mx', 'yo.com']);
    expect(r.hueco).toBe(2);
    expect((await gastoDelMes(e)).gasto).toBe(0.08);
    expect((await investigacionGuardada(e, p))?.deCache).toBe(true);
  });

  it('no corre si el máximo se pasaría del tope del mes', async () => {
    const e = env();
    await guardarAjuste(e, 'dfs_tope', '0.1');
    let llamo = false;
    const fetcher = (async () => {
      llamo = true;
      return ok(0, { items: [] });
    }) as any;
    await expect(investigar(e, normalizar({ semillas: ['x'], limiteIdeas: 1000 }, 'yo.com'), { owner: 'admin', quien: null, fetcher })).rejects.toThrow(/tope/);
    expect(llamo).toBe(false);
  });
});

describe('respuesta de IA arriba en Google', () => {
  it('marca la búsqueda y los dominios que cita', () => {
    const s = leerSerp(
      { items: [{ type: 'ai_overview', references: [{ domain: 'www.uno.mx' }], items: [{ references: [{ domain: 'dos.com' }] }] }, { type: 'organic', rank_group: 1, domain: 'tres.com' }] },
      'que es un agente de ia',
      10,
    );
    expect(s.iaArriba).toBe(true);
    expect(s.iaFuentes).toEqual(['uno.mx', 'dos.com']);
    expect(s.hayVideos).toBe(false);
  });

  it('marca cuando Google muestra videos de YouTube', () => {
    const s = leerSerp(
      {
        items: [
          { type: 'video', items: [{ title: 'Cómo automatizar', url: 'https://www.youtube.com/watch?v=a' }] },
          { type: 'organic', rank_group: 1, domain: 'www.youtube.com', url: 'https://www.youtube.com/watch?v=b', title: 'Otro' },
          { type: 'organic', rank_group: 2, domain: 'tres.com', url: 'https://tres.com' },
        ],
      },
      'como automatizar procesos',
      10,
    );
    expect(s.hayVideos).toBe(true);
    expect(s.videos.map((v) => v.url)).toEqual(['https://www.youtube.com/watch?v=a', 'https://www.youtube.com/watch?v=b']);
  });
});
