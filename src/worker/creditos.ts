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

/** Whether a site's SEO is switched on (Flujos → SEO activo). Nothing that costs runs while it's off. */
export async function seoActivo(env: Env, siteId: string): Promise<boolean> {
  const s = await env.DB.prepare('SELECT seo_activo FROM sites WHERE id = ?').bind(siteId).first<{ seo_activo: number }>();
  return !!s?.seo_activo;
}

/** A site's SEO: «apagado», or when on, «propio» (own site), «activo» (a client who pays with credits) or «incluido». */
export function seoDelSitio(s: { client_id: string | null; seo_activo: number | null; seo_incluido: number | null }) {
  if (!s.seo_activo) return 'apagado' as const;
  if (!s.client_id) return 'propio' as const;
  return s.seo_incluido ? ('incluido' as const) : ('activo' as const);
}

export const SEO_APAGADO = 'El SEO de este sitio está apagado: préndelo en Flujos para que corra lo que cuesta';

/**
 * Always prepaid (Gabriel, 3-dic): a client's run takes its maximum from the credits BEFORE it spends
 * anything, and `cerrar(costoReal)` gives back what it didn't use. Throws, before spending, when the
 * site's SEO is off or the client's credits don't cover the maximum. Own sites pay nothing.
 */
export async function prepagar(env: Env, site: { id: string; client_id?: string | null }, maximoUsd: number, concepto: string, ref: string | null = null) {
  const nada = { cobrado: 0, cerrar: async (_costoReal: number) => 0 };
  if (!(await seoActivo(env, site.id))) throw new Error(SEO_APAGADO);
  const clientId = site.client_id ?? null;
  if (!clientId) return nada;
  const p = await precioPara(env, clientId, maximoUsd);
  if (!p.alcanza) throw new Error(`Faltan créditos: cuesta hasta ${p.precio} USD y el cliente tiene ${p.saldo} USD`);
  if (p.precio <= 0) return nada;
  await moverCreditos(env, clientId, -p.precio, concepto, ref);
  let cerrado = false;
  return {
    cobrado: p.precio,
    /** Gives back the difference between what was taken and what the run really cost. Once. */
    async cerrar(costoReal: number) {
      if (cerrado) return 0;
      cerrado = true;
      const real = Math.min(p.precio, (await precioPara(env, clientId, Math.max(0, costoReal))).precio);
      const vuelta = Math.round((p.precio - real) * 100) / 100;
      if (vuelta > 0) await moverCreditos(env, clientId, vuelta, `${concepto}: lo que no se usó`, ref);
      return vuelta;
    },
  };
}
