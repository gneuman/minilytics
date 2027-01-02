import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { d1 } from './d1';

const SQL = readFileSync(join(__dirname, '..', 'migrations', '0045_sitio_testimoniales.sql'), 'utf8');
const sitios = async (db: D1Database) =>
  (await db.prepare("SELECT * FROM sites WHERE domain = 'testimoniales.com'").all<Record<string, unknown>>()).results;
const alta = (db: D1Database, id: string, domain: string) =>
  db.prepare("INSERT INTO sites (id, name, domain, api_key, created_at) VALUES (?, ?, ?, 'ml_x', 1)").bind(id, domain, domain).run();

describe('alta de testimoniales.com (INT-2582)', () => {
  it('una instalación ajena no recibe el sitio', async () => {
    const db = d1();
    await db.prepare(SQL).run();
    expect(await sitios(db)).toHaveLength(0);
  });

  it('en la de Gabriel lo crea una sola vez, con llave propia y el SEO que cuesta apagado', async () => {
    const db = d1();
    await alta(db, 'gn', 'gabrielneuman.com');
    await db.prepare(SQL).run();
    await db.prepare(SQL).run();
    const r = await sitios(db);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: '4m1l3d144f731i0l', timezone: 'America/Mexico_City', currency: 'MXN', seo_activo: 0, client_id: null });
    expect(r[0].api_key).toMatch(/^ml_[0-9a-f]{32}$/);
    expect(Math.abs(Number(r[0].created_at) - Date.now())).toBeLessThan(60_000);
  });

  it('si el dominio ya estaba dado de alta, no lo duplica', async () => {
    const db = d1();
    await alta(db, 'gn', 'gabrielneuman.com');
    await alta(db, 'ya', 'testimoniales.com');
    await db.prepare(SQL).run();
    expect((await sitios(db)).map((s) => s.id)).toEqual(['ya']);
  });
});
