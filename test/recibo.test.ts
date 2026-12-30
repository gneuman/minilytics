import { describe, expect, it } from 'vitest';
import { gastoDelMes } from '../src/worker/lib/dataforseo';
import { armarRecibo, diaValido, LARGO, recibo } from '../src/worker/recibo';
import { seoRecibo } from '../src/worker/seo-api';
import { d1 } from './d1';

const env = () => ({ DB: d1(), SESSION_SECRET: 's', DATAFORSEO_MONTHLY_BUDGET: '5' }) as any;
const anotar = (e: any, cuando: string, quien: string | null, cost: number, cached = 0, owner: string | null = 'admin') =>
  e.DB.prepare('INSERT INTO dataforseo_log (ts, endpoint, cost, cached, quien, owner) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(Date.parse(cuando), 'serp', cost, cached, quien, owner).run();
const fila = (quien: string, gasto: number, llamadas = 1, deCache = 0) => ({ quien, gasto, llamadas, deCache });

describe('recibo diario de gasto (INT-2513)', () => {
  it('cuenta el día de Ciudad de México por agente y deja fuera la llave de un cliente', async () => {
    const e = env();
    await anotar(e, '2026-12-29T05:59:59Z', 'simon', 1); // todavía es 28 en CDMX
    await anotar(e, '2026-12-29T06:00:00Z', 'simon', 0.2);
    await anotar(e, '2026-12-30T05:59:59Z', 'simon', 0, 1);
    await anotar(e, '2026-12-29T20:00:00Z', null, 0.1);
    await anotar(e, '2026-12-29T20:00:00Z', 'ajeno', 3, 0, 'client:c1');
    await anotar(e, '2026-12-30T06:00:00Z', 'simon', 0.5); // ya es 30
    const r = await recibo(e, undefined, Date.parse('2026-12-30T14:40:00Z'));
    expect(r.dia).toBe('2026-12-29');
    expect(r.ayer).toMatchObject({ gasto: 0.3, llamadas: 3, deCache: 1 });
    expect(r.ayer.porQuien).toEqual([fila('simon', 0.2, 2, 1), fila('sin nombre', 0.1)]);
    expect(r.mes).toMatchObject({ mes: '2026-12', gasto: 1.8 });
    expect(r.alertas).toEqual([]);
    expect(r.texto).toBe('🧾 Datos de SEO. Dic: 1.80 de 5.00 USD (36 %). 29-dic: 0.30 USD · simon 0.20 (2 llamadas, 1 de caché) · sin nombre 0.10 (1 llamada, 0 de caché)');
  });

  it('el día 1 ya cuenta el mes nuevo (UTC, como el tope) y avisa', async () => {
    const e = env();
    await anotar(e, '2026-12-31T20:00:00Z', 'simon', 0.5);
    await anotar(e, '2027-01-01T02:00:00Z', 'simon', 4.5); // 31-dic a las 20:00 en CDMX, enero para el tope
    const r = await recibo(e, undefined, Date.parse('2027-01-01T14:40:00Z'));
    expect([r.dia, r.ayer.gasto, r.mes.mes, r.mes.gasto]).toEqual(['2026-12-31', 5, '2027-01', 4.5]);
    expect(r.texto).toMatch(/^⚠️ Datos de SEO: simon lleva 90 % del tope\. Ene: 4\.50 de 5\.00 USD \(90 %\)\. 31-dic: 5\.00 USD/);
  });

  it('el mes cuadra con /seo/gasto', async () => {
    const e = env();
    const hoy = new Date().toISOString().slice(0, 10);
    await anotar(e, `${hoy}T00:00:00Z`, 'simon', 0.4);
    await anotar(e, `${hoy}T00:00:00Z`, 'grok', 0, 1);
    const g = await gastoDelMes(e);
    const r = await recibo(e, hoy);
    expect([r.mes.gasto, r.mes.llamadas, r.mes.deCache, r.tope]).toEqual([g.gasto, g.llamadas, g.deCache, g.presupuesto]);
    expect(r.mes.porQuien).toEqual(g.porQuien);
  });

  it('avisa arriba cuando un agente llega al 80 % del tope, y no antes', () => {
    const con = armarRecibo('2026-12-29', 5, [], [fila('visibilidad-ia', 4), fila('simon', 0.2)]);
    expect(con.alertas).toEqual(['visibilidad-ia lleva 80 % del tope']);
    expect(con.texto.startsWith('⚠️ Datos de SEO: visibilidad-ia lleva 80 % del tope. ')).toBe(true);
    expect(con.texto.endsWith('29-dic: sin llamadas.')).toBe(true);
    expect(armarRecibo('2026-12-29', 5, [], [fila('visibilidad-ia', 3.99)]).texto).toMatch(/^🧾/);
  });

  it('avisa también cuando la suma pasa del 80 % aunque nadie solo llegue', () => {
    const r = armarRecibo('2026-12-29', 5, [], [fila('visibilidad-ia', 3.29), fila('api', 1.03), fila('simon', 0.52)]);
    expect(r.alertas).toEqual(['entre todos van en 96 % del tope (visibilidad-ia, 65 %)']);
  });

  it('cabe en el resumen, dice cuántos faltan y no deja pasar menciones', () => {
    const muchos = Array.from({ length: 12 }, (_, i) => fila(`agente-con-nombre-largo-${i}`, 0.3, 4));
    const r = armarRecibo('2026-12-29', 5, muchos, muchos);
    expect(r.texto.length).toBeLessThanOrEqual(LARGO);
    expect(r.texto).toMatch(/ · y \d+ más$/);
    expect(armarRecibo('2026-12-29', 5, [fila('<!channel>', 0.001)], []).texto).toMatch(/!channel menos de 0\.01 \(/);
    expect(armarRecibo('2026-12-29', 5, [fila('<!channel>', 0.001)], []).texto).not.toContain('<!');
  });

  it('con muchas alertas conserva el total y el día; los nombres no hacen ligas', () => {
    const muchos = Array.from({ length: 5 }, (_, i) => fila(`${'x'.repeat(39)}${i}`, 4.2));
    const t = armarRecibo('2026-12-29', 5, muchos, muchos).texto;
    expect(t).toContain('y 3 más. Dic: 21.00 de 5.00 USD (420 %). 29-dic: 21.00 USD');
    expect(t.length).toBeLessThanOrEqual(LARGO);
    expect(armarRecibo('2026-12-29', 5, [fila('@channel https://x.com', 1)], []).texto).not.toMatch(/@|:\/\//);
  });

  it('403 con la llave de un cliente y 400 con un día que no existe', async () => {
    const ctx = (site: any, dia?: string) => ({ env: env(), get: () => site, req: { query: () => dia }, json: (body: any, status = 200) => ({ status, body }) }) as any;
    expect((await seoRecibo(ctx({ client_id: 'c1' })) as any).status).toBe(403);
    expect((await seoRecibo(ctx({ client_id: null }, '2026-02-30')) as any).status).toBe(400);
    expect((await seoRecibo(ctx({ client_id: null })) as any).status).toBe(200);
    expect([diaValido('2026-12-29'), diaValido('29-12-2026'), diaValido('2026-13-01')]).toEqual([true, false, false]);
  });
});
