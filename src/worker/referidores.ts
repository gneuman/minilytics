/**
 * Referrers: who brings business. A sale counts for a referrer when its visit came with ?ref=<code>
 * (or a referral UTM), or when it was attributed by hand with that name (sales with no visit).
 * Each registered referrer has a code (their link) and a private read-only page (/r/<token>).
 */
import type { Site } from './env';
import { clientes, decisiones, referidoDeVisita } from './atribucion';
import { randomId } from './lib/crypto';

export const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

export interface Referidor {
  id: string;
  name: string;
  code: string;
  token: string;
  created_at: number;
}

export interface FilaRanking {
  referidor: Referidor | null; // null = a name seen in sales but not registered yet
  nombre: string;
  codigo: string;
  ventas: number;
  ingresos: number;
  clientes: number;
  ultima: number | null;
}

/** All-time ranking of who brought sales to the site: by money, then by number of clients. */
export async function ranking(db: D1Database, site: Site): Promise<FilaRanking[]> {
  const [regs, pays] = await db.batch([
    db.prepare('SELECT id, name, code, token, created_at FROM referrers WHERE site_id = ? ORDER BY name').bind(site.id),
    db
      .prepare(
        `SELECT p.id, p.ts, p.amount, p.visitor_id, p.customer_id, p.deal_id, p.email, p.name, s.ref, s.utm_source, s.utm_medium
         FROM payments p LEFT JOIN sessions s ON s.site_id = p.site_id AND s.id = p.session_id
         WHERE p.site_id = ? AND p.kind = 'payment'`,
      )
      .bind(site.id),
  ]);
  const registrados = regs.results as unknown as Referidor[];
  // A name or code maps to its registered referrer, whatever way it was written.
  const porClave = new Map<string, Referidor>();
  for (const r of registrados) {
    porClave.set(slug(r.code), r);
    porClave.set(slug(r.name), r);
  }
  const rows = pays.results as any[];
  const [dec, cli] = await Promise.all([decisiones(db, site, rows), clientes(db, site)]);
  const filas = new Map<string, FilaRanking & { _clientes: Set<string> }>();
  for (const r of registrados) {
    filas.set(r.id, { referidor: r, nombre: r.name, codigo: r.code, ventas: 0, ingresos: 0, clientes: 0, ultima: null, _clientes: new Set() });
  }
  for (const p of rows) {
    // A manual decision wins over the visit's ?ref=.
    const d = dec.get(p.id);
    const quien = d ? (d.status === 'attributed' ? d.referido : null) : p.visitor_id ? referidoDeVisita(p) : null;
    if (!quien) continue;
    const reg = porClave.get(slug(quien)) ?? null;
    const key = reg ? reg.id : 'n:' + slug(quien);
    const f = filas.get(key) ?? { referidor: null, nombre: quien, codigo: slug(quien), ventas: 0, ingresos: 0, clientes: 0, ultima: null, _clientes: new Set<string>() };
    f.ventas++;
    f.ingresos += p.amount;
    f.ultima = Math.max(f.ultima ?? 0, p.ts);
    const c = cli.get(p.id);
    f._clientes.add(c ? c.nombre || p.id : p.id);
    filas.set(key, f);
  }
  return [...filas.values()]
    .map(({ _clientes, ...f }) => ({ ...f, clientes: _clientes.size }))
    .sort((a, b) => b.ingresos - a.ingresos || b.clientes - a.clientes || a.nombre.localeCompare(b.nombre));
}

export async function crearReferidor(db: D1Database, site: Site, name: string, code?: string) {
  const nombre = name.trim().slice(0, 100);
  const codigo = slug(code || nombre);
  if (!nombre || !codigo) return { error: 'Pon el nombre de quien refiere' };
  const dup = await db.prepare('SELECT id FROM referrers WHERE site_id = ? AND code = ?').bind(site.id, codigo).first();
  if (dup) return { error: `Ya existe la clave ${codigo}` };
  const r: Referidor = { id: randomId(8), name: nombre, code: codigo, token: randomId(16), created_at: Date.now() };
  await db.prepare('INSERT INTO referrers (id, site_id, name, code, token, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(r.id, site.id, r.name, r.code, r.token, r.created_at)
    .run();
  return { referidor: r };
}

/** The referrer's own page: their link and what they brought in (no names of clients, no other referrers). */
export async function paginaReferidor(db: D1Database, token: string) {
  const r = await db
    .prepare('SELECT r.*, s.domain, s.currency FROM referrers r JOIN sites s ON s.id = r.site_id WHERE r.token = ?')
    .bind(token)
    .first<Referidor & { site_id: string; domain: string; currency: string }>();
  if (!r) return null;
  const site = (await db.prepare('SELECT * FROM sites WHERE id = ?').bind(r.site_id).first<Site>())!;
  const fila = (await ranking(db, site)).find((f) => f.referidor?.id === r.id);
  return {
    nombre: r.name,
    codigo: r.code,
    liga: `https://${r.domain}/?ref=${r.code}`,
    dominio: r.domain,
    moneda: r.currency,
    ventas: fila?.ventas ?? 0,
    ingresos: fila?.ingresos ?? 0,
    clientes: fila?.clientes ?? 0,
    ultima: fila?.ultima ?? null,
  };
}
