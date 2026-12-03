import { describe, expect, it } from 'vitest';
import {
  calcularPrecio,
  credenciales,
  gastoDelMes,
  guardarAjuste,
  guardarLlave,
  recoger,
  saldo,
  serp,
  volumen,
  type Serp,
  saldoVisible,
} from '../src/worker/lib/dataforseo';
import { cifrar, descifrar } from '../src/worker/lib/crypto';
import { d1 } from './d1';

const env = (extra: Record<string, string> = {}) => ({ DB: d1(), SESSION_SECRET: 'secreto-de-prueba', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p', ...extra }) as any;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const creada = (id: string, cost = 0.0006) => json({ status_code: 20000, cost, tasks: [{ id, status_code: 20100, cost, result: null }] });
const lista = (result: any[]) => json({ status_code: 20000, tasks: [{ status_code: 20000, result }] });
const enCola = () => json({ status_code: 20000, tasks: [{ status_code: 40602, status_message: 'Task In Queue.' }] });

const resultadoSerp = [
  {
    items: [
      { type: 'organic', rank_group: 1, domain: 'www.uno.mx', url: 'https://uno.mx/a', title: 'Uno' },
      { type: 'people_also_ask', items: [{ title: '¿Cuánto cuesta?' }] },
      { type: 'organic', rank_group: 2, domain: 'dos.com', url: 'https://dos.com', title: 'Dos' },
    ],
  },
];

describe('DataForSEO en cola estándar', () => {
  it('pide una vez, recoge después y luego sirve de caché', async () => {
    const e = env();
    const urls: string[] = [];
    let listo = false;
    const fetcher = (async (u: string) => {
      urls.push(u);
      if (u.includes('task_post')) return creada('t-1');
      return listo ? lista(resultadoSerp) : enCola();
    }) as any;

    const a = await serp(e, '  Automatizar  Procesos ', { fetcher, quien: 'simon' });
    expect('pendiente' in a).toBe(true);
    expect(urls[0]).toContain('serp/google/organic/task_post');
    // Pedida otra vez mientras sigue en cola: no se vuelve a pagar.
    const b = await serp(e, 'automatizar procesos', { fetcher, quien: 'grok' });
    expect('pendiente' in b && b.tarea).toBe('t-1');
    expect(urls.filter((u) => u.includes('task_post')).length).toBe(1);

    expect(await recoger(e, { fetcher })).toEqual({ listas: 0, siguen: 1 });
    listo = true;
    expect(await recoger(e, { fetcher })).toEqual({ listas: 1, siguen: 0 });

    const c = (await serp(e, 'automatizar procesos', { fetcher, quien: 'grok' })) as Serp;
    expect(c.deCache).toBe(true);
    expect(c.keyword).toBe('automatizar procesos');
    expect(c.organicos.map((o) => o.dominio)).toEqual(['uno.mx', 'dos.com']);
    expect(c.preguntas).toEqual(['¿Cuánto cuesta?']);
    expect((await gastoDelMes(e)).gasto).toBe(0.0006);
  });

  it('el volumen pide solo las palabras que faltan, en una tarea', async () => {
    const e = env();
    const pedidas: string[][] = [];
    const fetcher = (async (u: string, init?: RequestInit) => {
      if (u.includes('task_post')) {
        pedidas.push(JSON.parse(String(init!.body))[0].keywords);
        return creada(`v-${pedidas.length}`, 0.05);
      }
      const n = Number(u.split('v-')[1]);
      return lista(pedidas[n - 1].map((k) => ({ keyword: k, search_volume: k.length * 10, cpc: 1.5, competition: 'LOW' })));
    }) as any;
    const r1 = await volumen(e, ['crm', 'agente ia'], { fetcher });
    expect(r1.pendientes).toEqual(['crm', 'agente ia']);
    await recoger(e, { fetcher });
    const r2 = await volumen(e, ['CRM', 'n8n'], { fetcher });
    expect(pedidas).toEqual([['crm', 'agente ia'], ['n8n']]);
    expect(r2.palabras.map((p) => [p.keyword, p.volumen])).toEqual([['crm', 30]]);
    expect(r2.pendientes).toEqual(['n8n']);
  });

  it('no pide más cuando se llegó al tope del mes', async () => {
    const e = env({ DATAFORSEO_MONTHLY_BUDGET: '0.001' });
    const fetcher = (async () => creada(`t-${Math.random()}`, 0.002)) as any;
    await serp(e, 'uno', { fetcher });
    await expect(serp(e, 'dos', { fetcher })).rejects.toThrow(/tope/);
  });

  it('dice claro cuando no hay llave', async () => {
    const e = env({ DATAFORSEO_LOGIN: '' });
    await expect(serp(e, 'uno')).rejects.toThrow(/no está configurado/);
  });
});

describe('llaves', () => {
  it('cifra y descifra, y otro secreto no puede leerla', async () => {
    const c = await cifrar('s1', 'mi-password');
    expect(c).not.toContain('mi-password');
    expect(await descifrar('s1', c)).toBe('mi-password');
    expect(await descifrar('s2', c)).toBeNull();
  });

  it('usa Cloudflare primero, luego la de Ajustes, y la propia del cliente para el cliente', async () => {
    const e = env({ DATAFORSEO_LOGIN: '', DATAFORSEO_PASSWORD: '' });
    expect(await credenciales(e)).toBeNull();
    await guardarLlave(e, 'admin', 'yo@gnb.mx', 'abc123');
    expect(await credenciales(e)).toMatchObject({ login: 'yo@gnb.mx', origen: 'minilytics' });
    // Sin llave propia, el cliente usa la de Gabriel.
    expect(await credenciales(e, 'client:c1')).toMatchObject({ login: 'yo@gnb.mx', owner: 'admin' });
    await guardarLlave(e, 'client:c1', 'cliente@x.com', 'zzz');
    expect(await credenciales(e, 'client:c1')).toMatchObject({ login: 'cliente@x.com', origen: 'cliente', owner: 'client:c1' });
    const conCf = { ...e, DATAFORSEO_LOGIN: 'cf', DATAFORSEO_PASSWORD: 'cfp' };
    expect(await credenciales(conCf)).toMatchObject({ login: 'cf', origen: 'cloudflare' });
  });

  it('rechaza el texto en Base64 en lugar de la password', async () => {
    const e = env();
    await expect(guardarLlave(e, 'admin', 'yo@gnb.mx', btoa('yo@gnb.mx:una-password-larga-de-prueba'))).rejects.toThrow(/Base64/);
  });

  it('lo que se gasta con la llave del cliente no cuenta en el tope de Gabriel', async () => {
    const e = env();
    await guardarLlave(e, 'client:c1', 'cliente@x.com', 'zzz');
    const fetcher = (async () => creada(`t-${Math.random()}`, 0.5)) as any;
    await serp(e, 'del cliente', { fetcher, owner: 'client:c1' });
    expect((await gastoDelMes(e)).gasto).toBe(0);
    await serp(e, 'de gabriel', { fetcher });
    expect((await gastoDelMes(e)).gasto).toBe(0.5);
  });
});

describe('precio para el cliente', () => {
  it('×5 con la llave de Gabriel, ×4 con la suya, $0 si está incluido', () => {
    const m = { propio: 5, byokMult: 4 };
    expect(calcularPrecio(1.3, { ...m, incluido: false, byok: false }).precio).toBe(6.5);
    expect(calcularPrecio(1.3, { ...m, incluido: false, byok: true }).precio).toBe(5.2);
    expect(calcularPrecio(1.3, { ...m, incluido: true, byok: false }).precio).toBe(0);
  });

  it('el tope se puede poner desde Ajustes', async () => {
    const e = env();
    await guardarAjuste(e, 'dfs_tope', '7');
    expect((await gastoDelMes(e)).presupuesto).toBe(7);
  });
});

describe('saldo', () => {
  it('lee el saldo con el endpoint gratis y no anota gasto', async () => {
    const e = env();
    let url = '';
    const r = await saldo(e, (async (u: string) => {
      url = u;
      return json({ status_code: 20000, cost: 0, tasks: [{ status_code: 20000, result: [{ money: { balance: 49.5, total: 50 } }] }] });
    }) as any);
    expect(url).toContain('appendix/user_data');
    expect(r).toEqual({ saldo: 49.5, gastadoTotal: 50 });
    expect((await gastoDelMes(e)).llamadas).toBe(0);
  });
  it('si DataForSEO no responde, lo dice en vez de tronar', async () => {
    const e = env();
    const r = await saldo(e, (async () => {
      throw new Error('sin red');
    }) as any);
    expect(r).toEqual({ error: 'No se pudo conectar con DataForSEO: sin red' });
    await expect(
      serp(e, 'uno', {
        fetcher: (async () => {
          throw new Error('sin red');
        }) as any,
      }),
    ).rejects.toThrow(/No se pudo conectar/);
  });
  it('sin llaves no llama a DataForSEO', async () => {
    const e = env({ DATAFORSEO_LOGIN: '' });
    expect(
      await saldo(e, (() => {
        throw new Error('no debe llamar');
      }) as any),
    ).toBeNull();
  });
});

describe('saldoVisible', () => {
  it('shows the balance ÷ the multiplier, never the full credit', () => {
    expect(saldoVisible({ saldo: 123.47, gastadoTotal: 900 }, 5)).toEqual({ saldo: 24.69, dividido: 5 });
  });
  it('passes errors and null through', () => {
    expect(saldoVisible({ error: 'x' }, 5)).toEqual({ error: 'x' });
    expect(saldoVisible(null, 5)).toBeNull();
  });
});
