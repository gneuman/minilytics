import type { Context } from 'hono';
import { parseGoalInput } from './lib/goal-input';
import { getSite, siteFromApiKey, sinSitio, type AppEnv, type Site } from './env';
import { verifyStandardWebhook, verifyStripeWebhook } from './lib/crypto';
import { currencyDecimals } from '../shared/currency';
import { convertForeignPayments, toSiteMoney } from './fx';

export { currencyDecimals };

interface PaymentInput {
  id: string;
  provider: string;
  ts: number;
  amount: number; // minor units; negative for refunds
  kind: 'payment' | 'refund';
  currency: string;
  visitorId?: string | null;
  sessionId?: string | null;
  customerId?: string | null;
  email?: string | null;
  name?: string | null;
  subscriptionId?: string | null;
  renewal?: boolean;
  /** Other ids a claim may be filed under (e.g. the Stripe invoice that produced this PaymentIntent). */
  claimKeys?: (string | null | undefined)[];
}

export type MatchedBy = 'metadata' | 'return_page' | 'customer' | 'email' | 'timing';

/** The visit that gets the credit: the visitor's last visit that came from somewhere (last non-direct touch). */
export function creditedSessionSql() {
  return `SELECT id FROM sessions WHERE site_id = ? AND visitor_id = ? AND started_at <= ?
          ORDER BY (channel != 'Direct') DESC, started_at DESC LIMIT 1`;
}

/**
 * Work out which visitor paid and which visit gets the credit, trying the most reliable signal first:
 *  1. metadata   ml_visitor_id passed to the checkout
 *  2. return_page  the visitor landed on your return URL with ?payment_id=<this payment>
 *  3. customer   the same customer paid before (renewals)
 *  4. email      the email matches a visitor you identify()'d
 *  5. timing     exactly one visitor clicked a Stripe (or Dodo) checkout link (or a checkout goal) shortly before the payment
 * Credit goes to the last non-direct visit, so "saw a tweet, came back directly 17 days later and paid"
 * is credited to the tweet.
 */
async function attribute(db: D1Database, site: Site, p: PaymentInput) {
  let visitorId = p.visitorId ?? null;
  let matchedBy: MatchedBy | null = visitorId ? 'metadata' : null;
  let renewal = !!p.renewal;

  if (!visitorId) {
    // A claim is filed under the payment, its subscription, its customer or its invoice (Stripe Checkout
    // and invoice.paid file under all of them, because each event knows a different id).
    const keys = [...new Set([p.id, p.subscriptionId, p.customerId, ...(p.claimKeys ?? [])].filter((k): k is string => !!k))];
    const claim = await db
      .prepare(`SELECT visitor_id, via FROM payment_claims WHERE site_id = ? AND payment_id IN (${keys.map(() => '?').join(',')})
                ORDER BY CASE payment_id WHEN ? THEN 0 WHEN ? THEN 2 ELSE 1 END, ts LIMIT 1`)
      // This payment's own claim wins; the customer's (an earlier purchase, maybe another device) comes last.
      .bind(site.id, ...keys, p.id, p.customerId ?? '')
      .first<{ visitor_id: string; via: string | null }>();
    if (claim) [visitorId, matchedBy] = [claim.visitor_id, claim.via === 'metadata' ? 'metadata' : 'return_page'];
  }

  if (p.customerId || p.email) {
    const prev = await db
      .prepare(
        `SELECT visitor_id FROM payments WHERE site_id = ? AND kind = 'payment' AND visitor_id IS NOT NULL AND id != ?
           AND ((customer_id IS NOT NULL AND customer_id = ?) OR (email IS NOT NULL AND email = ?))
         ORDER BY ts ASC LIMIT 1`,
      )
      .bind(site.id, p.id, p.customerId ?? null, p.email ?? null)
      .first<{ visitor_id: string }>();
    if (prev) {
      if (!visitorId) [visitorId, matchedBy] = [prev.visitor_id, 'customer'];
      // Same customer paid before: a subscription renewal or repeat purchase.
      if (p.kind === 'payment') renewal = true;
    }
  }
  if (!visitorId && p.email) {
    const v = await db
      .prepare('SELECT id FROM visitors WHERE site_id = ? AND email = ? ORDER BY first_seen DESC LIMIT 1')
      .bind(site.id, p.email)
      .first<{ id: string }>();
    if (v) [visitorId, matchedBy] = [v.id, 'email'];
  }
  let reason: string | null = null;
  if (!visitorId && p.kind === 'payment' && !renewal) {
    const t = await matchByTiming(db, site, p);
    if (t.visitorId) [visitorId, matchedBy] = [t.visitorId, 'timing'];
    reason = t.reason;
  }

  let sessionId: string | null = null;
  if (visitorId) {
    const s = await db.prepare(creditedSessionSql()).bind(site.id, visitorId, p.ts + 60_000).first<{ id: string }>();
    sessionId = s?.id ?? p.sessionId ?? null;
  }
  return { visitorId, sessionId, renewal, matchedBy, reason };
}

const TIMING_WINDOW_MS = 3 * 3_600_000;
const MIN = 60_000;

/**
 * Last resort when nothing identifies the buyer: look at who clicked a Stripe (or Dodo) checkout link (or a checkout goal)
 * in the 3 hours before the payment. The strongest sign is coming back to the site right after paying
 * (the checkout redirects buyers to your return page); people who clicked Buy and gave up don't.
 * Only ever picks a visitor when the evidence points to exactly one person.
 */
async function matchByTiming(db: D1Database, site: Site, p: PaymentInput): Promise<{ visitorId: string | null; reason: string }> {
  const clicks = await db
    .prepare(
      `SELECT e.visitor_id, MAX(e.ts) AS last_click FROM events e
       WHERE e.site_id = ? AND e.ts BETWEEN ? AND ?
         AND ((e.type = 'outbound' AND (e.name LIKE '%checkout.stripe.com%' OR e.name LIKE '%buy.stripe.com%' OR e.name LIKE '%dodopayments.com%'))
              OR (e.type = 'goal' AND (e.name LIKE '%checkout%' OR e.name LIKE '%buy%' OR e.name LIKE '%purchase%')))
         AND NOT EXISTS (SELECT 1 FROM payments o WHERE o.site_id = e.site_id AND o.visitor_id = e.visitor_id
                         AND o.kind = 'payment' AND o.id != ? AND o.ts BETWEEN ? AND ?)
       GROUP BY e.visitor_id ORDER BY last_click DESC LIMIT 50`,
    )
    .bind(site.id, p.ts - TIMING_WINDOW_MS, p.ts + 2 * MIN, p.id, p.ts - TIMING_WINDOW_MS, p.ts + TIMING_WINDOW_MS)
    .all<{ visitor_id: string; last_click: number }>();
  const cands = clicks.results;
  if (!cands.length) return { visitorId: null, reason: 'No one clicked a checkout link in the 3 hours before this payment (was the script installed yet?)' };
  if (cands.length === 1) return { visitorId: cands[0].visitor_id, reason: 'Only checkout click before the payment' };

  // Who came back to the site shortly after the payment, after having clicked checkout?
  const placeholders = cands.map(() => '?').join(',');
  const views = await db
    .prepare(
      `SELECT visitor_id, ts FROM events
       WHERE site_id = ? AND type = 'pageview' AND ts BETWEEN ? AND ? AND visitor_id IN (${placeholders})
       LIMIT 1000`,
    )
    .bind(site.id, p.ts - MIN, p.ts + 30 * MIN, ...cands.map((c) => c.visitor_id))
    .all<{ visitor_id: string; ts: number }>();
  const lastClick = new Map(cands.map((c) => [c.visitor_id, c.last_click]));
  // A pageview after their last checkout click = they came back from the checkout.
  const returned = [...new Set(views.results.filter((v) => v.ts > (lastClick.get(v.visitor_id) ?? Infinity)).map((v) => v.visitor_id))];
  if (returned.length === 1) return { visitorId: returned[0], reason: 'Came back to the site right after paying' };

  // Nobody (or several people) came back: fall back to a single clicker in the 30 minutes before paying.
  const recent = cands.filter((c) => c.last_click >= p.ts - 30 * MIN && c.last_click <= p.ts + MIN);
  if (recent.length === 1) return { visitorId: recent[0].visitor_id, reason: 'Only checkout click in the 30 minutes before the payment' };

  return {
    visitorId: null,
    reason: `${cands.length} people clicked checkout before this payment${returned.length > 1 ? ` and ${returned.length} came back right after` : ''}; too close to call`,
  };
}

export async function recordPayment(db: D1Database, site: Site, p: PaymentInput) {
  const { visitorId, sessionId, renewal, matchedBy } = await attribute(db, site, p);
  // Los totales suman montos, así que cada pago se guarda en la moneda del sitio (el original se conserva al lado).
  const money = await toSiteMoney(db, site, p.amount, p.currency, p.ts);
  const stmts = [
    db
      .prepare(
        `INSERT OR IGNORE INTO payments (id, site_id, provider, ts, amount, kind, currency, visitor_id, session_id, customer_id, email, name, renewal, matched_by, subscription_id, original_amount, original_currency)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        p.id,
        site.id,
        p.provider,
        p.ts,
        money.amount,
        p.kind,
        money.currency,
        visitorId,
        sessionId,
        p.customerId ?? null,
        p.email ?? null,
        p.name ?? null,
        renewal ? 1 : 0,
        matchedBy,
        p.subscriptionId ?? null,
        money.originalAmount,
        money.originalCurrency,
      ),
  ];
  // A payment tells us who an anonymous visitor really is.
  if (visitorId && p.kind === 'payment' && (p.email || p.name)) {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?)').bind(site.id, visitorId, p.ts),
      db
        .prepare('UPDATE visitors SET email = COALESCE(email, ?), name = COALESCE(name, ?) WHERE site_id = ? AND id = ?')
        .bind(p.email ?? null, p.name ?? null, site.id, visitorId),
    );
  }
  await db.batch(stmts);
  return { visitorId, sessionId };
}

type OriginalPayment = { amount: number; currency: string; original_amount: number | null; original_currency: string | null };

/**
 * Un reembolso en la moneda del sitio. Un reembolso en la misma moneda que su pago usa la tasa del pago,
 * así reembolsar por completo un pago convertido da exactamente cero. Sin monto de reembolso, el pago entero.
 */
export async function refundMoney(db: D1Database, site: Site, original: OriginalPayment, amount: number, currency: string | null, ts: number) {
  const cur = (currency ?? original.original_currency ?? original.currency).toUpperCase();
  if (!amount) return { amount: original.amount, currency: original.currency, originalAmount: original.original_amount, originalCurrency: original.original_currency };
  if (original.original_currency && original.original_amount && cur === original.original_currency) {
    return {
      amount: Math.round((original.amount * amount) / original.original_amount),
      currency: original.currency,
      originalAmount: amount,
      originalCurrency: cur,
    };
  }
  return toSiteMoney(db, site, amount, cur, ts);
}

/** Try again to link payments that have no visitor yet (e.g. ones recorded before a fallback existed). */
export async function rematchPayments(db: D1Database, site: Site) {
  await convertForeignPayments(db, site);
  const rows = await db
    .prepare("SELECT * FROM payments WHERE site_id = ? AND kind = 'payment' AND visitor_id IS NULL ORDER BY ts LIMIT 500")
    .bind(site.id)
    .all<{ id: string; ts: number; amount: number; currency: string; customer_id: string | null; email: string | null; name: string | null; provider: string; subscription_id: string | null }>();
  let matched = 0;
  const details: { id: string; name: string | null; matched: boolean; reason: string | null }[] = [];
  for (const r of rows.results) {
    const a = await attribute(db, site, {
      id: r.id,
      provider: r.provider,
      ts: r.ts,
      amount: r.amount,
      kind: 'payment',
      currency: r.currency,
      customerId: r.customer_id,
      email: r.email,
      name: r.name,
      subscriptionId: r.subscription_id,
    });
    details.push({ id: r.id, name: r.name, matched: !!a.visitorId, reason: a.reason });
    if (!a.visitorId) continue;
    matched++;
    await db.batch([
      db
        .prepare('UPDATE payments SET visitor_id = ?, session_id = ?, matched_by = ?, renewal = ? WHERE site_id = ? AND id = ?')
        .bind(a.visitorId, a.sessionId, a.matchedBy, a.renewal ? 1 : 0, site.id, r.id),
      db.prepare('INSERT OR IGNORE INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?)').bind(site.id, a.visitorId, r.ts),
      db
        .prepare('UPDATE visitors SET email = COALESCE(email, ?), name = COALESCE(name, ?) WHERE site_id = ? AND id = ?')
        .bind(r.email, r.name, site.id, a.visitorId),
    ]);
  }
  return { checked: rows.results.length, matched, details };
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

function pickMeta(meta: Record<string, unknown> | undefined, keys: string[]): string | null {
  if (!meta) return null;
  for (const k of keys) if (str(meta[k])) return meta[k] as string;
  return null;
}

/** Dodo Payments webhook: POST /api/webhooks/dodo/:siteId */
export async function handleDodoWebhook(c: Context<AppEnv>) {
  const site = await getSite(c.env.DB, c.req.param('siteId')!);
  if (!site) return c.json({ error: 'unknown site' }, 404);
  if (!site.dodo_webhook_secret) return c.json({ error: 'webhook secret not configured for this site' }, 400);

  const body = await c.req.text();
  const ok = await verifyStandardWebhook(
    site.dodo_webhook_secret,
    {
      id: c.req.header('webhook-id') ?? null,
      timestamp: c.req.header('webhook-timestamp') ?? null,
      signature: c.req.header('webhook-signature') ?? null,
    },
    body,
  );
  if (!ok) return c.json({ error: 'invalid signature' }, 401);

  const event = JSON.parse(body) as { type: string; timestamp?: string; data: Record<string, any> };
  const data = event.data ?? {};
  const customer = (data.customer ?? {}) as Record<string, unknown>;
  const meta = { ...(customer.metadata as object), ...(data.metadata as object) } as Record<string, unknown>;
  const ts = Date.parse(data.created_at ?? event.timestamp ?? '') || Date.now();

  if (event.type === 'payment.succeeded') {
    let amount = Number(data.total_amount) || 0;
    let currency = String(data.currency ?? site.currency);
    if (currency.toUpperCase() !== site.currency && str(data.settlement_currency)?.toUpperCase() === site.currency) {
      amount = Number(data.settlement_amount) || amount;
      currency = data.settlement_currency;
    }
    await recordPayment(c.env.DB, site, {
      id: String(data.payment_id),
      provider: 'dodo',
      ts,
      amount,
      kind: 'payment',
      currency,
      visitorId: pickMeta(meta, ['ml_visitor_id', 'visitor_id', 'minilytics_visitor_id']),
      sessionId: pickMeta(meta, ['ml_session_id', 'session_id', 'minilytics_session_id']),
      customerId: str(customer.customer_id) ?? str(data.customer_id),
      email: str(customer.email)?.toLowerCase() ?? null,
      name: str(customer.name),
      subscriptionId: str(data.subscription_id) ?? (Array.isArray(data.subscription_ids) ? str(data.subscription_ids[0]) : null),
    });
  } else if (event.type === 'refund.succeeded') {
    const original = await c.env.DB.prepare('SELECT * FROM payments WHERE id = ? AND site_id = ?')
      .bind(String(data.payment_id), site.id)
      .first<{ visitor_id: string | null; session_id: string | null } & OriginalPayment>();
    // Convierte el reembolso a la moneda del sitio; si no hay pago previo, se guarda tal cual llega.
    const base: OriginalPayment = original ?? { amount: 0, currency: site.currency, original_amount: null, original_currency: null };
    const m = await refundMoney(c.env.DB, site, base, Math.abs(Number(data.amount) || 0), str(data.currency), ts);
    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO payments (id, site_id, provider, ts, amount, kind, currency, visitor_id, session_id, customer_id, email, name, original_amount, original_currency)
       VALUES (?, ?, 'dodo', ?, ?, 'refund', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        String(data.refund_id ?? `refund_${data.payment_id}`),
        site.id,
        ts,
        -Math.abs(m.amount),
        m.currency,
        original?.visitor_id ?? null,
        original?.session_id ?? null,
        str(customer.customer_id),
        str(customer.email)?.toLowerCase() ?? null,
        str(customer.name),
        m.originalAmount == null ? null : -Math.abs(m.originalAmount),
        m.originalCurrency,
      )
      .run();
  }
  // Every other event type is acknowledged so Dodo doesn't retry it.
  return c.json({ ok: true });
}

// Stripe charges in the currency's smallest unit, but a few currencies use a
// different exponent than Intl does (ISK/HUF charge in cents, JPY in whole yen).
// Normalise to the minor unit we store (what Intl/currencyDecimals expects).
const STRIPE_DECIMALS: Record<string, number> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, JPY: 0, KMF: 0, KRW: 0, MGA: 0,
  PYG: 0, RWF: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, JOD: 3, KWD: 3, OMR: 3, TND: 3,
};

export function stripeToMinor(amount: number, code: string): number {
  const shift = currencyDecimals(code) - (STRIPE_DECIMALS[code] ?? 2);
  const result = shift < 0 ? amount / 10 ** -shift : amount * 10 ** shift;
  return Number.isSafeInteger(result) ? result : Math.round(result);
}

/** Pull the attribution signals Stripe scatters across charge/PI/checkout objects. */
function stripeContext(obj: Record<string, any>) {
  const meta = { ...(obj.metadata as object) } as Record<string, unknown>;
  const billing = (obj.billing_details ?? {}) as Record<string, unknown>;
  const details = (obj.customer_details ?? {}) as Record<string, unknown>;
  return {
    visitorId: pickMeta(meta, ['ml_visitor_id', 'visitor_id', 'minilytics_visitor_id']) ?? str(obj.client_reference_id),
    sessionId: pickMeta(meta, ['ml_session_id', 'session_id', 'minilytics_session_id']),
    customerId: str(obj.customer),
    taggedSite: pickMeta(meta, ['ml_site_id']),
    email: str(obj.receipt_email)?.toLowerCase() ?? str(billing.email)?.toLowerCase() ?? str(details.email)?.toLowerCase() ?? null,
    name: str(billing.name) ?? str(details.name) ?? null,
  };
}

/**
 * Una sola cuenta de Stripe puede alimentar varios sitios, y Stripe manda cada evento a todos los
 * endpoints. Sin esto, un pago cae en el sitio cuyo webhook llegue primero. Un pago es de otro sitio
 * cuando su checkout trae la etiqueta de ese sitio (metadata ml_site_id), cuando el id de visitante del
 * comprador solo se ha visto en otros sitios, o (renovaciones, que no traen visitante) cuando el cliente
 * solo ha pagado en otros sitios. Sin evidencia en ningún sentido, se registra, como antes.
 */
export async function stripePaymentIsElsewhere(
  db: D1Database,
  site: Site,
  p: { taggedSite?: string | null; visitorId?: string | null; customerId?: string | null; claimKeys?: (string | null | undefined)[] },
): Promise<boolean> {
  if (p.taggedSite) return p.taggedSite !== site.id;
  if (p.visitorId) {
    const r = await db.prepare('SELECT site_id FROM visitors WHERE id = ? LIMIT 20').bind(p.visitorId).all<{ site_id: string }>();
    const sites = r.results.map((x) => x.site_id);
    if (sites.length) return !sites.includes(site.id);
  }
  // A checkout (or invoice) of this same purchase already said which site it belongs to.
  const keys = [...new Set((p.claimKeys ?? []).filter((k): k is string => !!k))];
  if (keys.length) {
    const r = await db
      .prepare(`SELECT DISTINCT site_id FROM payment_claims WHERE payment_id IN (${keys.map(() => '?').join(',')}) LIMIT 20`)
      .bind(...keys)
      .all<{ site_id: string }>();
    const sites = r.results.map((x) => x.site_id);
    if (sites.length) return !sites.includes(site.id);
  }
  if (p.customerId) {
    const r = await db
      .prepare("SELECT DISTINCT site_id FROM payments WHERE provider = 'stripe' AND customer_id = ? LIMIT 20")
      .bind(p.customerId)
      .all<{ site_id: string }>();
    const sites = r.results.map((x) => x.site_id);
    if (sites.length) return !sites.includes(site.id);
  }
  return false;
}

/** The ids one Stripe purchase goes by: each event (checkout, invoice, PaymentIntent) knows a different subset. */
interface StripeKeys {
  intentId?: string | null;
  subscriptionId?: string | null;
  customerId?: string | null;
  invoiceId?: string | null;
}

const keyList = (k: StripeKeys) => [...new Set([k.intentId, k.subscriptionId, k.customerId, k.invoiceId].filter((x): x is string => !!x))];

/**
 * We know which visitor made a Stripe purchase (from metadata, or because they came back to the thanks
 * page with its checkout id). File that under every id of the purchase so the PaymentIntent links up
 * whichever event arrives first, and link any payment of this purchase already recorded without a visitor.
 */
export async function claimStripePurchase(
  db: D1Database,
  site: Site,
  visitorId: string,
  keys: StripeKeys,
  ts: number,
  via: 'metadata' | 'return_page',
) {
  const ids = keyList(keys);
  if (!ids.length) return;
  const ph = ids.map(() => '?').join(',');
  await db.batch([
    ...ids.map((id) =>
      db.prepare('INSERT OR IGNORE INTO payment_claims (site_id, payment_id, visitor_id, ts, via) VALUES (?, ?, ?, ?, ?)').bind(site.id, id, visitorId, ts, via),
    ),
    db
      .prepare(
        `UPDATE payments SET visitor_id = ?, matched_by = ?,
           session_id = (SELECT id FROM sessions WHERE site_id = ? AND visitor_id = ? AND started_at <= payments.ts + 60000
                         ORDER BY (channel != 'Direct') DESC, started_at DESC LIMIT 1)
         WHERE site_id = ? AND provider = 'stripe' AND kind = 'payment' AND visitor_id IS NULL
           AND (id IN (${ph}) OR subscription_id IN (${ph}) OR customer_id IN (${ph}))`,
      )
      .bind(visitorId, via, site.id, visitorId, site.id, ...ids, ...ids, ...ids),
    db.prepare('INSERT OR IGNORE INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?)').bind(site.id, visitorId, ts),
    db
      .prepare(
        `UPDATE visitors SET email = COALESCE(email, (SELECT email FROM payments WHERE site_id = ? AND visitor_id = ? AND email IS NOT NULL LIMIT 1)),
           name = COALESCE(name, (SELECT name FROM payments WHERE site_id = ? AND visitor_id = ? AND name IS NOT NULL LIMIT 1))
         WHERE site_id = ? AND id = ?`,
      )
      .bind(site.id, visitorId, site.id, visitorId, site.id, visitorId),
  ]);
}

/**
 * Stripe webhook: POST /api/webhooks/stripe/:siteId
 *
 * PaymentIntent is the single source of revenue: `payment_intent.succeeded` is
 * the only event that records money. `checkout.session.completed` and
 * `invoice.paid` only carry attribution: they file the visitor under the
 * purchase's PaymentIntent, subscription, customer and invoice ids, so the
 * payment links up whichever event arrives first. Counting charge + PI +
 * checkout + invoice as separate payments would count the same sale four
 * times, so we don't.
 *
 * Pass `ml_visitor_id` / `ml_session_id` in metadata (Checkout Session,
 * `payment_intent_data`, `subscription_data`, or Checkout's
 * `client_reference_id`) so a payment links to the visitor. Without metadata,
 * a success_url with `session_id={CHECKOUT_SESSION_ID}` on a page that loads
 * the script links it too (see claimPayment in collect.ts).
 *
 * Configure the Stripe webhook with: payment_intent.succeeded,
 * checkout.session.completed, invoice.paid, charge.refunded.
 */
export async function handleStripeWebhook(c: Context<AppEnv>) {
  const site = await getSite(c.env.DB, c.req.param('siteId')!);
  if (!site) return c.json({ error: 'unknown site' }, 404);
  if (!site.stripe_webhook_secret) return c.json({ error: 'webhook secret not configured for this site' }, 400);

  const body = await c.req.text();
  const ok = await verifyStripeWebhook(site.stripe_webhook_secret, c.req.header('stripe-signature') ?? null, body);
  if (!ok) return c.json({ error: 'invalid signature' }, 401);

  let event: { type?: unknown; created?: unknown; data?: { object?: unknown } };
  try {
    event = JSON.parse(body);
  } catch {
    return c.json({ error: 'invalid Stripe event payload' }, 400);
  }
  if (typeof event?.type !== 'string' || !event.data?.object || typeof event.data.object !== 'object') {
    return c.json({ error: 'invalid Stripe event payload' }, 400);
  }
  const res = await processStripeEvent(c.env.DB, site, event.type, event.data.object as Record<string, any>, Number(event.created) || 0);
  // Acknowledge everything (also ignored events) so Stripe doesn't retry.
  return c.json({ ok: true, ...res });
}

/** The work behind the Stripe webhook, once the signature checked out. Exported for tests. */
export async function processStripeEvent(
  db: D1Database,
  site: Site,
  type: string,
  obj: Record<string, any>,
  created = 0,
): Promise<{ ignored?: string }> {
  const ts = (Number(obj.created ?? created) || Date.now() / 1000) * 1000;
  const ctx = stripeContext(obj);

  if (type === 'checkout.session.completed') {
    // Not money on its own (the PaymentIntent is). Also kept when still unpaid (OXXO, bank transfer):
    // who bought doesn't change when the money lands later.
    const keys: StripeKeys = {
      intentId: str(obj.payment_intent),
      subscriptionId: str(obj.subscription),
      customerId: ctx.customerId,
      invoiceId: str(obj.invoice),
    };
    const checkoutId = str(obj.id);
    let visitorId = ctx.visitorId;
    let via: 'metadata' | 'return_page' = 'metadata';
    if (!visitorId && checkoutId) {
      // The buyer already came back to the thanks page with ?session_id=<this checkout>.
      const claim = await db
        .prepare('SELECT visitor_id FROM payment_claims WHERE site_id = ? AND payment_id = ?')
        .bind(site.id, checkoutId)
        .first<{ visitor_id: string }>();
      if (claim) [visitorId, via] = [claim.visitor_id, 'return_page'];
    }
    if (await stripePaymentIsElsewhere(db, site, { taggedSite: ctx.taggedSite, visitorId: via === 'metadata' ? visitorId : null })) {
      return { ignored: "not this site's payment" };
    }
    if (checkoutId) {
      // Remember what this checkout became, for when the buyer lands on the thanks page later.
      await db
        .prepare(
          'INSERT OR REPLACE INTO stripe_checkouts (site_id, session_id, payment_intent, subscription_id, customer_id, ts) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(site.id, checkoutId, keys.intentId ?? null, keys.subscriptionId ?? null, keys.customerId ?? null, ts)
        .run();
    }
    if (visitorId) await claimStripePurchase(db, site, visitorId, keys, ts, via);
  } else if (type === 'invoice.paid') {
    // Subscriptions and Stripe Invoices: the money still comes from the invoice's PaymentIntent.
    // The invoice links that PaymentIntent to its subscription, and carries the subscription's metadata.
    const parentSub = (obj.parent?.subscription_details ?? {}) as Record<string, any>;
    const meta = { ...(obj.subscription_details?.metadata as object), ...(parentSub.metadata as object), ...(obj.metadata as object) } as Record<string, unknown>;
    const keys: StripeKeys = {
      intentId: str(obj.payment_intent),
      subscriptionId: str(obj.subscription) ?? str(parentSub.subscription),
      customerId: ctx.customerId,
      invoiceId: str(obj.id),
    };
    const visitorId = pickMeta(meta, ['ml_visitor_id', 'visitor_id', 'minilytics_visitor_id']);
    if (await stripePaymentIsElsewhere(db, site, { taggedSite: pickMeta(meta, ['ml_site_id']), visitorId })) {
      return { ignored: "not this site's payment" };
    }
    if (keys.intentId && keys.subscriptionId) {
      await db
        .prepare("UPDATE payments SET subscription_id = COALESCE(subscription_id, ?) WHERE site_id = ? AND id = ? AND provider = 'stripe'")
        .bind(keys.subscriptionId, site.id, keys.intentId)
        .run();
    }
    if (visitorId) await claimStripePurchase(db, site, visitorId, keys, ts, 'metadata');
  } else if (type === 'payment_intent.succeeded') {
    const minor = stripeToMinor(Number(obj.amount_received ?? obj.amount ?? 0) || 0, String(obj.currency ?? site.currency).toUpperCase());
    // The invoice comes as an id (or expanded object) on older API versions; newer ones leave it out.
    const invoiceId = str(obj.invoice) ?? str(obj.invoice?.id);
    const claimKeys = [str(obj.id), invoiceId];
    // Una cuenta de Stripe que vende para varios sitios: salta el pago si claramente no es de este sitio.
    if (await stripePaymentIsElsewhere(db, site, { taggedSite: ctx.taggedSite, visitorId: ctx.visitorId, customerId: ctx.customerId, claimKeys })) {
      return { ignored: "not this site's payment" };
    }
    // A zero-value intent (e.g. a free trial starting) is not a paying customer.
    if (minor > 0) {
      await recordPayment(db, site, {
        id: String(obj.id),
        provider: 'stripe',
        ts,
        amount: minor,
        kind: 'payment',
        currency: String(obj.currency ?? site.currency).toUpperCase(),
        visitorId: ctx.visitorId,
        sessionId: ctx.sessionId,
        customerId: ctx.customerId,
        email: ctx.email,
        name: ctx.name,
        subscriptionId: str(obj.invoice?.subscription) ?? str(obj.subscription),
        claimKeys: [invoiceId],
      });
    }
  } else if (type === 'charge.refunded') {
    // A charge belongs to a PaymentIntent; credit the refund to that payment.
    const intentId = str(obj.payment_intent);
    const original = intentId
      ? await db
          .prepare("SELECT * FROM payments WHERE id = ? AND site_id = ? AND kind = 'payment'")
          .bind(intentId, site.id)
          .first<{ visitor_id: string | null; session_id: string | null } & OriginalPayment>()
      : null;
    const chargeCurrency = String(obj.currency ?? original?.original_currency ?? original?.currency ?? site.currency).toUpperCase();
    // amount_refunded is cumulative; use it as the total refunded for this charge, in its own currency.
    const refunded = stripeToMinor(Number(obj.amount_refunded ?? obj.amount ?? 0) || 0, chargeCurrency);
    // Convierte el reembolso a la moneda del sitio (conserva el original cuando difiere).
    const base: OriginalPayment = original ?? { amount: 0, currency: site.currency, original_amount: null, original_currency: null };
    const m = await refundMoney(db, site, base, refunded, chargeCurrency, ts);
    await db
      .prepare(
        `INSERT OR IGNORE INTO payments (id, site_id, provider, ts, amount, kind, currency, visitor_id, session_id, customer_id, email, name, original_amount, original_currency)
         VALUES (?, ?, 'stripe', ?, ?, 'refund', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        `refund_${obj.id}`,
        site.id,
        ts,
        -Math.abs(m.amount),
        m.currency,
        original?.visitor_id ?? ctx.visitorId,
        original?.session_id ?? ctx.sessionId,
        ctx.customerId,
        ctx.email,
        ctx.name,
        m.originalAmount == null ? null : -Math.abs(m.originalAmount),
        m.originalCurrency,
      )
      .run();
  }
  return {};
}

/**
 * Generic payments API, for any provider without a built-in integration.
 * POST /api/v1/payments  Authorization: Bearer <site api key>
 * { "transaction_id": "...", "amount": 29.99, "currency": "USD", "visitor_id": "<ml_vid cookie>", "email": "..." }
 */
export async function handlePaymentApi(c: Context<AppEnv>) {
  const site = await siteFromApiKey(c);
  if (!site) return sinSitio(c);
  const b = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!b || !str(b.transaction_id) || typeof b.amount !== 'number') {
    return c.json({ error: 'transaction_id (string) and amount (number, e.g. 29.99) are required' }, 400);
  }
  const currency = (str(b.currency) ?? site.currency).toUpperCase();
  const minor = Math.round((b.amount as number) * 10 ** currencyDecimals(currency));
  const refunded = b.refunded === true;
  const id = `${site.id}:${b.transaction_id}${refunded ? ':refund' : ''}`;
  // Sent again (the daily money flow re-sends 60 days): don't look for the visitor again, that reads a lot.
  const ya = await c.env.DB.prepare('SELECT visitor_id, session_id FROM payments WHERE id = ?')
    .bind(id)
    .first<{ visitor_id: string | null; session_id: string | null }>();
  const res = ya
    ? { visitorId: ya.visitor_id, sessionId: ya.session_id }
    : await recordPayment(c.env.DB, site, {
        id,
        provider: 'api',
        ts: typeof b.timestamp === 'string' ? Date.parse(b.timestamp) || Date.now() : Date.now(),
        amount: refunded ? -Math.abs(minor) : minor,
        kind: refunded ? 'refund' : 'payment',
        currency,
        visitorId: str(b.visitor_id),
        sessionId: str(b.session_id),
        customerId: str(b.customer_id),
        email: str(b.email)?.toLowerCase() ?? null,
        name: str(b.name),
        renewal: b.renewal === true,
      });
  // Sent again (e.g. the daily money flow re-sends recent payments): fill identifiers it didn't have.
  await c.env.DB.prepare(
    `UPDATE payments SET customer_id = COALESCE(customer_id, ?), email = COALESCE(email, ?), name = COALESCE(name, ?), deal_id = COALESCE(deal_id, ?)
     WHERE id = ?`,
  )
    .bind(str(b.customer_id), str(b.email)?.toLowerCase() ?? null, str(b.name), str(b.deal_id), id)
    .run();
  return c.json({ ok: true, attributed: !!res.sessionId, visitor_id: res.visitorId });
}

/**
 * Server-side goals (e.g. "signup" from your backend).
 * POST /api/v1/goals  { "visitor_id": "...", "name": "signup" }
 */
export async function handleGoalApi(c: Context<AppEnv>) {
  const site = await siteFromApiKey(c);
  if (!site) return sinSitio(c);
  const g = parseGoalInput(await c.req.json<Record<string, unknown>>().catch(() => null));
  if (!g.ok) return c.json({ error: g.error }, 400);
  let vid = g.visitorId;
  if (!vid && g.email) {
    const v = await c.env.DB.prepare('SELECT id FROM visitors WHERE site_id = ? AND email = ? ORDER BY first_seen DESC LIMIT 1')
      .bind(site.id, g.email)
      .first<{ id: string }>();
    vid = v?.id ?? null;
  }
  if (!vid) return c.json({ error: 'visitor not found' }, 404);
  const s = await c.env.DB.prepare(
    'SELECT id, exit_page FROM sessions WHERE site_id = ? AND visitor_id = ? ORDER BY started_at DESC LIMIT 1',
  )
    .bind(site.id, vid)
    .first<{ id: string; exit_page: string }>();
  if (!s) return c.json({ error: 'visitor not found' }, 404);
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE sessions SET goals = goals + 1 WHERE site_id = ? AND id = ?').bind(site.id, s.id),
    c.env.DB.prepare(
      "INSERT INTO events (site_id, session_id, visitor_id, ts, type, name, path, props) VALUES (?, ?, ?, ?, 'goal', ?, ?, ?)",
    ).bind(site.id, s.id, vid, now, g.name, s.exit_page, g.props),
  ]);
  return c.json({ ok: true, visitor_id: vid, matched_by: g.visitorId ? 'visitor_id' : 'email' });
}
