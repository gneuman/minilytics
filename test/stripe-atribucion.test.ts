import { beforeEach, describe, expect, it } from 'vitest';
import type { Site } from '../src/worker/env';
import { processStripeEvent } from '../src/worker/payments';
import { ingest } from '../src/worker/collect';
import { d1 } from './d1';

/**
 * Atribución con Stripe (INT-2448): el pago lo registra payment_intent.succeeded; checkout.session.completed,
 * invoice.paid y la página de gracias (?session_id=cs_…) solo dicen quién compró. Llegue lo que llegue
 * primero, el pago termina ligado a la visita.
 */
const T0 = 1_766_000_000; // segundos, como Stripe
const site = { id: 'siteA', currency: 'USD', domain: 'a.com' } as Site;
const siteB = { id: 'siteB', currency: 'USD', domain: 'b.com' } as Site;

let db: D1Database;

async function visita(s: Site, vid: string, sid: string, channel = 'Social', at = (T0 - 600) * 1000) {
  await db
    .prepare(
      "INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, source, channel) VALUES (?, ?, ?, ?, ?, 'x.com', ?)",
    )
    .bind(s.id, sid, vid, at, at, channel)
    .run();
  await db.prepare('INSERT OR IGNORE INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?)').bind(s.id, vid, at).run();
}

const pago = (id: string, s = site) =>
  db.prepare('SELECT * FROM payments WHERE site_id = ? AND id = ?').bind(s.id, id).first<Record<string, any>>();
const pagos = (s = site) => db.prepare('SELECT id FROM payments WHERE site_id = ?').bind(s.id).all<{ id: string }>();

const pi = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  object: 'payment_intent',
  amount: 5000,
  amount_received: 5000,
  currency: 'usd',
  created: T0,
  metadata: {},
  ...extra,
});

beforeEach(async () => {
  db = d1();
  for (const s of [site, siteB]) {
    await db
      .prepare("INSERT INTO sites (id, name, domain, currency, api_key, created_at) VALUES (?, ?, ?, 'USD', ?, 0)")
      .bind(s.id, s.id, s.domain, `key_${s.id}`)
      .run();
  }
});

describe('Checkout con metadata solo en la sesión (como gnb-agenda)', () => {
  const checkout = {
    id: 'cs_live_a1b2c3d4e5f6',
    object: 'checkout.session',
    mode: 'payment',
    payment_status: 'paid',
    payment_intent: 'pi_1',
    customer: null,
    created: T0,
    metadata: { ml_visitor_id: 'v1', ml_session_id: 's1' },
  };

  it('liga el pago aunque el PaymentIntent llegue antes que el checkout', async () => {
    await visita(site, 'v1', 's1');
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_1'));
    expect((await pago('pi_1'))?.visitor_id ?? null).toBe(null);
    await processStripeEvent(db, site, 'checkout.session.completed', checkout);
    const p = await pago('pi_1');
    expect(p?.visitor_id).toBe('v1');
    expect(p?.session_id).toBe('s1');
    expect(p?.matched_by).toBe('metadata');
    expect(p?.amount).toBe(5000);
  });

  it('liga el pago cuando el checkout llega primero', async () => {
    await visita(site, 'v1', 's1');
    await processStripeEvent(db, site, 'checkout.session.completed', checkout);
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_1'));
    const p = await pago('pi_1');
    expect(p?.visitor_id).toBe('v1');
    expect(p?.session_id).toBe('s1');
    expect(p?.matched_by).toBe('metadata');
  });

  it('un checkout aún sin pagar (OXXO) también deja dicho quién compró', async () => {
    await visita(site, 'v1', 's1');
    await processStripeEvent(db, site, 'checkout.session.completed', { ...checkout, payment_status: 'unpaid' });
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_1'));
    expect((await pago('pi_1'))?.visitor_id).toBe('v1');
  });
});

describe('Suscripciones: checkout + invoice.paid', () => {
  const checkout = {
    id: 'cs_live_sub0000001',
    mode: 'subscription',
    payment_status: 'paid',
    payment_intent: null,
    subscription: 'sub_1',
    customer: 'cus_1',
    created: T0,
    metadata: { ml_visitor_id: 'v2' },
  };

  it('el primer cobro (PaymentIntent sin invoice, API nueva) se liga por el cliente del checkout', async () => {
    await visita(site, 'v2', 's2');
    await processStripeEvent(db, site, 'checkout.session.completed', checkout);
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_2', { customer: 'cus_1' }));
    const p = await pago('pi_2');
    expect(p?.visitor_id).toBe('v2');
    expect(p?.session_id).toBe('s2');
  });

  it('invoice.paid con la metadata de la suscripción liga un PaymentIntent que ya había llegado, y le pone la suscripción', async () => {
    await visita(site, 'v2', 's2');
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_3', { customer: 'cus_9' }));
    await processStripeEvent(db, site, 'invoice.paid', {
      id: 'in_3',
      object: 'invoice',
      customer: 'cus_9',
      payment_intent: 'pi_3',
      subscription: 'sub_9',
      subscription_details: { metadata: { ml_visitor_id: 'v2' } },
      created: T0,
    });
    const p = await pago('pi_3');
    expect(p?.visitor_id).toBe('v2');
    expect(p?.subscription_id).toBe('sub_9');
    expect(p?.matched_by).toBe('metadata');
  });

  it('lee la metadata de la suscripción también en el formato nuevo (parent.subscription_details)', async () => {
    await visita(site, 'v2', 's2');
    await processStripeEvent(db, site, 'invoice.paid', {
      id: 'in_4',
      customer: 'cus_4',
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_4', metadata: { ml_visitor_id: 'v2' } } },
      created: T0,
    });
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_4', { customer: 'cus_4' }));
    expect((await pago('pi_4'))?.visitor_id).toBe('v2');
  });

  it('invoice.paid no cuenta dinero: el ingreso sigue siendo uno solo', async () => {
    await processStripeEvent(db, site, 'invoice.paid', { id: 'in_5', customer: 'cus_5', payment_intent: 'pi_5', amount_paid: 5000, created: T0 });
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_5', { customer: 'cus_5' }));
    expect((await pagos()).results.map((r) => r.id)).toEqual(['pi_5']);
  });
});

describe('Página de gracias con ?session_id=cs_… (checkout sin metadata, p. ej. un Payment Link)', () => {
  const checkout = { id: 'cs_live_nometa000001', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_6', customer: 'cus_6', created: T0, metadata: {} };
  const gracias = (param = 'session_id') =>
    ingest(
      db,
      site,
      { w: site.id, t: 'pageview', u: '', vid: 'v6', sid: 's6' } as Parameters<typeof ingest>[2],
      new URL(`https://a.com/gracias?${param}=${checkout.id}`),
      'Mozilla/5.0 (Macintosh) Chrome/120',
      {} as Parameters<typeof ingest>[5],
      (T0 + 30) * 1000,
    );

  it('checkout y pago primero, la visita a gracias después', async () => {
    await visita(site, 'v6', 's6');
    await processStripeEvent(db, site, 'checkout.session.completed', checkout);
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_6'));
    expect((await pago('pi_6'))?.visitor_id ?? null).toBe(null);
    await gracias();
    const p = await pago('pi_6');
    expect(p?.visitor_id).toBe('v6');
    expect(p?.matched_by).toBe('return_page');
    expect(p?.session_id).toBe('s6');
  });

  it('checkout, luego gracias, y el PaymentIntent al final', async () => {
    await visita(site, 'v6', 's6');
    await processStripeEvent(db, site, 'checkout.session.completed', checkout);
    await gracias('s'); // cualquier parámetro sirve: gnb-agenda usa ?s={CHECKOUT_SESSION_ID}
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_6'));
    const p = await pago('pi_6');
    expect(p?.visitor_id).toBe('v6');
    expect(p?.matched_by).toBe('return_page');
  });

  it('gracias antes que cualquier webhook', async () => {
    await visita(site, 'v6', 's6');
    await gracias();
    await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_6'));
    await processStripeEvent(db, site, 'checkout.session.completed', checkout);
    const p = await pago('pi_6');
    expect(p?.visitor_id).toBe('v6');
    expect(p?.matched_by).toBe('return_page');
  });
});

describe('Una cuenta de Stripe que vende para varios sitios', () => {
  it('el checkout de otro sitio no deja pista aquí, y su PaymentIntent tampoco se cuenta aquí', async () => {
    await visita(siteB, 'vB', 'sB');
    const checkout = { id: 'cs_live_otrositio001', payment_intent: 'pi_7', created: T0, metadata: { ml_visitor_id: 'vB', ml_site_id: 'siteB' } };
    expect(await processStripeEvent(db, site, 'checkout.session.completed', checkout)).toEqual({ ignored: "not this site's payment" });
    await processStripeEvent(db, siteB, 'checkout.session.completed', checkout);
    expect(await processStripeEvent(db, site, 'payment_intent.succeeded', pi('pi_7'))).toEqual({ ignored: "not this site's payment" });
    await processStripeEvent(db, siteB, 'payment_intent.succeeded', pi('pi_7'));
    expect((await pagos(site)).results).toEqual([]);
    expect((await pago('pi_7', siteB))?.visitor_id).toBe('vB');
  });
});
