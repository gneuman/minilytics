import type { Site } from './env';
import { currencyDecimals } from '../shared/currency';

/**
 * Tipos de cambio para convertir pagos a la moneda del sitio. Los compradores pueden pagar en su propia
 * moneda (precio adaptativo de Dodo, precios multimoneda de Stripe), y sumar €4.56 a $5 como "$9.56" está mal.
 * Las tasas son la referencia diaria del BCE (frankfurter), con respaldo en open.er-api.com para monedas que el
 * BCE no publica. Solo se envían códigos de moneda y una fecha.
 */
async function fetchRate(base: string, quote: string, day: string): Promise<number | null> {
  try {
    const r = await fetch(`https://api.frankfurter.dev/v1/${day}?from=${base}&to=${quote}`);
    if (r.ok) {
      const j = (await r.json()) as { rates?: Record<string, number> };
      const rate = j.rates?.[quote];
      if (rate && rate > 0) return rate;
    }
  } catch {
    /* intenta el respaldo */
  }
  try {
    const r = await fetch(`https://open.er-api.com/v6/latest/${base}`);
    if (r.ok) {
      const j = (await r.json()) as { result?: string; rates?: Record<string, number> };
      const rate = j.result === 'success' ? j.rates?.[quote] : undefined;
      if (rate && rate > 0) return rate;
    }
  } catch {
    /* sin tasa */
  }
  return null;
}

export async function getRate(db: D1Database, base: string, quote: string, ts: number): Promise<number | null> {
  base = base.toUpperCase();
  quote = quote.toUpperCase();
  if (base === quote) return 1;
  // Nunca pedir un día futuro (el timestamp del pago puede ir un poco adelante del reloj del proveedor).
  const day = new Date(Math.min(ts, Date.now())).toISOString().slice(0, 10);
  const cached = await db
    .prepare('SELECT rate FROM fx_rates WHERE day = ? AND base = ? AND quote = ?')
    .bind(day, base, quote)
    .first<{ rate: number }>();
  if (cached) return cached.rate;
  const rate = await fetchRate(base, quote, day);
  if (rate) await db.prepare('INSERT OR REPLACE INTO fx_rates (day, base, quote, rate) VALUES (?, ?, ?, ?)').bind(day, base, quote, rate).run();
  return rate;
}

/** Convierte unidades menores entre monedas con distintos decimales (p.ej. JPY no tiene, USD tiene 2). */
export function convertMinor(amount: number, from: string, to: string, rate: number): number {
  const major = amount / 10 ** currencyDecimals(from);
  return Math.round(major * rate * 10 ** currencyDecimals(to));
}

export interface SiteMoney {
  amount: number;
  currency: string;
  originalAmount: number | null;
  originalCurrency: string | null;
}

/**
 * El monto en la moneda del sitio, con el original conservado cuando se convirtió. Cuando no hay tasa
 * disponible el monto se queda en su propia moneda y convertForeignPayments() reintenta después.
 */
export async function toSiteMoney(db: D1Database, site: Site, amount: number, currency: string, ts: number): Promise<SiteMoney> {
  const cur = currency.toUpperCase();
  const target = site.currency.toUpperCase();
  if (cur === target) return { amount, currency: cur, originalAmount: null, originalCurrency: null };
  const rate = await getRate(db, cur, target, ts);
  if (!rate) return { amount, currency: cur, originalAmount: null, originalCurrency: null };
  return { amount: convertMinor(amount, cur, target, rate), currency: target, originalAmount: amount, originalCurrency: cur };
}

/** Convierte pagos todavía guardados en otra moneda (registrados antes de que existiera la conversión, o mientras las tasas estaban caídas). */
export async function convertForeignPayments(db: D1Database, site: Site) {
  const rows = await db
    .prepare('SELECT id, ts, amount, currency, original_amount, original_currency FROM payments WHERE site_id = ? AND currency != ? LIMIT 200')
    .bind(site.id, site.currency.toUpperCase())
    .all<{ id: string; ts: number; amount: number; currency: string; original_amount: number | null; original_currency: string | null }>();
  let converted = 0;
  for (const r of rows.results) {
    // Tras cambiar la moneda del sitio, convierte desde lo que pagó el comprador, no desde una conversión previa.
    const fromAmount = r.original_amount ?? r.amount;
    const fromCurrency = r.original_currency ?? r.currency;
    const m = await toSiteMoney(db, site, fromAmount, fromCurrency, r.ts);
    if (m.currency !== site.currency.toUpperCase()) continue;
    await db
      .prepare('UPDATE payments SET amount = ?, currency = ?, original_amount = ?, original_currency = ? WHERE site_id = ? AND id = ?')
      .bind(m.amount, m.currency, m.originalAmount, m.originalCurrency, site.id, r.id)
      .run();
    converted++;
  }
  return converted;
}
