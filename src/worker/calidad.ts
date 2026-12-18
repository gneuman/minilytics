import type { Env } from './env';
import { aplicarTriage, validarAfirmaciones, validarRonda, type Afirmacion, type Ronda } from './lib/calidad';

/**
 * Lo que se guarda de la calidad de un borrador (columna seo_articulos.calidad, JSON). El veredicto no se
 * guarda: se calcula al leer con evaluarCalidad, así una regla nueva vale también para los borradores viejos.
 */
export interface DatosCalidad {
  afirmaciones: Afirmacion[] | null;
  rondas: Ronda[];
  /** true después de que Gabriel o D100 piden cambios: la siguiente ronda 1 puede empezar de cero. */
  reiniciable?: boolean;
}

export const VACIA: DatosCalidad = { afirmaciones: null, rondas: [] };

export function leerDatos(crudo: string | null | undefined): DatosCalidad {
  if (!crudo) return { ...VACIA };
  try {
    const d = JSON.parse(crudo) as Partial<DatosCalidad>;
    return { afirmaciones: Array.isArray(d.afirmaciones) ? d.afirmaciones : null, rondas: Array.isArray(d.rondas) ? d.rondas : [], ...(d.reiniciable ? { reiniciable: true } : {}) };
  } catch {
    // Falla ruidoso en el veredicto, no aquí: una columna rota se ve como «sin datos», nunca como aprobado.
    return { ...VACIA };
  }
}

async function fila(env: Env, siteId: string, reporteId: string, n: number) {
  const f = await env.DB.prepare('SELECT estado, contenido, calidad FROM seo_articulos WHERE reporte_id = ? AND n = ? AND site_id = ?')
    .bind(reporteId, n, siteId)
    .first<{ estado: string; contenido: string | null; calidad: string | null }>();
  if (!f) throw new Error(`El artículo #${n} todavía no tiene borrador: primero guárdalo y después registra su revisión`);
  return f;
}

async function guardar(env: Env, siteId: string, reporteId: string, n: number, d: DatosCalidad) {
  await env.DB.prepare('UPDATE seo_articulos SET calidad = ? WHERE reporte_id = ? AND n = ? AND site_id = ?').bind(JSON.stringify(d), reporteId, n, siteId).run();
}

/** El libro de afirmaciones que manda el agente con el borrador (reemplaza el anterior). */
export async function guardarAfirmaciones(env: Env, siteId: string, reporteId: string, n: number, v: unknown) {
  const libro = validarAfirmaciones(v);
  const f = await fila(env, siteId, reporteId, n);
  await guardar(env, siteId, reporteId, n, { ...leerDatos(f.calidad), afirmaciones: libro });
}

/** Marca que la siguiente ronda 1 puede empezar de cero (se pidieron cambios: es otra versión). */
export async function permitirReinicio(env: Env, siteId: string, reporteId: string, n: number) {
  const f = await env.DB.prepare('SELECT calidad FROM seo_articulos WHERE reporte_id = ? AND n = ? AND site_id = ?').bind(reporteId, n, siteId).first<{ calidad: string | null }>();
  if (!f) return;
  const d = leerDatos(f.calidad);
  if (d.rondas.length) await guardar(env, siteId, reporteId, n, { ...d, reiniciable: true });
}

/**
 * Registra una ronda de la revisión con otro modelo, o el triage de la ronda 1 (`{ triage: [...] }`).
 * `reiniciar: true` solo vale después de que se pidieron cambios.
 */
export async function registrarRevision(env: Env, siteId: string, reporteId: string, n: number, body: Record<string, unknown>) {
  const f = await fila(env, siteId, reporteId, n);
  const d = leerDatos(f.calidad);
  if (body.triage !== undefined && body.ronda === undefined) {
    await guardar(env, siteId, reporteId, n, { ...d, rondas: aplicarTriage(d.rondas, body.triage) });
    return;
  }
  const reiniciar = body.reiniciar === true;
  if (reiniciar && !d.reiniciable) throw new Error('Solo se reinicia la revisión después de que Gabriel o quien revisa pidió cambios');
  if (!f.contenido) throw new Error('El borrador no tiene texto que revisar');
  const rondas = validarRonda(body, d.rondas, f.contenido, reiniciar);
  await guardar(env, siteId, reporteId, n, { afirmaciones: d.afirmaciones, rondas });
}
