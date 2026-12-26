import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { piezasAntes } from '../src/worker/atribucion';
import type { Site } from '../src/worker/env';
import { breakdown, cambios, overview, parseFilters, type Ctx } from '../src/worker/stats';

/**
 * Regresión del 2026-12-16: un script pidió metas y clics de salida por cada una de las ~3,300 páginas de entrada
 * (breakdown dim=goal|exit_link con filtro entry_page). Cada llamada recorría todos los eventos del periodo para
 * quedarse con los pocos de ese tipo: 20 millones de filas en 5 minutos y D1 bloqueado el resto del día.
 * Las consultas de eventos por tipo y las de «cambio» tienen que entrar por su índice, no por (site_id, ts).
 */

type Plan = { sql: string; plan: string[] };

function schemaDb() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}

function d1(db: DatabaseSync, plans: Plan[]): D1Database {
  const stmt = (sql: string, params: any[] = []) => {
    const exec = () => {
      plans.push({ sql, plan: db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map((r) => String(r.detail)) });
      return db.prepare(sql).all(...params);
    };
    return {
      bind: (...p: any[]) => stmt(sql, p.map((v) => (v === undefined ? null : v))),
      all: async () => ({ results: exec() }),
      first: async () => exec()[0] ?? null,
      run: async () => ({ results: exec() }),
      _all: () => ({ results: exec() }),
    };
  };
  return { prepare: (sql: string) => stmt(sql), batch: async (list: any[]) => list.map((s) => s._all()) } as unknown as D1Database;
}

/** Los pasos del plan que leen la tabla de eventos en las consultas que cumplen `match`. */
function eventSteps(plans: Plan[], match: RegExp) {
  return plans
    .filter(({ sql }) => /\bFROM events\b/i.test(sql) && match.test(sql))
    .flatMap(({ plan }) => plan.filter((d) => /^(SCAN|SEARCH) (e|events)\b/.test(d)));
}

const site = { id: 'site1', domain: 'example.com', timezone: 'UTC', currency: 'USD', created_at: 0 } as unknown as Site;
const ctx = (db: D1Database, filters?: string): Ctx => ({
  db,
  site,
  range: { from: 0, to: Date.now(), granularity: 'day' } as Ctx['range'],
  filters: parseFilters(filters),
  offset: 0,
});
const porEntrada = JSON.stringify({ entry_page: '/radiografias/x' });

describe('los eventos por tipo entran por (site_id, type, ts)', () => {
  it.each([
    ['metas por página de entrada', (db: D1Database) => breakdown(ctx(db, porEntrada), 'goal')],
    ['clics de salida por página de entrada', (db: D1Database) => breakdown(ctx(db, porEntrada), 'exit_link')],
    ['metas sin filtro', (db: D1Database) => breakdown(ctx(db), 'goal')],
  ])('%s', async (_name, run) => {
    const plans: Plan[] = [];
    await run(d1(schemaDb(), plans));
    const steps = eventSteps(plans, /e\.type = \?/);
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(step).toMatch(/^SEARCH e USING INDEX events_site_type_time \(site_id=\? AND type=\? AND ts>\? AND ts<\?\)/);
  });
});

describe('los cambios entran por su índice parcial', () => {
  it.each([
    ['tabla Cambios', (db: D1Database) => cambios(ctx(db))],
    ['marcas en la gráfica', (db: D1Database) => overview(ctx(db))],
    ['piezas antes de una venta', (db: D1Database) => piezasAntes(db, site, Date.now())],
  ])('%s', async (_name, run) => {
    const plans: Plan[] = [];
    await run(d1(schemaDb(), plans));
    const steps = eventSteps(plans, /name = 'cambio'/);
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(step).toMatch(/^SEARCH (e|events) USING INDEX events_cambio_time \(site_id=\? AND ts>\? AND ts<\?\)/);
  });
});

/**
 * Regresión del 2026-12-25: el flujo de agentes de producto pidió visitas por página de entrada filtradas por página
 * (breakdown dim=entry_page con filtro page) para 6 productos. El EXISTS sobre eventos entraba por
 * events_site_type_time (site_id, type) y recorría todos los pageviews del sitio por cada sesión: ~23 M filas por
 * llamada, 6 llamadas y D1 bloqueado el resto del día. El filtro tiene que entrar por la sesión.
 */
describe('el filtro por página o meta entra por la sesión', () => {
  it.each([
    ['visitas por página de entrada filtradas por página', JSON.stringify({ page: '/productos/x' }), 'entry_page'],
    ['fuentes filtradas por meta', JSON.stringify({ goal: 'compra' }), 'source'],
  ])('%s', async (_name, filters, dim) => {
    const plans: Plan[] = [];
    await breakdown(ctx(d1(schemaDb(), plans), filters), dim as Parameters<typeof breakdown>[1]);
    const steps = plans.filter(({ sql }) => /EXISTS \(SELECT 1 FROM events fe/.test(sql)).flatMap(({ plan }) => plan.filter((d) => /\bfe\b/.test(d)));
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(step).toMatch(/USING (COVERING )?INDEX events_session\b/);
  });
});
