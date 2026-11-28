import { describe, expect, it } from 'vitest';
import { serp, volumen, gastoDelMes, saldo } from '../src/worker/lib/dataforseo';

/** Tiny in-memory stand-in for the D1 queries the DataForSEO door uses. */
function fakeEnv(extra: Record<string, string> = {}) {
  const cache = new Map<string, { value: string; fetched_at: number }>();
  const log: { ts: number; cost: number; cached: number; quien: string | null; endpoint: string }[] = [];
  const DB = {
    prepare(sql: string) {
      let args: any[] = [];
      const stmt = {
        bind(...a: any[]) {
          args = a;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM seo_cache')) return cache.get(args[0]) ?? null;
          if (sql.includes('SUM(cost)')) {
            const rows = log.filter((r) => r.ts >= args[0]);
            return { gasto: rows.reduce((s, r) => s + r.cost, 0), llamadas: rows.length, de_cache: rows.reduce((s, r) => s + r.cached, 0) };
          }
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO seo_cache')) cache.set(args[0], { value: args[1], fetched_at: args[2] });
          if (sql.startsWith('INSERT INTO dataforseo_log')) log.push({ ts: args[0], endpoint: args[1], cost: args[2], cached: args[3], quien: args[4] });
          return {};
        },
      };
      return stmt;
    },
  };
  return { env: { DB, DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p', ...extra } as any, log };
}

const ok = (result: any[], cost = 0.002) =>
  new Response(JSON.stringify({ status_code: 20000, cost, tasks: [{ status_code: 20000, result }] }), { status: 200 });

describe('DataForSEO door', () => {
  it('pays a SERP once, then serves it from cache', async () => {
    const { env, log } = fakeEnv();
    let calls = 0;
    const fetcher = (async () => {
      calls++;
      return ok([
        {
          items: [
            { type: 'organic', rank_group: 1, domain: 'www.uno.mx', url: 'https://uno.mx/a', title: 'Uno' },
            { type: 'people_also_ask', items: [{ title: '¿Cuánto cuesta?' }] },
            { type: 'organic', rank_group: 2, domain: 'dos.com', url: 'https://dos.com', title: 'Dos' },
          ],
        },
      ]);
    }) as typeof fetch;
    const a = await serp(env, '  Automatizar  Procesos ', { fetcher, quien: 'simon' });
    expect(a.keyword).toBe('automatizar procesos');
    expect(a.organicos.map((o) => o.dominio)).toEqual(['uno.mx', 'dos.com']);
    expect(a.preguntas).toEqual(['¿Cuánto cuesta?']);
    const b = await serp(env, 'automatizar procesos', { fetcher, quien: 'grok' });
    expect(b.deCache).toBe(true);
    expect(calls).toBe(1);
    const g = await gastoDelMes(env);
    expect(g.gasto).toBe(0.002);
    expect(log.map((l) => [l.quien, l.cached])).toEqual([
      ['simon', 0],
      ['grok', 1],
    ]);
  });

  it('asks only for the keywords not cached yet', async () => {
    const { env } = fakeEnv();
    const pedidas: string[][] = [];
    const fetcher = (async (_u: string, init: RequestInit) => {
      const kws = JSON.parse(String(init.body))[0].keywords as string[];
      pedidas.push(kws);
      return ok(kws.map((k) => ({ keyword: k, search_volume: k.length * 10, cpc: 1.5, competition: 'LOW' })), 0.05);
    }) as unknown as typeof fetch;
    await volumen(env, ['crm', 'agente ia'], { fetcher });
    const r = await volumen(env, ['CRM', 'n8n'], { fetcher });
    expect(pedidas).toEqual([['crm', 'agente ia'], ['n8n']]);
    expect(r.palabras.map((p) => [p.keyword, p.volumen])).toEqual([
      ['crm', 30],
      ['n8n', 30],
    ]);
    expect(r.pagadas).toBe(1);
  });

  it('refuses when the monthly budget is used up', async () => {
    const { env } = fakeEnv({ DATAFORSEO_MONTHLY_BUDGET: '0.001' });
    const fetcher = (async () => ok([{ items: [] }], 0.002)) as typeof fetch;
    await serp(env, 'uno', { fetcher });
    await expect(serp(env, 'dos', { fetcher })).rejects.toThrow(/tope/);
  });

  it('says clearly when it is not configured', async () => {
    const { env } = fakeEnv({ DATAFORSEO_LOGIN: '' });
    await expect(serp(env, 'uno')).rejects.toThrow(/no está configurado/);
  });
});

describe('saldo', () => {
  it('lee el saldo de la cuenta con el endpoint gratis y no anota gasto', async () => {
    const { env, log } = fakeEnv();
    let url = '';
    const r = await saldo(env, (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ status_code: 20000, cost: 0, tasks: [{ status_code: 20000, result: [{ money: { balance: 49.5, total: 50 } }] }] }), { status: 200 });
    }) as any);
    expect(url).toContain('appendix/user_data');
    expect(r).toEqual({ saldo: 49.5, gastadoTotal: 50 });
    expect(log.length).toBe(0);
  });
  it('sin llaves no llama a DataForSEO', async () => {
    const { env } = fakeEnv({ DATAFORSEO_LOGIN: '' });
    expect(await saldo(env, (() => { throw new Error('no debe llamar'); }) as any)).toBeNull();
  });
});
