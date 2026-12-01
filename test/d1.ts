/**
 * A real SQLite (node:sqlite) behind the small part of the D1 API the Worker uses, with every
 * migration applied. Tests run against the same schema as production.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function d1(): D1Database {
  const db = new DatabaseSync(':memory:');
  const dir = join(__dirname, '..', 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(join(dir, f), 'utf8'));
  const prepare = (sql: string) => {
    let args: unknown[] = [];
    const stmt = {
      bind(...a: unknown[]) {
        args = a.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first<T>() {
        return (db.prepare(sql).get(...(args as any[])) as T) ?? null;
      },
      async all<T>() {
        // Like D1: a write answers with no rows and with how many it changed.
        if (!/^\s*(select|with|pragma)\b/i.test(sql) && !/\breturning\b/i.test(sql)) {
          const r = db.prepare(sql).run(...(args as any[]));
          return { results: [] as T[], meta: { changes: Number(r.changes) } };
        }
        return { results: db.prepare(sql).all(...(args as any[])) as T[], meta: { changes: 0 } };
      },
      async run() {
        const r = db.prepare(sql).run(...(args as any[]));
        return { success: true, meta: { changes: Number(r.changes) } };
      },
    };
    return stmt;
  };
  return {
    prepare,
    async batch(stmts: any[]) {
      const out = [];
      // all() also runs writes (and returns no rows), which is what D1's batch gives back for them.
      for (const s of stmts) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
}
