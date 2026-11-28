/**
 * Credits of each client, in USD. A paid run (a monthly SEO analysis) is priced before it runs:
 * DataForSEO cost × 5 with Gabriel's key, × 4 with the client's own key (BYOK), $0 when the client
 * has it "incluido". Credits are loaded by hand from Clientes for now; charging cards comes later.
 */
import type { Env } from './env';
import { calcularPrecio, credenciales, multiplicadores } from './lib/dataforseo';
import { randomId } from './lib/crypto';

export async function saldoCreditos(env: Env, clientId: string): Promise<number> {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(monto_usd), 0) AS s FROM creditos WHERE client_id = ?').bind(clientId).first<{ s: number }>();
  return Math.round((r?.s ?? 0) * 100) / 100;
}

export async function movimientos(env: Env, clientId: string) {
  const r = await env.DB.prepare('SELECT id, ts, monto_usd, concepto, ref FROM creditos WHERE client_id = ? ORDER BY ts DESC LIMIT 100').bind(clientId).all();
  return r.results;
}

/** + a top-up, − a charge. */
export async function moverCreditos(env: Env, clientId: string, montoUsd: number, concepto: string, ref: string | null = null) {
  if (!Number.isFinite(montoUsd) || !montoUsd) throw new Error('Pon un monto en dólares');
  await env.DB.prepare('INSERT INTO creditos (id, client_id, ts, monto_usd, concepto, ref) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(randomId(10), clientId, Date.now(), Math.round(montoUsd * 100) / 100, concepto.slice(0, 200), ref)
    .run();
  return saldoCreditos(env, clientId);
}

/** What a run that costs `costoUsd` in DataForSEO would cost this client, and whether their credits cover it. */
export async function precioPara(env: Env, clientId: string | null, costoUsd: number) {
  const m = await multiplicadores(env);
  if (!clientId) return { ...calcularPrecio(costoUsd, { incluido: true, byok: false, propio: m.propio, byokMult: m.byok }), saldo: null, alcanza: true };
  const c = await env.DB.prepare('SELECT seo_incluido FROM clients WHERE id = ?').bind(clientId).first<{ seo_incluido: number }>();
  const byok = (await credenciales(env, `client:${clientId}`))?.origen === 'cliente';
  const p = calcularPrecio(costoUsd, { incluido: !!c?.seo_incluido, byok, propio: m.propio, byokMult: m.byok });
  const saldo = await saldoCreditos(env, clientId);
  return { ...p, saldo, alcanza: p.precio <= saldo };
}
