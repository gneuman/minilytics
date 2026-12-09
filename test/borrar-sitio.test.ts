import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TABLAS_DEL_SITIO } from '../src/worker/borrar-sitio';

/** Tablas de las migraciones que tienen una columna site_id. */
function tablasConSitio(): string[] {
  const dir = join(__dirname, '..', 'migrations');
  const sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  const tablas = new Set<string>();
  for (const m of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(([\s\S]*?)\n\)[^;\n]*;/g)) {
    if (/^\s*site_id\b/m.test(m[2])) tablas.add(m[1]);
  }
  for (const m of sql.matchAll(/ALTER TABLE (\w+) ADD COLUMN site_id\b/g)) tablas.add(m[1]);
  return [...tablas].sort();
}

describe('borrar un sitio', () => {
  it('limpia todas las tablas que tienen site_id', () => {
    const encontradas = tablasConSitio();
    expect(encontradas.length).toBeGreaterThan(20);
    expect(encontradas.filter((t) => !(TABLAS_DEL_SITIO as readonly string[]).includes(t))).toEqual([]);
  });
});
