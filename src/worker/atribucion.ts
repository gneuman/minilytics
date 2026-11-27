/**
 * Manual attribution: payments with no visitor (Zoho, Deel, bank transfers arrive by API with
 * only a company name) wait in a "Por atribuir" list. Someone picks the channel and the content
 * pieces (D100 posts and newsletters, stored as `cambio` events with a `ref`) the sale came from.
 * Revenue is split equally between the chosen pieces.
 *
 * A manual decision also wins over a sale linked to a visit: the visit is a guess (the last
 * thing the buyer did on the site), and the person who knows the client can correct it.
 */
import type { Site } from './env';
import type { Ctx } from './stats';
import { bucketSql } from './lib/time';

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

/** SQL: the client identifiers of payment `p` (NULL parts drop out of the IN list). Mirrors clientKeys(). */
const CLAVES_SQL = `('cliente:' || p.customer_id, 'deal:' || p.deal_id, 'email:' || p.email,
  CASE WHEN p.name IS NOT NULL AND instr(p.name, '@') = 0 THEN 'empresa:' || lower(trim(p.name)) END)`;

const PENDIENTE = `p.kind = 'payment' AND p.visitor_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM payment_attribution a WHERE a.site_id = p.site_id AND a.payment_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM client_attribution ca WHERE ca.site_id = p.site_id AND ca.client_key IN ${CLAVES_SQL})`;

interface PayRow {
  id: string;
  customer_id: string | null;
  deal_id: string | null;
  email: string | null;
  name: string | null;
}

/** A payment's client identifiers, strongest first: client id, HubSpot deal, email, company name. */
export function clientKeys(p: PayRow): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  if (p.customer_id) out.push({ key: `cliente:${p.customer_id}`, label: p.customer_id });
  if (p.deal_id) out.push({ key: `deal:${p.deal_id}`, label: p.deal_id });
  if (p.email) out.push({ key: `email:${p.email.toLowerCase()}`, label: p.email.toLowerCase() });
  if (p.name && !p.name.includes('@')) out.push({ key: `empresa:${p.name.trim().toLowerCase()}`, label: p.name.trim() });
  return out;
}

interface Decision {
  status: string;
  channel: string | null;
  pieces: string;
  note: string | null;
  referido: string | null;
  decided_at: number;
}

/** The decision that applies to a payment: its own, else the first matching client rule. */
export async function decisiones(db: D1Database, site: Site, pays: PayRow[]) {
  const [own, rules] = await db.batch([
    db.prepare('SELECT payment_id, status, channel, pieces, note, referido, decided_at FROM payment_attribution WHERE site_id = ?').bind(site.id),
    db.prepare('SELECT client_key, status, channel, pieces, note, referido, decided_at FROM client_attribution WHERE site_id = ?').bind(site.id),
  ]);
  const byPay = new Map((own.results as (Decision & { payment_id: string })[]).map((r) => [r.payment_id, r]));
  const byKey = new Map((rules.results as (Decision & { client_key: string })[]).map((r) => [r.client_key, r]));
  const out = new Map<string, Decision & { via: 'venta' | 'cliente'; client_key?: string }>();
  for (const p of pays) {
    const d = byPay.get(p.id);
    if (d) {
      out.set(p.id, { ...d, via: 'venta' });
      continue;
    }
    for (const k of clientKeys(p)) {
      const r = byKey.get(k.key);
      if (r) {
        out.set(p.id, { ...r, via: 'cliente', client_key: k.key });
        break;
      }
    }
  }
  return out;
}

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

/**
 * Who referred a sale that came through a visit: the `?ref=` tag, or utm_source when the link
 * was tagged as a referral (utm_medium=referral / referido / afiliado / partner).
 */
export function referidoDeVisita(v: { ref?: string | null; utm_source?: string | null; utm_medium?: string | null }): string | null {
  if (v.ref) return v.ref;
  if (v.utm_source && /referral|referido|referencia|afiliad|affiliate|partner|socio/i.test(v.utm_medium ?? '')) return v.utm_source;
  return null;
}

/** Names already used as referrers (manual and from ?ref= links), for the autocomplete. */
async function referidosConocidos(db: D1Database, site: Site): Promise<string[]> {
  const res = await db
    .prepare(
      `SELECT referido AS r FROM payment_attribution WHERE site_id = ?1 AND referido IS NOT NULL
       UNION SELECT referido FROM client_attribution WHERE site_id = ?1 AND referido IS NOT NULL
       UNION SELECT ref FROM sessions WHERE site_id = ?1 AND ref IS NOT NULL
       LIMIT 300`,
    )
    .bind(site.id)
    .all<{ r: string }>();
  return [...new Set(res.results.map((x) => x.r.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Payments waiting for attribution (estado=pendientes) or already decided (estado=hechas). */
export async function listaAtribucion(db: D1Database, site: Site, estado: string, limit = 100) {
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM payments p WHERE p.site_id = ? AND ${PENDIENTE}`).bind(site.id).first<{ n: number }>();
  const base = { pendientes: total?.n ?? 0, canales: CANALES, referidos: await referidosConocidos(db, site) };
  const cols = 'p.id, p.ts, p.amount, p.currency, p.name, p.email, p.provider, p.customer_id, p.deal_id';
  if (estado !== 'hechas') {
    const res = await db
      .prepare(`SELECT ${cols} FROM payments p WHERE p.site_id = ? AND ${PENDIENTE} ORDER BY p.ts DESC LIMIT ?`)
      .bind(site.id, Math.min(500, limit))
      .all<any>();
    const cli = await clientes(db, site);
    return { ...base, cobros: res.results.map((r) => ({ ...r, claves: clientKeys(r), cliente: cli.get(r.id) ?? null })) };
  }
  const res = await db
    .prepare(`SELECT ${cols} FROM payments p WHERE p.site_id = ? AND p.kind = 'payment' ORDER BY p.ts DESC LIMIT 2000`)
    .bind(site.id)
    .all<any>();
  const [dec, cli] = await Promise.all([decisiones(db, site, res.results), clientes(db, site)]);
  const cobros = res.results
    .filter((r) => dec.has(r.id))
    .map((r) => {
      const d = dec.get(r.id)!;
      return { ...r, claves: clientKeys(r), cliente: cli.get(r.id) ?? null, status: d.status, channel: d.channel, pieces: parsePiezas(d.pieces), note: d.note, referido: d.referido, decided_at: d.decided_at, via: d.via, client_key: d.client_key };
    })
    .sort((a, b) => b.decided_at - a.decided_at || b.ts - a.ts)
    .slice(0, Math.min(500, limit));
  return { ...base, cobros };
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

/**
 * Saves the decision for one payment. With `claves` (client identifiers of that payment), it is
 * also remembered for the client: every other sale with any of those identifiers inherits it.
 */
export async function guardarAtribucion(db: D1Database, site: Site, paymentId: string, b: any) {
  const pay = await db
    .prepare("SELECT id, customer_id, deal_id, email, name FROM payments WHERE site_id = ? AND id = ? AND kind = 'payment'")
    .bind(site.id, paymentId)
    .first<PayRow>();
  if (!pay) return { error: 'payment not found', status: 404 as const };
  const status = b?.status === 'unknown' ? 'unknown' : 'attributed';
  const pieces = status === 'unknown' ? [] : cleanPiezas(b?.pieces);
  const channel = status === 'unknown' ? null : s(b?.channel, 60) ?? pieces[0]?.canal ?? null;
  if (status === 'attributed' && !channel && !pieces.length) return { error: 'Elige un canal o al menos una pieza', status: 400 as const };
  // Who referred it (Referido) or where it came from (Otro), e.g. "Moshe Drezner".
  const referido = status === 'unknown' ? null : s(b?.referido, 120);
  await db
    .prepare(
      `INSERT INTO payment_attribution (site_id, payment_id, status, channel, pieces, note, referido, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(site_id, payment_id) DO UPDATE SET status = excluded.status, channel = excluded.channel, pieces = excluded.pieces,
         note = excluded.note, referido = excluded.referido, decided_at = excluded.decided_at`,
    )
    .bind(site.id, paymentId, status, channel, JSON.stringify(pieces), s(b?.note, 500), referido, Date.now())
    .run();
  const own = new Set(clientKeys(pay).map((k) => k.key));
  const claves: string[] = Array.isArray(b?.claves) ? b.claves.filter((k: unknown) => typeof k === 'string' && own.has(k)) : [];
  if (claves.length) {
    await db.batch(
      claves.map((k) =>
        db
          .prepare(
            `INSERT INTO client_attribution (site_id, client_key, status, channel, pieces, note, referido, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(site_id, client_key) DO UPDATE SET status = excluded.status, channel = excluded.channel, pieces = excluded.pieces,
               note = excluded.note, referido = excluded.referido, decided_at = excluded.decided_at`,
          )
          .bind(site.id, k, status, channel, JSON.stringify(pieces), s(b?.note, 500), referido, Date.now()),
      ),
    );
  }
  return { ok: true, recordado: claves.length };
}

/** Back to pending: drops the payment's decision and, if given, the client rule it came from. */
export async function borrarAtribucion(db: D1Database, site: Site, paymentId: string, clientKey?: string | null) {
  await db.batch([
    db.prepare('DELETE FROM payment_attribution WHERE site_id = ? AND payment_id = ?').bind(site.id, paymentId),
    ...(clientKey ? [db.prepare('DELETE FROM client_attribution WHERE site_id = ? AND client_key = ?').bind(site.id, clientKey)] : []),
  ]);
  return { ok: true };
}

/** Revenue in the period: linked automatically, attributed by hand (by channel and by piece), unknown, pending. */
export async function reporteAtribucion(ctx: Ctx) {
  const { db, site, range } = ctx;
  const res = await db
    .prepare(
      `SELECT p.id, p.amount, p.visitor_id, p.customer_id, p.deal_id, p.email, p.name, s.ref, s.utm_source, s.utm_medium
       FROM payments p LEFT JOIN sessions s ON s.site_id = p.site_id AND s.id = p.session_id
       WHERE p.site_id = ? AND p.kind = 'payment' AND p.ts >= ? AND p.ts < ?`,
    )
    .bind(site.id, range.from, range.to)
    .all<PayRow & { amount: number; visitor_id: string | null; ref: string | null; utm_source: string | null; utm_medium: string | null }>();
  const dec = await decisiones(db, site, res.results);
  const resumen = { ligado: 0, atribuido: 0, desconocido: 0, pendiente: 0, pendientes: 0 };
  const porCanal = new Map<string, { canal: string; ingresos: number; ventas: number }>();
  const porPieza = new Map<string, Pieza & { ingresos: number; ventas: number }>();
  // Who brings sales: manual referrers plus ?ref= / referral UTMs on the visit.
  const porReferido = new Map<string, { referido: string; ingresos: number; ventas: number; auto: number }>();
  const sumaReferido = (nombre: string, monto: number, auto: boolean) => {
    const k = nombre.trim().toLowerCase();
    const e = porReferido.get(k) ?? { referido: nombre.trim(), ingresos: 0, ventas: 0, auto: 0 };
    e.ingresos += monto;
    e.ventas++;
    if (auto) e.auto++;
    porReferido.set(k, e);
  };
  for (const p of res.results) {
    const d = dec.get(p.id);
    // Linked to a visit and nobody corrected it: the visit says where it came from.
    if (p.visitor_id && !d) {
      resumen.ligado += p.amount;
      const r = referidoDeVisita(p);
      if (r) sumaReferido(r, p.amount, true);
      continue;
    }
    if (!d) {
      resumen.pendiente += p.amount;
      resumen.pendientes++;
      continue;
    }
    if (d.status === 'unknown') {
      resumen.desconocido += p.amount;
      continue;
    }
    resumen.atribuido += p.amount;
    if (d.referido) sumaReferido(d.referido, p.amount, false);
    const canal = d.channel ?? 'Sin canal';
    const c = porCanal.get(canal) ?? { canal, ingresos: 0, ventas: 0 };
    c.ingresos += p.amount;
    c.ventas++;
    porCanal.set(canal, c);
    const piezas = parsePiezas(d.pieces);
    for (const pz of piezas) {
      const e = porPieza.get(pz.ref) ?? { ...pz, ingresos: 0, ventas: 0 };
      e.ingresos += p.amount / piezas.length; // equal split
      e.ventas++;
      porPieza.set(pz.ref, e);
    }
  }
  return {
    resumen,
    porCanal: [...porCanal.values()].sort((a, b) => b.ingresos - a.ingresos),
    porPieza: [...porPieza.values()].map((p) => ({ ...p, ingresos: Math.round(p.ingresos) })).sort((a, b) => b.ingresos - a.ingresos),
    porReferido: [...porReferido.values()].sort((a, b) => b.ingresos - a.ingresos),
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

export interface Cliente {
  nombre: string;
  ltv: number;
  ventas: number;
  desde: number;
}

/**
 * Groups every payment of the site into clients and sums their lifetime value (LTV).
 * Two payments are the same client when they share any identifier (client id, HubSpot deal,
 * email or company name), so a client paid by Zoho with an email and by Deel with only the
 * company name still adds up as long as some identifier links them. Refunds count negative.
 */
export async function clientes(db: D1Database, site: Site): Promise<Map<string, Cliente>> {
  const res = await db
    .prepare('SELECT id, ts, amount, kind, customer_id, deal_id, email, name FROM payments WHERE site_id = ? ORDER BY ts')
    .bind(site.id)
    .all<PayRow & { ts: number; amount: number; kind: string }>();
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const p of res.results) {
    const node = `pago:${p.id}`;
    parent.set(node, node);
    for (const k of clientKeys(p)) {
      if (!parent.has(k.key)) parent.set(k.key, k.key);
      union(node, k.key);
    }
  }
  const grupos = new Map<string, Cliente>();
  for (const p of res.results) {
    const g = find(`pago:${p.id}`);
    const c = grupos.get(g) ?? { nombre: '', ltv: 0, ventas: 0, desde: p.ts };
    c.ltv += p.amount;
    if (p.kind === 'payment') c.ventas++;
    c.desde = Math.min(c.desde, p.ts);
    // Prefer a company name over an email as the client's name.
    if (p.name && (!c.nombre || (c.nombre.includes('@') && !p.name.includes('@')))) c.nombre = p.name;
    else if (!c.nombre && p.email) c.nombre = p.email;
    grupos.set(g, c);
  }
  const out = new Map<string, Cliente>();
  for (const p of res.results) out.set(p.id, grupos.get(find(`pago:${p.id}`))!);
  return out;
}

/**
 * The sales of a chart bucket (or of the whole range): client with LTV, and where the sale came
 * from: the visit it was linked to, the manual attribution, or nothing yet.
 */
export async function ventas(ctx: Ctx, bucket: string | null) {
  const { db, site, range } = ctx;
  const where = bucket ? `AND ${bucketSql('p.ts', range.granularity, ctx.offset)} = ?` : '';
  const res = await db
    .prepare(
      `SELECT p.id, p.ts, p.amount, p.currency, p.name, p.email, p.provider, p.customer_id, p.deal_id, p.visitor_id, p.matched_by,
              s.source AS visit_source, s.channel AS visit_channel, s.utm_campaign AS visit_campaign,
              s.ref AS visit_ref, s.utm_source AS visit_utm_source, s.utm_medium AS visit_utm_medium
       FROM payments p LEFT JOIN sessions s ON s.site_id = p.site_id AND s.id = p.session_id
       WHERE p.site_id = ? AND p.kind = 'payment' AND p.ts >= ? AND p.ts < ? ${where}
       ORDER BY p.amount DESC LIMIT 300`,
    )
    .bind(site.id, range.from, range.to, ...(bucket ? [bucket] : []))
    .all<any>();
  const [dec, cli, referidos] = await Promise.all([
    decisiones(db, site, res.results),
    clientes(db, site),
    referidosConocidos(db, site),
  ]);
  return {
    canales: CANALES,
    referidos,
    total: res.results.reduce((a, r) => a + r.amount, 0),
    ventas: res.results.map((r) => {
      const d = dec.get(r.id);
      return {
        ...r,
        claves: clientKeys(r),
        cliente: cli.get(r.id) ?? null,
        status: d?.status,
        channel: d?.channel ?? null,
        pieces: d ? parsePiezas(d.pieces) : [],
        note: d?.note ?? null,
        referido: d?.referido ?? null,
        referido_auto: r.visitor_id ? referidoDeVisita({ ref: r.visit_ref, utm_source: r.visit_utm_source, utm_medium: r.visit_utm_medium }) : null,
        via: d?.via,
        client_key: d?.client_key,
      };
    }),
  };
}
