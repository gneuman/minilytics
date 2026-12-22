/**
 * Flujos de análisis (INT-2284): el reporte semanal, el plan del mes y el calendario del mes, más las
 * listas de trabajo que hace el agente. Aquí se juntan los datos; las reglas viven en lib/flujos.ts.
 *
 * - GET  /api/sites/:id/flujos            (dashboard)  el catálogo con lo que hay para hacer en el sitio
 * - POST /api/sites/:id/flujos/:fid/correr (admin)     arma y guarda el reporte ahora
 * - GET  /api/v1/flujos                   (llave)      lo mismo para n8n y los agentes
 * - POST /api/v1/flujos/:fid/correr       (llave)      lo que n8n dispara: miércoles el semanal, día 1 el plan y el calendario, día 2 la salud y la competencia
 *
 * Nada corre solo dentro del Worker: los horarios viven en n8n.
 */
import type { Env, Site } from './env';
import {
  FLUJOS,
  armarCalendario,
  calendarioDelMes,
  flujo,
  loQueSigue,
  periodoDesde,
  tituloDelPeriodo,
  planDelMes,
  reporteSemanal,
  sumar,
  totalesGsc,
  ultimaSemana,
  type CambioMedido,
  type Cuentas,
  type FlujoId,
  type Oportunidades,
} from './lib/flujos';
import { enVentana } from './lib/google-updates';
import { juzgar, ventanas, type Resultado } from './lib/medir-cambios';
import { guardarReporte, leerReporte, validarReporte } from './reportes';
import { actualizaciones, filas, oportunidadesDe, propiedadDe } from './seo-control';
import { isoDay, syncGsc } from './seo';
import { overview } from './stats';
import { tzOffset } from './lib/time';
import { MAXIMO_SALUD_USD, correrSalud } from './salud';
import { MAXIMO_COMPETENCIA_USD } from './lib/competencia';
import { precioPara, seoActivo } from './creditos';
import { correrCompetencia } from './competencia';

const DAY = 86_400_000;
const hoyUtc = () => isoDay(Date.now());

type Opor = Awaited<ReturnType<typeof oportunidadesDe>>;

/** Opportunities, or the reason there aren't (never a silent empty list). */
async function oportunidades(env: Env, site: Site): Promise<{ o: Opor | null; error: string | null }> {
  const pr = await propiedadDe(env, site);
  if (!pr.p) return { o: null, error: pr.error ?? null };
  try {
    return { o: await oportunidadesDe(env, site, pr.p, { limite: 50 }), error: null };
  } catch (e) {
    return { o: null, error: `Search Console contestó: ${(e as Error).message}` };
  }
}

async function ultimoDeTipo(env: Env, siteId: string, tipo: string, desde?: string) {
  return env.DB.prepare(
    `SELECT id, titulo, fecha, creado FROM seo_reportes WHERE site_id = ? AND tipo = ?${desde ? ' AND fecha >= ?' : ''} ORDER BY fecha DESC, creado DESC LIMIT 1`,
  )
    .bind(...(desde ? [siteId, tipo, desde] : [siteId, tipo]))
    .first<{ id: string; titulo: string; fecha: string; creado: number }>();
}

async function cambiosDelSitio(env: Env, siteId: string) {
  const r = await env.DB.prepare('SELECT url, dia, que, medicion, resultado FROM seo_cambios WHERE site_id = ?')
    .bind(siteId)
    .all<{ url: string; dia: string; que: string; medicion: string | null; resultado: Resultado | null }>();
  return r.results.map((x) => ({ ...x, ...juzgar(x.medicion, x.resultado) }));
}

// ---------- catálogo

export async function catalogo(env: Env, site: Site) {
  const hoy = hoyUtc();
  const mes = hoy.slice(0, 7);
  const [{ o, error }, semanal, plan, calendario, salud, competencia, cambios] = await Promise.all([
    oportunidades(env, site),
    ultimoDeTipo(env, site.id, 'semanal'),
    ultimoDeTipo(env, site.id, 'plan_mes', `${mes}-01`),
    ultimoDeTipo(env, site.id, 'calendario', `${mes}-01`),
    ultimoDeTipo(env, site.id, 'salud', `${mes}-01`),
    ultimoDeTipo(env, site.id, 'competencia', `${mes}-01`),
    cambiosDelSitio(env, site.id),
  ]);
  const cuentas: Cuentas = {
    casi_primera: o ? o.casiPrimera.length : null,
    ctr_bajo: o ? o.ctrBajo.length : null,
    se_apaga: o ? o.seApagan.length : null,
    canibalizacion: o ? o.canibalizacion.length : null,
    diasSinSemanal: semanal ? Math.floor((Date.parse(hoy) - Date.parse(semanal.fecha)) / DAY) : null,
    hayPlanMes: !!plan,
  };
  const ultimo: Partial<Record<FlujoId, typeof semanal>> = { reporte_semanal: semanal, plan_mes: plan, calendario_mes: calendario, salud_mes: salud, competencia_mes: competencia };
  const lista = (id: FlujoId) => {
    if (!o) return null;
    const m = { casi_primera: o.casiPrimera, ctr_bajo: o.ctrBajo, se_apaga: o.seApagan, canibalizacion: o.canibalizacion } as Record<string, Opor['acciones']>;
    return m[id] ?? null;
  };
  const enMedicion = cambios.filter((x) => !x.resultado).length;
  // Why a flujo that costs won't run on this site (INT-2288): its SEO is off, or the client's credits don't cover the prepaid maximum.
  const maximos: Partial<Record<FlujoId, number>> = { salud_mes: MAXIMO_SALUD_USD, competencia_mes: MAXIMO_COMPETENCIA_USD };
  const bloqueos: Partial<Record<FlujoId, string>> = {};
  const activo = await seoActivo(env, site.id);
  for (const [fid, max] of Object.entries(maximos) as [FlujoId, number][]) {
    if (!activo) bloqueos[fid] = 'SEO apagado';
    else if (site.client_id && !(await precioPara(env, site.client_id, max)).alcanza) bloqueos[fid] = 'Faltan créditos';
  }
  return {
    sitio: { id: site.id, dominio: site.domain, seoActivo: activo, starterActivo: !!site.starter_activo },
    siguiente: loQueSigue(cuentas),
    searchConsole: error,
    periodo: o?.periodo ?? null,
    cambios: { enMedicion, medidos: cambios.length - enMedicion },
    flujos: FLUJOS.map((f) => {
      const items = lista(f.id);
      return {
        ...f,
        cuenta: f.lista ? cuentas[f.lista] : null,
        clicsPosibles: items ? items.reduce((s, a) => s + a.clicsExtra, 0) : null,
        // The first 5 of the list, so the card shows what the agent would work on.
        muestra: items ? items.slice(0, 5).map((a) => ({ busqueda: a.busqueda, pagina: a.pagina, clicsExtra: a.clicsExtra, nivel: a.nivel, que: a.que })) : null,
        ultimo: ultimo[f.id] ?? null,
        bloqueo: bloqueos[f.id] ?? null,
        // Already run for this week or month: the button opens it instead of running again.
        hecho: f.corre === 'reporte' ? !!ultimo[f.id] && ultimo[f.id]!.titulo === tituloDelPeriodo(f.id, hoy) && ultimo[f.id]!.fecha >= periodoDesde(f.id, hoy) : null,
      };
    }),
  };
}

// ---------- correr

async function correrSemanal(env: Env, site: Site, hoy: string) {
  const semana = ultimaSemana(hoy);
  const pr = await propiedadDe(env, site);
  let gsc: { actual: ReturnType<typeof totalesGsc>; anterior: ReturnType<typeof totalesGsc> } | null = null;
  let paginas = null;
  let error = pr.error ?? null;
  if (pr.p) {
    try {
      await syncGsc(env, site);
      const dia = await env.DB.prepare(
        'SELECT date, clicks AS clics, impressions AS impresiones, position AS posicion FROM gsc_daily WHERE site_id = ? AND date >= ? AND date <= ?',
      )
        .bind(site.id, semana.anterior.desde, semana.hasta)
        .all<{ date: string; clics: number; impresiones: number; posicion: number }>();
      const en = (d: string, h: string) => dia.results.filter((x) => x.date >= d && x.date <= h);
      gsc = { actual: totalesGsc(en(semana.desde, semana.hasta)), anterior: totalesGsc(en(semana.anterior.desde, semana.anterior.hasta)) };
      const [a, b] = await Promise.all([
        filas(env, site, pr.p, semana.desde, semana.hasta, ['page']),
        filas(env, site, pr.p, semana.anterior.desde, semana.anterior.hasta, ['page']),
      ]);
      paginas = { actual: a, anterior: b };
    } catch (e) {
      error = `Search Console contestó: ${(e as Error).message}`;
      gsc = null;
    }
  }

  const from = Date.parse(semana.desde + 'T00:00:00Z');
  const ov = await overview({ db: env.DB, site, range: { from, to: from + 7 * DAY, granularity: 'day' }, filters: {}, offset: tzOffset(site.timezone, from) });

  const cambios = await cambiosDelSitio(env, site.id);
  const hace7 = sumar(hoy, -7);
  const medidos: CambioMedido[] = cambios
    .filter((x) => x.resultado && ventanas(x.dia).listoEl > hace7 && ventanas(x.dia).listoEl <= hoy)
    .map((x) => ({ url: x.url, que: x.que, dia: x.dia, resultado: x.resultado!, cambio: x.medicion?.cambio ?? null }));
  if (medidos.length) {
    const google = await actualizaciones(env);
    for (const m of medidos) {
      const v = ventanas(m.dia);
      m.actualizaciones = enVentana(google, v.antes.desde, v.despues.hasta).map((a) => a.nombre);
    }
  }
  const { o } = pr.p && gsc ? await oportunidades(env, site) : { o: null };
  const enMedicion = new Set(cambios.filter((x) => !x.resultado).map((x) => x.url));
  const jugada = o?.acciones.find((a) => a.nivel !== 0 && (!a.pagina || !enMedicion.has(a.pagina))) ?? null;

  return reporteSemanal({
    hoy,
    semana,
    gsc,
    visitas: { actual: ov.current.visitors, anterior: ov.previous.visitors, ingresos: ov.current.revenue / 10 ** ov.decimals, ingresosAnterior: ov.previous.revenue / 10 ** ov.decimals, moneda: site.currency },
    paginas,
    medidos,
    pendientes: cambios.filter((x) => !x.resultado).length,
    jugada,
    error,
  });
}

async function correrPlan(env: Env, site: Site, hoy: string) {
  const { o, error } = await oportunidades(env, site);
  if (!o) throw new Error(`No se puede armar el plan sin Search Console. ${error ?? ''}`.trim());
  const cambios = await cambiosDelSitio(env, site.id);
  const enMedicion = new Set(cambios.filter((x) => !x.resultado).map((x) => x.url));
  const op: Oportunidades = { casiPrimera: o.casiPrimera, ctrBajo: o.ctrBajo, seApagan: o.seApagan, canibalizacion: o.canibalizacion };
  return planDelMes({ hoy, mes: hoy.slice(0, 7), oportunidades: op, enMedicion, dias: o.dias });
}

async function correrCalendario(env: Env, site: Site, hoy: string) {
  const mes = hoy.slice(0, 7);
  // The month's plan: the one saved, or a fresh one (not saved) when there isn't any.
  const guardado = await ultimoDeTipo(env, site.id, 'plan_mes', `${mes}-01`);
  const plan = guardado ? await leerReporte(env, site.id, guardado.id) : await correrPlan(env, site, hoy).catch(() => null);
  const pasos = ((plan?.bloques ?? []) as Array<{ tipo: string; items?: Array<{ titulo?: string; texto?: string }> }>).find((b) => b.tipo === 'pasos')?.items ?? [];
  const jugadas = pasos.map((p) => ({ titulo: p.titulo ?? '', detalle: p.texto }));

  // Articles of the latest SEO plan (estrategia-seo) that aren't published or dropped yet.
  const seo = await ultimoDeTipo(env, site.id, 'plan');
  let articulos: { titulo: string; semana?: string }[] = [];
  if (seo) {
    const rep = await leerReporte(env, site.id, seo.id);
    const hechos = await env.DB.prepare("SELECT n FROM seo_articulos WHERE site_id = ? AND reporte_id = ? AND estado IN ('publicado', 'descartado')")
      .bind(site.id, seo.id)
      .all<{ n: number }>();
    const fuera = new Set(hechos.results.map((x) => x.n));
    articulos = ((rep?.bloques ?? []) as Array<{ tipo: string; items?: Array<{ n?: number; titulo?: string; semana?: string }> }>)
      .filter((b) => b.tipo === 'articulos')
      .flatMap((b) => b.items ?? [])
      .filter((a, i) => !fuera.has(a.n ?? i + 1))
      .slice(0, 8)
      .map((a) => ({ titulo: a.titulo ?? '', semana: a.semana }));
  }
  const mediciones = (await cambiosDelSitio(env, site.id)).filter((x) => !x.resultado).map((x) => ({ url: x.url, dia: ventanas(x.dia).listoEl }));
  // From today: run mid-month, the moves land on days still ahead.
  const eventos = armarCalendario({ mes, jugadas, articulos, mediciones, desde: hoy });
  return calendarioDelMes({ hoy, mes, eventos, planId: guardado?.id ?? null });
}

const tipoDe: Partial<Record<FlujoId, string>> = { reporte_semanal: 'semanal', plan_mes: 'plan_mes', calendario_mes: 'calendario', salud_mes: 'salud', competencia_mes: 'competencia' };

/** This period's report of a flujo, if it was already run. */
async function existente(env: Env, siteId: string, fid: FlujoId, hoy: string) {
  const tipo = tipoDe[fid];
  if (!tipo) return null;
  return env.DB.prepare('SELECT id, titulo FROM seo_reportes WHERE site_id = ? AND tipo = ? AND titulo = ? AND fecha >= ? ORDER BY creado DESC LIMIT 1')
    .bind(siteId, tipo, tituloDelPeriodo(fid, hoy), periodoDesde(fid, hoy))
    .first<{ id: string; titulo: string }>();
}

/** Builds the report of a flujo and saves it. Throws with a message a person can act on. */
export async function correr(env: Env, site: Site, fid: string, quien: string) {
  const f = flujo(fid);
  if (!f) throw new Error(`No existe el flujo «${fid}». Son: ${FLUJOS.map((x) => x.id).join(', ')}`);
  if (f.corre !== 'reporte') throw new Error(`«${f.titulo}» lo hace el agente: copia su prompt desde Flujos`);
  const hoy = hoyUtc();
  // One per period (Gabriel, 3-dic): if this week's or month's report exists, open it; to redo it, delete it first.
  const ya = await existente(env, site.id, f.id, hoy);
  if (ya) return { id: ya.id, tipo: tipoDe[f.id], titulo: ya.titulo, resumen: null, yaExistia: true };
  const r =
    fid === 'reporte_semanal'
      ? await correrSemanal(env, site, hoy)
      : fid === 'plan_mes'
        ? await correrPlan(env, site, hoy)
        : fid === 'salud_mes'
          ? await correrSalud(env, site, hoy)
          : fid === 'competencia_mes'
            ? await correrCompetencia(env, site, hoy)
            : await correrCalendario(env, site, hoy);
  const limpio = validarReporte(r as unknown as Record<string, unknown>);
  const id = await guardarReporte(env, site.id, limpio, quien);
  return { id, tipo: limpio.tipo, titulo: limpio.titulo, resumen: limpio.resumen ?? null, yaExistia: false };
}
