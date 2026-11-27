/**
 * Manual attribution: payments with no visitor (Zoho, Deel, bank transfers arrive by API with
 * only a company name) wait in a "Por atribuir" list. Someone picks the channel and the content
 * pieces (D100 posts and newsletters, stored as `cambio` events with a `ref`) the sale came from.
 * Revenue is split equally between the chosen pieces.
 */
import type { Site } from './env';
import type { Ctx } from './stats';

const DAY = 86_400_000;

export const CANALES = [
  'LinkedIn',
  'Instagram',
  'Facebook',
  'X',
  'TikTok',
  'YouTube',
  'Threads',
  'Newsletter',
  'Búsqueda (Google)',
  'IA (ChatGPT, etc.)',
  'Referido',
  'Evento o plática',
  'Cliente recurrente',
  'Otro',
] as const;

export interface Pieza {
  ref: string;
  titulo: string;
  canal: string | null;
  link: string | null;
}

const PENDIENTE = `p.kind = 'payment' AND p.visitor_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM payment_attribution a WHERE a.site_id = p.site_id AND a.payment_id = p.id)`;

const s = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function cleanPiezas(raw: unknown): Pieza[] {
  if (!Array.isArray(raw)) return [];
  const out: Pieza[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(0, 20)) {
    const ref = s(x?.ref, 200);
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    out.push({ ref, titulo: s(x?.titulo, 200) ?? ref, canal: s(x?.canal, 40), link: s(x?.link, 500) });
  }
  return out;
}

function parsePiezas(json: string | null): Pieza[] {
  try {
    return cleanPiezas(JSON.parse(json ?? '[]'));
  } catch {
    return [];
  }
}

/** Payments waiting for attribution (estado=pendientes) or already decided (estado=hechas). */
export async function listaAtribucion(db: D1Database, site: Site, estado: string, limit = 100) {
  const hechas = estado === 'hechas';
  const res = await db
    .prepare(
      hechas
        ? `SELECT p.id, p.ts, p.amount, p.currency, p.name, p.email, p.provider,
                  a.status, a.channel, a.pieces, a.note, a.decided_at
           FROM payments p JOIN payment_attribution a ON a.site_id = p.site_id AND a.payment_id = p.id
           WHERE p.site_id = ? ORDER BY a.decided_at DESC LIMIT ?`
        : `SELECT p.id, p.ts, p.amount, p.currency, p.name, p.email, p.provider FROM payments p
           WHERE p.site_id = ? AND ${PENDIENTE} ORDER BY p.ts DESC LIMIT ?`,
    )
    .bind(site.id, Math.min(500, limit))
    .all<any>();
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM payments p WHERE p.site_id = ? AND ${PENDIENTE}`).bind(site.id).first<{ n: number }>();
  return {
    pendientes: total?.n ?? 0,
    canales: CANALES,
    cobros: res.results.map((r) => ({ ...r, pieces: hechas ? parsePiezas(r.pieces) : undefined })),
  };
}

/** Content pieces published in the `dias` days before a sale (newest first). */
export async function piezasAntes(db: D1Database, site: Site, antes: number, dias = 120) {
  const res = await db
    .prepare(
      `SELECT ts, props FROM events WHERE site_id = ? AND name = 'cambio' AND ts >= ? AND ts <= ?
       ORDER BY ts DESC LIMIT 400`,
    )
    .bind(site.id, antes - dias * DAY, antes + DAY)
    .all<{ ts: number; props: string | null }>();
  const out: (Pieza & { ts: number })[] = [];
  const seen = new Set<string>();
  for (const r of res.results) {
    let p: any = {};
    try {
      p = JSON.parse(r.props ?? '{}');
    } catch {
      continue;
    }
    // Only content pieces (D100 posts and newsletters), not merged PRs or rule changes.
    const ref = s(p.ref, 200);
    if (!ref || seen.has(ref) || (p.origen && p.origen !== 'd100')) continue;
    seen.add(ref);
    out.push({ ref, titulo: s(p.titulo, 200) ?? ref, canal: s(p.canal, 40), link: s(p.link, 500), ts: r.ts });
  }
  return out;
}

export async function guardarAtribucion(db: D1Database, site: Site, paymentId: string, b: any) {
  const pay = await db.prepare("SELECT id FROM payments WHERE site_id = ? AND id = ? AND kind = 'payment'").bind(site.id, paymentId).first();
  if (!pay) return { error: 'payment not found', status: 404 as const };
  const status = b?.status === 'unknown' ? 'unknown' : 'attributed';
  const pieces = status === 'unknown' ? [] : cleanPiezas(b?.pieces);
  const channel = status === 'unknown' ? null : s(b?.channel, 60) ?? pieces[0]?.canal ?? null;
  if (status === 'attributed' && !channel && !pieces.length) return { error: 'Elige un canal o al menos una pieza', status: 400 as const };
  await db
    .prepare(
      `INSERT INTO payment_attribution (site_id, payment_id, status, channel, pieces, note, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(site_id, payment_id) DO UPDATE SET status = excluded.status, channel = excluded.channel, pieces = excluded.pieces,
         note = excluded.note, decided_at = excluded.decided_at`,
    )
    .bind(site.id, paymentId, status, channel, JSON.stringify(pieces), s(b?.note, 500), Date.now())
    .run();
  return { ok: true };
}

export async function borrarAtribucion(db: D1Database, site: Site, paymentId: string) {
  await db.prepare('DELETE FROM payment_attribution WHERE site_id = ? AND payment_id = ?').bind(site.id, paymentId).run();
  return { ok: true };
}

/** Revenue in the period: linked automatically, attributed by hand (by channel and by piece), unknown, pending. */
export async function reporteAtribucion(ctx: Ctx) {
  const { db, site, range } = ctx;
  const [sum, manual] = await db.batch([
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN p.visitor_id IS NOT NULL THEN p.amount END), 0) AS ligado,
           COALESCE(SUM(CASE WHEN p.visitor_id IS NULL AND a.status = 'attributed' THEN p.amount END), 0) AS atribuido,
           COALESCE(SUM(CASE WHEN p.visitor_id IS NULL AND a.status = 'unknown' THEN p.amount END), 0) AS desconocido,
           COALESCE(SUM(CASE WHEN p.visitor_id IS NULL AND a.status IS NULL THEN p.amount END), 0) AS pendiente,
           COUNT(CASE WHEN p.visitor_id IS NULL AND a.status IS NULL THEN 1 END) AS pendientes
         FROM payments p LEFT JOIN payment_attribution a ON a.site_id = p.site_id AND a.payment_id = p.id
         WHERE p.site_id = ? AND p.kind = 'payment' AND p.ts >= ? AND p.ts < ?`,
      )
      .bind(site.id, range.from, range.to),
    db
      .prepare(
        `SELECT p.amount, a.channel, a.pieces FROM payments p
         JOIN payment_attribution a ON a.site_id = p.site_id AND a.payment_id = p.id
         WHERE p.site_id = ? AND p.kind = 'payment' AND a.status = 'attributed' AND p.ts >= ? AND p.ts < ?`,
      )
      .bind(site.id, range.from, range.to),
  ]);
  const porCanal = new Map<string, { canal: string; ingresos: number; ventas: number }>();
  const porPieza = new Map<string, Pieza & { ingresos: number; ventas: number }>();
  for (const r of manual.results as { amount: number; channel: string | null; pieces: string }[]) {
    const canal = r.channel ?? 'Sin canal';
    const c = porCanal.get(canal) ?? { canal, ingresos: 0, ventas: 0 };
    c.ingresos += r.amount;
    c.ventas++;
    porCanal.set(canal, c);
    const piezas = parsePiezas(r.pieces);
    for (const p of piezas) {
      const e = porPieza.get(p.ref) ?? { ...p, ingresos: 0, ventas: 0 };
      e.ingresos += r.amount / piezas.length; // equal split
      e.ventas++;
      porPieza.set(p.ref, e);
    }
  }
  return {
    resumen: sum.results[0],
    porCanal: [...porCanal.values()].sort((a, b) => b.ingresos - a.ingresos),
    porPieza: [...porPieza.values()].map((p) => ({ ...p, ingresos: Math.round(p.ingresos) })).sort((a, b) => b.ingresos - a.ingresos),
  };
}

/**
 * For the daily money flow (API key): recent payments still waiting for attribution that
 * haven't been asked about yet. Marks them as asked, so each sale is asked about once.
 */
export async function preguntar(db: D1Database, site: Site, dias = 14) {
  const res = await db
    .prepare(
      `SELECT p.id, p.ts, p.amount, p.currency, p.name, p.email FROM payments p
       WHERE p.site_id = ? AND p.ts >= ? AND ${PENDIENTE}
         AND NOT EXISTS (SELECT 1 FROM payment_questions q WHERE q.site_id = p.site_id AND q.payment_id = p.id)
       ORDER BY p.ts DESC LIMIT 50`,
    )
    .bind(site.id, Date.now() - Math.min(90, Math.max(1, dias)) * DAY)
    .all<{ id: string; ts: number; amount: number; currency: string; name: string | null; email: string | null }>();
  if (res.results.length) {
    const now = Date.now();
    await db.batch(
      res.results.map((r) => db.prepare('INSERT OR IGNORE INTO payment_questions (site_id, payment_id, asked_at) VALUES (?, ?, ?)').bind(site.id, r.id, now)),
    );
  }
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM payments p WHERE p.site_id = ? AND ${PENDIENTE}`).bind(site.id).first<{ n: number }>();
  return { path: `/site/${site.id}/atribuir`, pendientes: total?.n ?? 0, nuevos: res.results };
}
