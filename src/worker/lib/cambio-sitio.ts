/**
 * Lo que un agente puede cambiar de un sitio con la llave de agentes (PATCH /api/v1/agentes/sitios/:sid):
 *  - seo_activo: true o false (INT-2288)
 *  - stripe_webhook_secret: el "whsec_…" del endpoint de Stripe que el agente acaba de crear, o "" para
 *    desconectarlo (INT-2448). Solo se escribe; ninguna ruta lo devuelve.
 * Devuelve las columnas a escribir, o el error para el agente.
 */
export type CambioSitio = { seo_activo?: number; stripe_webhook_secret?: string | null };

export function cambioDeSitioPorAgente(b: unknown): CambioSitio | { error: string } {
  const body = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const cambio: CambioSitio = {};
  if ('seo_activo' in body) {
    if (typeof body.seo_activo !== 'boolean') return { error: 'Manda "seo_activo": true o false' };
    cambio.seo_activo = body.seo_activo ? 1 : 0;
  }
  if ('stripe_webhook_secret' in body) {
    const v = body.stripe_webhook_secret;
    if (v === '' || v === null) cambio.stripe_webhook_secret = null;
    else if (typeof v === 'string' && /^whsec_[A-Za-z0-9]{16,200}$/.test(v.trim())) cambio.stripe_webhook_secret = v.trim();
    else return { error: 'Manda "stripe_webhook_secret": el whsec_… del endpoint de Stripe, o "" para quitarlo' };
  }
  if (!Object.keys(cambio).length) return { error: 'Manda "seo_activo" (true o false) o "stripe_webhook_secret" (whsec_…)' };
  return cambio;
}
