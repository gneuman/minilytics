import { describe, expect, it } from 'vitest';
import { esBotProbable } from '../src/worker/lib/bots-probables';
import { breakdown, overview, type Ctx } from '../src/worker/stats';
import { d1 } from './d1';

const site = { id: 'sitio1', timezone: 'UTC', created_at: 0, currency: 'USD' } as unknown as Ctx['site'];

async function sembrar() {
  const db = d1();
  const t = Date.now() - 3_600_000;
  const filas: [string, string | null, string | null, number, number][] = [
    // id, país, dispositivo, páginas, metas
    ['bot1', 'SG', 'Desktop', 1, 0],
    ['bot2', 'SG', 'Desktop', 0, 0],
    ['sgcel', 'SG', 'Mobile', 1, 0], // celular de Singapur: cuenta
    ['sg2pag', 'SG', 'Desktop', 2, 0], // dos páginas: cuenta
    ['sgmeta', 'SG', 'Desktop', 1, 1], // con meta: cuenta
    ['mx', 'MX', 'Desktop', 1, 0],
    ['sinpais', null, null, 1, 0], // sin país ni dispositivo: cuenta (el NULL no la tira)
  ];
  for (const [id, country, device, pv, goals] of filas) {
    await db
      .prepare(
        `INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, pageviews, goals, source, channel, country, device)
         VALUES ('sitio1', ?, ?, ?, ?, ?, ?, 'Direct/None', 'Direct', ?, ?)`,
      )
      .bind(id, 'v-' + id, t, t, pv, goals, country, device)
      .run();
  }
  const ctx: Ctx = { db, site, range: { from: t - 1000, to: Date.now(), granularity: 'day' } as Ctx['range'], filters: {}, offset: 0 };
  return ctx;
}

describe('bots probables (Singapur, 2026-12-26)', () => {
  it('la regla pura: escritorio + SG + 1 página + 0 metas', () => {
    expect(esBotProbable({ country: 'SG', device: 'Desktop', pageviews: 1, goals: 0 })).toBe(true);
    expect(esBotProbable({ country: 'SG', device: 'Mobile', pageviews: 1, goals: 0 })).toBe(false);
    expect(esBotProbable({ country: 'SG', device: 'Desktop', pageviews: 2, goals: 0 })).toBe(false);
    expect(esBotProbable({ country: 'SG', device: 'Desktop', pageviews: 1, goals: 1 })).toBe(false);
    expect(esBotProbable({ country: 'MX', device: 'Desktop', pageviews: 1, goals: 0 })).toBe(false);
    expect(esBotProbable({ country: null, device: null, pageviews: 1, goals: 0 })).toBe(false);
  });

  it('overview no cuenta las visitas de bot y sí las demás', async () => {
    const ctx = await sembrar();
    const o = await overview(ctx);
    expect(o.current.visitors).toBe(5);
  });

  it('el desglose por país solo deja las de Singapur que cuentan', async () => {
    const ctx = await sembrar();
    const rows = await breakdown(ctx, 'country');
    expect(rows.find((r) => r.label === 'SG')?.visitors).toBe(3);
    expect(rows.find((r) => r.label === 'MX')?.visitors).toBe(1);
  });

  it('no borra nada: las filas siguen en la tabla', async () => {
    const ctx = await sembrar();
    const n = await ctx.db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    expect(n?.n).toBe(7);
  });
});

describe('posibles_bots=1 y dim=red (2027-01-02)', () => {
  it('con conBots vuelven a contar las visitas de bot', async () => {
    const ctx = await sembrar();
    const o = await overview({ ...ctx, conBots: true });
    expect(o.current.visitors).toBe(7);
  });
  it('el desglose por red agrupa por sessions.red', async () => {
    const ctx = await sembrar();
    await ctx.db.prepare(`UPDATE sessions SET red = 'Red X' WHERE id IN ('bot1', 'bot2')`).run();
    const rows = await breakdown({ ...ctx, conBots: true }, 'red');
    expect(rows.find((r) => r.label === 'Red X')?.visitors).toBe(2);
  });
});
