import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Site } from '../src/worker/env';
import { breakdown, parseFilters, realtime, visitorProfile, visitors, type Ctx } from '../src/worker/stats';

/**
 * Regresión de la caída por el límite gratis de D1 (upstream, 2026-11-24): las consultas que unen pagos por visitante
 * recorrían la tabla de pagos por cada visitante. Toda búsqueda de pagos por visitante debe ser una búsqueda por
 * índice en (site_id, visitor_id). Portado de surendrapandar/minilytics (MIT), commit 47de5fb.
 */

type Plan = { sql: string; plan: string[] };

function schemaDb() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}

/** D1 mínimo sobre node:sqlite que guarda el plan de cada consulta. */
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

/** Por cada consulta que busca pagos por visitante, los pasos del plan que leen pagos (con su alias). */
function paymentsLookups(plans: Plan[]) {
  return plans.flatMap(({ sql, plan }) => {
    const m = sql.match(/\b(?:FROM|JOIN)\s+payments(?:\s+(?!WHERE\b|ON\b)(\w+))?/i);
    if (!m) return [];
    const alias = m[1] ?? 'payments';
    const byVisitor = m[1] ? new RegExp(`\\b${alias}\\.visitor_id\\s*=`) : /\bvisitor_id\s*=\s*\?/;
    if (!byVisitor.test(sql)) return [];
    return plan.filter((d) => new RegExp(`^(SCAN|SEARCH) ${alias}\\b`).test(d)).map((step) => ({ alias, step }));
  });
}

const site = { id: 'site1', domain: 'example.com', timezone: 'UTC', currency: 'USD', created_at: 0 } as unknown as Site;
const ctx = (db: D1Database): Ctx => ({ db, site, range: { from: 0, to: Date.now(), granularity: 'day' } as Ctx['range'], filters: parseFilters(undefined), offset: 0 });

describe('los pagos se buscan por visitante con índice', () => {
  it.each([
    ['ingresos por página', (db: D1Database) => breakdown(ctx(db), 'page')],
    ['ingresos por meta', (db: D1Database) => breakdown(ctx(db), 'goal')],
    ['lista de visitantes con total gastado', (db: D1Database) => visitors(ctx(db))],
    ['visitantes en vivo con total gastado', (db: D1Database) => realtime(db, site)],
    ['perfil del visitante', (db: D1Database) => visitorProfile(db, site, 'visitor1')],
  ])('%s', async (_name, run) => {
    const plans: Plan[] = [];
    await run(d1(schemaDb(), plans));
    const steps = paymentsLookups(plans);
    expect(steps.length).toBeGreaterThan(0);
    for (const { alias, step } of steps) expect(step).toMatch(new RegExp(`^SEARCH ${alias} USING (COVERING )?INDEX \\w+ \\(site_id=\\? AND visitor_id=\\?`));
  });
});
