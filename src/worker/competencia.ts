/**
 * Competencia (INT-2287): junta los datos del reporte mensual con DataForSEO Labs (en vivo, con el
 * tope del mes y, en un sitio de cliente, sus créditos). Reglas en lib/competencia.ts.
 * n8n lo dispara el día 2 de cada mes (POST /api/v1/flujos/competencia_mes/correr).
 */
import type { Env, Site } from './env';
import { enVivo, MEXICO, type Owner } from './lib/dataforseo';
import { FILAS_POR_DOMINIO, MAXIMO_COMPETENCIA_USD, escogerCompetidores, huecos, leerRankeos, reporteCompetencia, ventajas } from './lib/competencia';
import { nombreMes } from './lib/flujos';
import { moverCreditos, precioPara } from './creditos';

const ownerDe = (site: Site): Owner => (site.client_id ? `client:${site.client_id}` : 'admin');

export async function correrCompetencia(env: Env, site: Site, hoy: string) {
  const owner = ownerDe(site);
  const cobra = site.client_id ?? null;
  if (cobra) {
    const p = await precioPara(env, cobra, MAXIMO_COMPETENCIA_USD);
    if (!p.alcanza) throw new Error(`Faltan créditos: la competencia cuesta hasta ${p.precio} USD y el cliente tiene ${p.saldo} USD`);
  }
  const dominio = site.domain.replace(/^www\./, '');
  let costo = 0;
  let gastado = 0;
  const pedir = async (endpoint: string, task: Record<string, unknown>, maximo: number) => {
    // The first call checks the whole run against the month's cap, so a run doesn't stop halfway for the cap.
    const r = await enVivo(env, endpoint, task, { quien: 'competencia', owner, maximoUsd: MAXIMO_COMPETENCIA_USD - gastado });
    gastado += maximo;
    costo += r.costo;
    return r.resultado;
  };
  const filas = async (target: string) =>
    leerRankeos(
      await pedir(
        'dataforseo_labs/google/ranked_keywords/live',
        { target, location_code: MEXICO, language_code: 'es', limit: FILAS_POR_DOMINIO, order_by: ['keyword_data.keyword_info.search_volume,desc'] },
        0.012 + FILAS_POR_DOMINIO * 0.00012,
      ),
    );

  try {
    const cands = escogerCompetidores(
      await pedir('dataforseo_labs/google/competitors_domain/live', { target: dominio, location_code: MEXICO, language_code: 'es', limit: 20 }, 0.012 + 20 * 0.00012),
      dominio,
    );
    const propias = await filas(dominio);
    const comps = [];
    for (const c of cands) comps.push({ ...c, rankeos: await filas(c.dominio) });
    return reporteCompetencia({
      hoy,
      mesNombre: nombreMes(hoy.slice(0, 7)),
      dominio,
      competidores: comps.map((c) => ({ dominio: c.dominio, enComun: c.enComun, palabras: c.rankeos.length, top10: c.rankeos.filter((r) => r.posicion <= 10).length })),
      propias,
      huecos: huecos(propias, comps),
      ventajas: ventajas(propias, comps),
    });
  } finally {
    // Charge what was really spent, even if a call failed halfway.
    if (cobra && costo > 0) {
      const real = await precioPara(env, cobra, costo);
      if (real.precio > 0) await moverCreditos(env, cobra, -real.precio, 'Competencia', `competencia:${site.id}:${hoy.slice(0, 7)}`);
    }
  }
}
