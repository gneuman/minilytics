import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { aiReport } from './ai';
import { prepagar } from './creditos';
import { randomId } from './lib/crypto';
import { leerExport, ventana } from './lib/gsc-ia';
import { DfsError, ajuste, dfsConfigurado, enVivo, guardarAjuste, modelosLlm, type Owner } from './lib/dataforseo';
import { makeCtx } from './stats';
import {
  ESTIMADO_POR_RESPUESTA,
  MAX_PREGUNTAS,
  MAXIMO_POR_RESPUESTA,
  MODELOS,
  MOTORES,
  analizarMencion,
  elegirModelo,
  etiquetar,
  fuentesDe,
  esMotor,
  evaluar,
  leerRespuesta,
  limpiarPreguntas,
  marcasDe,
  paisDe,
  resumir,
  tarea,
  ultimas,
  type FilaRespuesta,
  type Fuente,
  type Motor,
} from './lib/visibilidad-ia';

/**
 * Visibilidad en IA (GRO-1101). The site's buyer questions, what each AI assistant answered, and the
 * summary: named in X of N questions, cited in Y, and the domains cited instead of you.
 */

const ownerDe = (site: Site): Owner => (site.client_id ? `client:${site.client_id}` : 'admin');

export async function preguntasDe(env: Env, siteId: string) {
  const r = await env.DB.prepare('SELECT id, pregunta FROM ia_preguntas WHERE site_id = ? ORDER BY creada, id').bind(siteId).all<{ id: string; pregunta: string }>();
  return r.results ?? [];
}

export async function filasDe(env: Env, siteId: string) {
  const r = await env.DB.prepare(
    'SELECT pregunta_id, motor, fecha, nombrado, citado, fuentes, creada, texto FROM ia_respuestas WHERE site_id = ? ORDER BY creada',
  )
    .bind(siteId)
    .all<FilaRespuesta>();
  return r.results ?? [];
}

/** GET /api/sites/:id/ia: questions, the latest answer of each assistant, and the summary. */
export async function iaEstado(c: Context<AppEnv>) {
  const site = c.get('site');
  const [preguntas, filas, configurado] = await Promise.all([preguntasDe(c.env, site.id), filasDe(c.env, site.id), dfsConfigurado(c.env, ownerDe(site))]);
  const ult = ultimas(filas);
  const marcas = marcasDe(site.domain, site.name);
  const d = site.domain.toLowerCase().replace(/^www\./, '');
  const leer = (f: FilaRespuesta) => {
    const fuentes = fuentesDe(f);
    const m = analizarMencion(f.texto ?? '', marcas);
    const citado = !!f.citado || fuentes.some((x) => x.dominio === d || x.dominio.endsWith('.' + d));
    return { fecha: f.fecha, nombrado: !!f.nombrado || citado, citado, menciona: m.menciona, lugar: m.lugar, frase: m.frase, fuentes: fuentes.map((x) => x.dominio) };
  };
  const semanal = await ajuste(c.env, `ia_semanal_${site.id}`).catch(() => null);
  return c.json({
    dominio: site.domain,
    gsc: site.gsc_property || `sc-domain:${site.domain}`,
    marcas,
    semanal: semanal ? { topeUsd: Number(semanal) } : null,
    motores: MOTORES.map((m) => ({ ...m, modelo: MODELOS[m.id] })),
    configurado,
    estimado: { porRespuesta: ESTIMADO_POR_RESPUESTA, maximoPorRespuesta: MAXIMO_POR_RESPUESTA },
    maxPreguntas: MAX_PREGUNTAS,
    resumen: resumir(
      preguntas.map((p) => p.id),
      filas,
      site.domain,
      marcas,
    ),
    preguntas: preguntas.map((p) => {
      const rs = ult.filter((f) => f.pregunta_id === p.id).map((f) => [f.motor, leer(f)] as const);
      return { ...p, etiqueta: etiquetar(rs.map(([, r]) => r)), respuestas: Object.fromEntries(rs) };
    }),
  });
}

/** PUT /api/sites/:id/ia/preguntas { texto }: one question per line. Keeps the ones that stay (and their history). */
export async function iaGuardarPreguntas(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<{ texto?: string }>().catch(() => ({}) as { texto?: string });
  const nuevas = limpiarPreguntas(String(b.texto ?? ''));
  if (nuevas.length > MAX_PREGUNTAS) return c.json({ error: `Máximo ${MAX_PREGUNTAS} preguntas; pusiste ${nuevas.length}.` }, 400);
  const actuales = await preguntasDe(c.env, site.id);
  const porTexto = new Map(actuales.map((p) => [p.pregunta, p.id]));
  const quedan = new Set(nuevas.filter((p) => porTexto.has(p)).map((p) => porTexto.get(p)!));
  const fuera = actuales.filter((p) => !quedan.has(p.id));
  const ahora = Date.now();
  const stmts = [
    ...fuera.flatMap((p) => [
      c.env.DB.prepare('DELETE FROM ia_respuestas WHERE site_id = ? AND pregunta_id = ?').bind(site.id, p.id),
      c.env.DB.prepare('DELETE FROM ia_preguntas WHERE site_id = ? AND id = ?').bind(site.id, p.id),
    ]),
    ...nuevas
      .filter((p) => !porTexto.has(p))
      .map((p, i) => c.env.DB.prepare('INSERT INTO ia_preguntas (id, site_id, pregunta, creada) VALUES (?, ?, ?, ?)').bind(randomId(10), site.id, p, ahora + i)),
  ];
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true, preguntas: nuevas.length });
}

/** The client's credits don't cover the most an answer may cost: the page shows it as a 402. */
export class SinCreditos extends Error {}

/**
 * Asks one assistant one question (one paid DataForSEO call, capped by the month's budget, prepaid from
 * the client's credits) and keeps the answer. Used by the page, one pair at a time, and by the weekly run.
 */
export async function revisarUna(env: Env, site: Site, p: { id: string; pregunta: string }, motor: Motor) {
  const fecha = new Date().toISOString().slice(0, 10);
  // Prepaid: the maximum leaves the client's credits before asking; what isn't used comes back.
  let pago: Awaited<ReturnType<typeof prepagar>>;
  try {
    pago = await prepagar(env, site, MAXIMO_POR_RESPUESTA, `Visibilidad en IA (${motor})`, `ia:${p.id}:${motor}:${fecha}`);
  } catch (err) {
    throw new SinCreditos((err as Error).message);
  }
  try {
    const modelo = await modeloDe(env, motor, ownerDe(site));
    const r = await enVivo(env, `ai_optimization/${motor}/llm_responses/live`, tarea(motor, p.pregunta, paisDe(site), modelo), {
      quien: 'visibilidad-ia',
      owner: ownerDe(site),
      maximoUsd: MAXIMO_POR_RESPUESTA,
    });
    const leida = leerRespuesta(r.resultado);
    const e = evaluar(leida.texto, leida.fuentes, site.domain, marcasDe(site.domain, site.name));
    await env.DB.prepare(
      'INSERT INTO ia_respuestas (id, site_id, pregunta_id, motor, modelo, fecha, nombrado, citado, texto, fuentes, costo, creada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(randomId(12), site.id, p.id, motor, leida.modelo ?? modelo.model_name, fecha, e.nombrado ? 1 : 0, e.citado ? 1 : 0, leida.texto.slice(0, 8000), JSON.stringify(leida.fuentes.slice(0, 30)), r.costo, Date.now())
      .run();
    await pago.cerrar(r.costo);
    return { pregunta: p.id, motor, fecha, ...e, fuentes: leida.fuentes.map((f) => f.dominio), costo: r.costo };
  } catch (err) {
    await pago.cerrar(0);
    throw err;
  }
}

/** POST /api/sites/:id/ia/revisar { pregunta, motor }: the page calls it once per pair so it can show progress and stop any time. */
export async function iaRevisar(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<{ pregunta?: string; motor?: string }>().catch(() => ({}) as { pregunta?: string; motor?: string });
  const motor = String(b.motor ?? '');
  if (!esMotor(motor)) return c.json({ error: 'Asistente desconocido' }, 400);
  const p = await c.env.DB.prepare('SELECT id, pregunta FROM ia_preguntas WHERE site_id = ? AND id = ?').bind(site.id, String(b.pregunta ?? '')).first<{ id: string; pregunta: string }>();
  if (!p) return c.json({ error: 'No existe esa pregunta' }, 404);
  try {
    return c.json(await revisarUna(c.env, site, p, motor));
  } catch (err) {
    if (err instanceof DfsError) return c.json({ error: err.message }, (err as any).status ?? 502);
    if (err instanceof SinCreditos) return c.json({ error: err.message }, 402);
    throw err;
  }
}

/**
 * The weekly run, OFF unless an admin sets a weekly cap for the site (ajuste ia_semanal_<site id>, USD).
 * Mondays it re-asks every (question, assistant) pair whose latest answer is 6+ days old, oldest first,
 * and stops before the estimate passes the cap. Nothing is spent for a site without a cap.
 */
export function pendientesSemana(preguntas: { id: string }[], ult: { pregunta_id: string; motor: string; creada: number }[], ahora: number, topeUsd: number) {
  const ultima = new Map(ult.map((f) => [`${f.pregunta_id}|${f.motor}`, f.creada]));
  const pares = preguntas
    .flatMap((p) => MOTORES.map((m) => ({ pregunta: p.id, motor: m.id as Motor, creada: ultima.get(`${p.id}|${m.id}`) ?? 0 })))
    .filter((x) => ahora - x.creada >= 6 * 864e5)
    .sort((a, b) => a.creada - b.creada);
  return pares.slice(0, Math.max(0, Math.floor(topeUsd / ESTIMADO_POR_RESPUESTA)));
}

export async function revisarSemana(env: Env) {
  const r = await env.DB.prepare("SELECT k, v FROM ajustes WHERE k LIKE 'ia_semanal_%'").all<{ k: string; v: string }>();
  for (const a of r.results ?? []) {
    const tope = Number(a.v);
    if (!(tope > 0)) continue;
    const site = await env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(a.k.slice('ia_semanal_'.length)).first<Site>();
    if (!site) continue;
    const preguntas = await preguntasDe(env, site.id);
    const porId = new Map(preguntas.map((p) => [p.id, p]));
    let gastado = 0;
    for (const x of pendientesSemana(preguntas, ultimas(await filasDe(env, site.id)), Date.now(), tope)) {
      if (gastado + ESTIMADO_POR_RESPUESTA > tope) break;
      try {
        gastado += (await revisarUna(env, site, porId.get(x.pregunta)!, x.motor)).costo;
      } catch {
        break; // out of credits, budget reached or DataForSEO down: stop this site until next week
      }
    }
  }
}

/** PUT /api/sites/:id/ia/semanal { topeUsd }: turns the weekly run on with that weekly cap; null or 0 turns it off. */
export async function iaSemanal(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<{ topeUsd?: number | null }>().catch(() => ({}) as { topeUsd?: null });
  const tope = Number(b.topeUsd);
  await guardarAjuste(c.env, `ia_semanal_${site.id}`, tope > 0 ? String(Math.min(tope, 50)) : null);
  return c.json({ ok: true, semanal: tope > 0 ? { topeUsd: Math.min(tope, 50) } : null });
}

/**
 * The model to ask with, picked from DataForSEO's free list and kept a week in Ajustes (ia_modelo_<motor>),
 * so a model DataForSEO retires or that can't search the web doesn't break the check.
 */
async function modeloDe(env: Env, motor: Motor, owner: Owner): Promise<{ model_name: string; reasoning: boolean }> {
  const clave = `ia_modelo_${motor}`;
  const guardado = await ajuste(env, clave).catch(() => null);
  if (guardado) {
    try {
      const g = JSON.parse(guardado);
      if (g?.model_name && Date.now() - Number(g.t) < 7 * 864e5) return { model_name: g.model_name, reasoning: !!g.reasoning };
    } catch {}
  }
  const elegido = elegirModelo(motor, await modelosLlm(env, motor, owner));
  if (!elegido) throw new DfsError(`DataForSEO no tiene un modelo de ${motor} que busque en la web`, 502);
  await guardarAjuste(env, clave, JSON.stringify({ model_name: elegido.model_name, reasoning: elegido.reasoning, t: Date.now() }));
  return elegido;
}

/** GET /api/sites/:id/ia/respuesta?pregunta=&motor= — the full latest answer, to read what the assistant said. */
export async function iaRespuesta(c: Context<AppEnv>) {
  const site = c.get('site');
  const motor = String(c.req.query('motor') ?? '') as Motor;
  const r = await c.env.DB.prepare(
    `SELECT r.motor, r.modelo, r.fecha, r.nombrado, r.citado, r.texto, r.fuentes, p.pregunta FROM ia_respuestas r JOIN ia_preguntas p ON p.id = r.pregunta_id
     WHERE r.site_id = ? AND r.pregunta_id = ? AND r.motor = ? ORDER BY r.creada DESC LIMIT 1`,
  )
    .bind(site.id, String(c.req.query('pregunta') ?? ''), motor)
    .first<Record<string, any>>();
  if (!r) return c.json({ error: 'Aún no hay respuesta' }, 404);
  return c.json({ ...r, nombrado: !!r.nombrado, citado: !!r.citado, fuentes: JSON.parse(r.fuentes ?? '[]') });
}

/** GET /api/sites/:id/ia/trafico — visits that arrive from AI assistants (same report as /api/v1/read/ai). */
export const iaTrafico = async (c: Context<AppEnv>) => c.json(await aiReport(makeCtx(c)));

/** GET /api/sites/:id/ia/google — Google AI Overviews + AI Mode from the imported Search Console report. */
export async function iaGoogle(c: Context<AppEnv>) {
  const site = c.get('site');
  const [d, p] = await Promise.all([
    c.env.DB.prepare('SELECT fecha, clics, impresiones FROM gsc_ia_diario WHERE site_id = ? ORDER BY fecha').bind(site.id).all<{ fecha: string; clics: number; impresiones: number }>(),
    c.env.DB.prepare('SELECT pagina, clics, impresiones, desde, hasta, importado FROM gsc_ia_paginas WHERE site_id = ? ORDER BY clics DESC, impresiones DESC LIMIT 50')
      .bind(site.id)
      .all<{ pagina: string; clics: number; impresiones: number; desde: string | null; hasta: string | null; importado: number }>(),
  ]);
  const diario = d.results ?? [];
  const paginas = p.results ?? [];
  return c.json({
    gsc: site.gsc_property || `sc-domain:${site.domain}`,
    diario: diario.slice(-120),
    ventana: ventana(diario),
    paginas: paginas.map(({ pagina, clics, impresiones }) => ({ pagina, clics, impresiones })),
    periodoPaginas: paginas[0] ? { desde: paginas[0].desde, hasta: paginas[0].hasta } : null,
    importado: paginas[0]?.importado ?? null,
  });
}

/** POST /api/sites/:id/ia/google { archivos: [{ nombre, texto }] } — the CSVs of Search Console's Generative AI export. */
export async function iaGoogleImportar(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<{ archivos?: { nombre?: string; texto?: string }[] }>().catch(() => ({}) as { archivos?: undefined });
  const archivos = (b.archivos ?? []).slice(0, 10).map((a) => ({ nombre: String(a.nombre ?? '').slice(0, 100), texto: String(a.texto ?? '').slice(0, 2_000_000) }));
  const e = leerExport(archivos);
  if (!e.diario.length && !e.paginas.length)
    return c.json({ error: 'No encontré fechas ni páginas con clics o impresiones. Sube el export del reporte «IA generativa» de Search Console (CSV).' }, 400);
  const ahora = Date.now();
  const stmts = e.diario.map((x) =>
    c.env.DB.prepare('INSERT OR REPLACE INTO gsc_ia_diario (site_id, fecha, clics, impresiones) VALUES (?, ?, ?, ?)').bind(site.id, x.fecha, x.clics, x.impresiones),
  );
  if (e.paginas.length) {
    stmts.push(c.env.DB.prepare('DELETE FROM gsc_ia_paginas WHERE site_id = ?').bind(site.id));
    for (const x of e.paginas.slice(0, 1000))
      stmts.push(
        c.env.DB.prepare('INSERT OR REPLACE INTO gsc_ia_paginas (site_id, pagina, clics, impresiones, desde, hasta, importado) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(
          site.id,
          x.pagina,
          x.clics,
          x.impresiones,
          e.desde,
          e.hasta,
          ahora,
        ),
      );
  }
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, dias: e.diario.length, paginas: e.paginas.length, desde: e.desde, hasta: e.hasta, leidos: e.leidos, ignorados: e.ignorados });
}
