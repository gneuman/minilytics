/**
 * Cerebro de marketing por sitio (GRO-1447). Cada sitio nace con el suyo, vacío: el día 0 su primer paso es la
 * meta. Cinco cajones:
 *
 *   1. Lo que es verdad: la meta del negocio de Timón (seo_contexto). No se repite aquí.
 *   2. La meta: un número y una fecha (cerebro_metas). Solo el dueño la pone: se guarda con quién la aprobó.
 *   3. La memoria: el cuaderno de pruebas (se escribe ANTES de que algo salga), las ideas y lo aprendido.
 *   4. El juez: lib/juez.ts, el mismo programa que juez.py. Es código, no IA.
 *   5. Los números: los que Minilytics ya cuenta (visitantes, meta:<nombre>) y los de fuera (cerebro_numeros).
 *
 * Rutas (llave del sitio, o la de agentes con x-sitio; cada llave solo ve su sitio):
 *   GET  /api/v1/cerebro                 Empieza aquí: el paso que toca, meta, prueba en curso, ideas, veredictos.
 *   PUT  /api/v1/cerebro/metas           {metas, aprobada_por}: reemplaza las metas.
 *   POST /api/v1/cerebro/pruebas         Anota una prueba antes de que salga.
 *   POST /api/v1/cerebro/ideas           Suma una idea.
 *   PUT  /api/v1/cerebro/aprendido       {texto}
 *   GET|PUT /api/v1/cerebro/semanas/:lunes   La página de la semana.
 *   POST /api/v1/cerebro/numeros         {filas: [{fecha, numero, valor, fuente}], corregir?}
 *   GET  /api/v1/cerebro/juez            Los veredictos al día (?hoy=AAAA-MM-DD, ?picos=1).
 *   GET  /api/v1/cerebro/exportar        El cerebro entero en el JSON instalable.
 *   PUT  /api/v1/cerebro/importar        Instala ese JSON (onboarding y la copia diaria desde gnb-meta).
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { tzOffset } from './lib/time';
import { sinBotsSql } from './lib/bots-probables';
import { esDia, HISTORIA, picos, sumarDias, veredictos, type Meta, type Numeros, type Prueba, type Serie } from './lib/juez';

const DIA_MS = 86_400_000;
/** Números que cuenta Minilytics solo; no se pueden subir a mano. */
export const AUTOMATICOS = 'visitantes, o meta:<nombre de la meta del sitio> (ej. meta:click_diagnostico)';
const esAutomatico = (n: string) => n === 'visitantes' || n.startsWith('meta:');
const RE_NUMERO = /^[a-z0-9_:.-]{1,60}$/;
const ESTADOS_IDEA = ['nueva', 'aprobada', 'probada', 'descartada'];

export class CerebroError extends Error {
  constructor(msg: string, readonly status = 400) {
    super(msg);
  }
}

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const quienDe = (c: Context<AppEnv>, b?: { quien?: unknown }) => texto(b?.quien, 60) || (c.req.header('x-quien') || 'api').slice(0, 40);

/** Hoy en la zona del sitio. */
export const hoyDe = (site: Site, ahora = Date.now()) => new Date(ahora + tzOffset(site.timezone, ahora)).toISOString().slice(0, 10);

// ---------- lectura ----------

interface FilaMeta { meta: string; numero: string; cuenta: string | null; inicio: number | null; objetivo: number; fecha: string; quien: string; actualizado: number }
interface FilaPrueba { id: string; fecha: string; que: string; por_que: string | null; numero: string; espera: string; dias: number; quien: string | null; meta: string | null }
interface FilaIdea { id: string; fecha: string; idea: string; trabajo: string | null; por_que: string | null; quien: string | null; estado: string; meta: string | null }

export async function leerCerebro(env: Env, siteId: string) {
  const [metas, pruebas, ideas, textos] = await Promise.all([
    env.DB.prepare('SELECT meta, numero, cuenta, inicio, objetivo, fecha, quien, actualizado FROM cerebro_metas WHERE site_id = ? ORDER BY orden').bind(siteId).all<FilaMeta>(),
    env.DB.prepare('SELECT id, fecha, que, por_que, numero, espera, dias, quien, meta FROM cerebro_pruebas WHERE site_id = ? ORDER BY fecha, creado').bind(siteId).all<FilaPrueba>(),
    env.DB.prepare('SELECT id, fecha, idea, trabajo, por_que, quien, estado, meta FROM cerebro_ideas WHERE site_id = ? ORDER BY fecha, id').bind(siteId).all<FilaIdea>(),
    env.DB.prepare("SELECT tipo, clave, texto, quien, actualizado FROM cerebro_textos WHERE site_id = ? AND (tipo = 'aprendido' OR tipo = 'semana') ORDER BY clave")
      .bind(siteId)
      .all<{ tipo: string; clave: string; texto: string; quien: string | null; actualizado: number }>(),
  ]);
  const t = textos.results ?? [];
  return {
    metas: metas.results ?? [],
    pruebas: pruebas.results ?? [],
    ideas: ideas.results ?? [],
    aprendido: t.find((x) => x.tipo === 'aprendido')?.texto ?? null,
    semanas: t.filter((x) => x.tipo === 'semana').map((x) => ({ fecha: x.clave, texto: x.texto, quien: x.quien, actualizado: x.actualizado })),
  };
}

/**
 * Las series que el juez necesita: las de fuera (cerebro_numeros) y las que cuenta Minilytics. Las de Minilytics
 * empiezan el primer día con datos (antes no se sabe) y terminan ayer (hoy va a medias); en medio, un día sin
 * visitas sí es cero.
 */
export async function numerosPara(env: Env, site: Site, nombres: Set<string>, hoy: string): Promise<Numeros> {
  const out: Numeros = new Map();
  const desde = sumarDias(hoy, -(HISTORIA + 120));
  const externos = [...nombres].filter((n) => !esAutomatico(n));
  if (externos.length) {
    const r = await env.DB.prepare(
      `SELECT fecha, numero, valor FROM cerebro_numeros WHERE site_id = ? AND fecha >= ? AND numero IN (${externos.map(() => '?').join(',')})`,
    )
      .bind(site.id, desde, ...externos)
      .all<{ fecha: string; numero: string; valor: number }>();
    for (const f of r.results ?? []) {
      if (!out.has(f.numero)) out.set(f.numero, new Map());
      out.get(f.numero)!.set(f.fecha, Number(f.valor));
    }
  }
  const off = tzOffset(site.timezone);
  const desdeTs = Date.parse(desde + 'T00:00:00Z') - off;
  const ayer = sumarDias(hoy, -1);
  const rellenar = (filas: { d: number; n: number }[]): Serie => {
    const s: Serie = new Map();
    if (!filas.length) return s;
    const por = new Map(filas.map((f) => [new Date(f.d * DIA_MS).toISOString().slice(0, 10), Number(f.n)]));
    const primero = [...por.keys()].sort()[0];
    for (let d = primero; d <= ayer; d = sumarDias(d, 1)) s.set(d, por.get(d) ?? 0);
    return s;
  };
  if (nombres.has('visitantes')) {
    const r = await env.DB.prepare(
      `SELECT CAST((s.started_at + ?) / ${DIA_MS} AS INTEGER) AS d, COUNT(DISTINCT s.visitor_id) AS n FROM sessions s
       WHERE s.site_id = ? AND s.started_at >= ? AND ${sinBotsSql()} GROUP BY d`,
    )
      .bind(off, site.id, desdeTs)
      .all<{ d: number; n: number }>();
    out.set('visitantes', rellenar(r.results ?? []));
  }
  for (const n of nombres) {
    if (!n.startsWith('meta:')) continue;
    const r = await env.DB.prepare(
      `SELECT CAST((ts + ?) / ${DIA_MS} AS INTEGER) AS d, COUNT(*) AS n FROM events WHERE site_id = ? AND type = 'goal' AND name = ? AND ts >= ? GROUP BY d`,
    )
      .bind(off, site.id, n.slice(5), desdeTs)
      .all<{ d: number; n: number }>();
    out.set(n, rellenar(r.results ?? []));
  }
  return out;
}

const comoPrueba = (p: FilaPrueba): Prueba => ({ id: p.id, fecha: p.fecha, que: p.que, numero: p.numero, espera: p.espera, dias: Number(p.dias) });
const comoMeta = (m: FilaMeta): Meta => ({ meta: m.meta, numero: m.numero, cuenta: m.cuenta, inicio: m.inicio, objetivo: m.objetivo, fecha: m.fecha });

export async function juezDe(env: Env, site: Site, hoy: string, conPicos = false) {
  const c = await leerCerebro(env, site.id);
  const nombres = new Set([...c.pruebas.map((p) => p.numero), ...c.metas.map((m) => m.numero)]);
  const numeros = await numerosPara(env, site, nombres, hoy);
  const v = veredictos(numeros, c.pruebas.map(comoPrueba), c.metas.map(comoMeta), hoy);
  return { cerebro: c, numeros, veredictos: conPicos ? { ...v, picos: picos(numeros, hoy) } : v };
}

/** El lunes de la semana de un día. */
export const lunesDe = (dia: string) => sumarDias(dia, -((new Date(dia + 'T00:00:00Z').getUTCDay() + 6) % 7));

/** El paso que toca, en orden. Cada uno dice quién lo hace: el agente o una persona (el dueño decide). */
export function siguientePaso(a: {
  contexto: boolean;
  metas: FilaMeta[];
  numeros: Numeros;
  pruebas: FilaPrueba[];
  ideas: FilaIdea[];
  semanas: { fecha: string }[];
  hoy: string;
}) {
  if (!a.contexto) {
    return { paso: 'verdad', quien: 'agente', que: 'Escribe lo que es verdad del negocio (qué vende, a quién, sus palabras, pruebas) con seo_save_context. Lo que solo decide el dueño, con su sí.' };
  }
  if (!a.metas.length) {
    return { paso: 'meta', quien: 'persona', que: 'Pide al dueño UNA meta: un número y una fecha (ej. 12 reuniones de venta cada 28 días al 2027-01-26). Solo el dueño la pone; guárdala con cerebro_set_goal y su nombre en aprobada_por.' };
  }
  const sinNumeros = a.metas.filter((m) => !(a.numeros.get(m.numero)?.size));
  if (sinNumeros.length) {
    return {
      paso: 'numeros',
      quien: 'agente',
      que: `La meta «${sinNumeros[0].meta}» se mide con «${sinNumeros[0].numero}» y todavía no hay números. Conéctalo: si es de fuera, súbelo por día con cerebro_add_numbers (nunca un cero por un día que no se sabe); si vive en el sitio, usa ${AUTOMATICOS}.`,
    };
  }
  const enCurso = a.pruebas.filter((p) => sumarDias(p.fecha, Number(p.dias) - 1) >= a.hoy);
  if (!enCurso.length) {
    return {
      paso: 'prueba',
      quien: 'agente',
      que: 'No hay prueba en curso. Escoge UNA (la meta más atrasada → lo que el dueño ya aprobó y no salió → las ideas que se parecen a lo aprendido) y anótala con cerebro_log_test ANTES de que salga. Si necesita gastar, publicar o tocar el sitio de un cliente, primero su sí.',
    };
  }
  const lunes = lunesDe(a.hoy);
  if (!a.semanas.some((s) => s.fecha === lunes)) {
    return { paso: 'semana', quien: 'agente', que: `Falta la página de la semana del ${lunes}: números, juez, la prueba de la semana, lo que no se sabe y lo que espera un sí. Guárdala con cerebro_save_week.` };
  }
  return { paso: 'trabajar', quien: 'agente', que: `Trabaja en la prueba en curso: «${enCurso[0].que}». Ideas nuevas van a cerebro_add_idea, no a otra prueba.` };
}

export async function resumen(env: Env, site: Site, hoy = hoyDe(site)) {
  const [{ cerebro, numeros, veredictos: v }, ctx] = await Promise.all([
    juezDe(env, site, hoy),
    env.DB.prepare('SELECT actualizado FROM seo_contexto WHERE site_id = ? ORDER BY actualizado DESC LIMIT 1').bind(site.id).first<{ actualizado: number }>(),
  ]);
  const siguiente = siguientePaso({ contexto: !!ctx, metas: cerebro.metas, numeros, pruebas: cerebro.pruebas, ideas: cerebro.ideas, semanas: cerebro.semanas, hoy });
  const enCurso = cerebro.pruebas.filter((p) => sumarDias(p.fecha, Number(p.dias) - 1) >= hoy);
  const ultima = cerebro.semanas[cerebro.semanas.length - 1] ?? null;
  return {
    sitio: site.domain,
    hoy,
    siguiente,
    metas: cerebro.metas,
    pruebas_en_curso: enCurso,
    ideas_abiertas: cerebro.ideas.filter((i) => i.estado === 'nueva' || i.estado === 'aprobada').slice(-10),
    aprendido: cerebro.aprendido,
    ultima_semana: ultima ? { fecha: ultima.fecha, texto: ultima.texto.slice(0, 6000) } : null,
    numeros: [...numeros].map(([n, s]) => {
      const dias = [...s.keys()].sort();
      return { numero: n, desde: dias[0] ?? null, hasta: dias[dias.length - 1] ?? null, dias: dias.length };
    }),
    veredictos: { metas: v.metas, pruebas: v.pruebas, cortadas: v.cortadas },
    cuantas: { pruebas: cerebro.pruebas.length, ideas: cerebro.ideas.length, semanas: cerebro.semanas.length },
  };
}

// ---------- escritura (validación pura, para el importador y para cada ruta) ----------

export function validarMeta(m: any, i = 0): Omit<FilaMeta, 'quien' | 'actualizado'> {
  const meta = texto(m?.meta, 200);
  const numero = texto(m?.numero, 60);
  const objetivo = Number(m?.objetivo);
  const fecha = texto(m?.fecha, 10);
  if (!meta) throw new CerebroError(`meta ${i + 1}: falta «meta», en palabras del dueño.`);
  if (!RE_NUMERO.test(numero)) throw new CerebroError(`meta ${i + 1}: «numero» es el nombre del número que la mide (minúsculas, sin espacios), ej. reuniones_diagnostico o ${AUTOMATICOS}.`);
  if (m?.objetivo === '' || m?.objetivo == null || !Number.isFinite(objetivo)) throw new CerebroError(`meta ${i + 1}: falta el objetivo (un número).`);
  if (!esDia(fecha)) throw new CerebroError(`meta ${i + 1}: la fecha va así: 2027-01-26.`);
  const cuenta = m?.cuenta == null || m.cuenta === '' ? null : String(m.cuenta).trim();
  if (cuenta !== null && !/^\d{1,3}$/.test(cuenta) && cuenta !== 'ultimo') throw new CerebroError(`meta ${i + 1}: «cuenta» son los días que se suman (ej. 28) o vacío para el último valor.`);
  const inicio = m?.inicio === '' || m?.inicio == null ? null : Number(m.inicio);
  if (inicio !== null && !Number.isFinite(inicio)) throw new CerebroError(`meta ${i + 1}: «inicio» es un número o vacío.`);
  return { meta, numero, cuenta: cuenta === 'ultimo' ? null : cuenta, inicio, objetivo, fecha };
}

export function validarPrueba(p: any): Omit<FilaPrueba, 'id'> & { id?: string } {
  const que = texto(p?.que, 500);
  const numero = texto(p?.numero, 60);
  const espera = texto(p?.espera, 10).toLowerCase();
  const dias = Number(p?.dias);
  const fecha = texto(p?.fecha, 10);
  if (!que) throw new CerebroError('Falta «que»: qué se va a probar, en una frase.');
  if (!esDia(fecha)) throw new CerebroError('La fecha (el día que sale) va así: 2027-01-15.');
  if (!RE_NUMERO.test(numero)) throw new CerebroError(`«numero»: qué número debe mover (ej. contactos_nuevos, ${AUTOMATICOS}).`);
  if (espera !== 'sube' && espera !== 'baja') throw new CerebroError('«espera» tiene que ser sube o baja.');
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw new CerebroError('«dias»: cuántos días se vigila, de 1 a 365.');
  const id = p?.id == null || p.id === '' ? undefined : texto(String(p.id), 40);
  return { id, fecha, que, por_que: texto(p?.por_que, 1000) || null, numero, espera, dias, quien: texto(p?.quien, 60) || null, meta: texto(p?.meta, 60) || null };
}

export function validarIdea(x: any, hoy: string): Omit<FilaIdea, 'id' | 'estado'> & { id?: string; estado: string | null } {
  const idea = texto(x?.idea, 1000);
  const id = x?.id == null || x.id === '' ? undefined : texto(String(x.id), 40);
  if (!idea && !id) throw new CerebroError('Falta «idea».');
  const estado = texto(x?.estado, 20) || null;
  if (estado && !ESTADOS_IDEA.includes(estado)) throw new CerebroError(`«estado» es uno de: ${ESTADOS_IDEA.join(', ')}.`);
  const fecha = esDia(x?.fecha) ? x.fecha : hoy;
  return { id, fecha, idea, trabajo: texto(x?.trabajo, 20) || null, por_que: texto(x?.por_que, 1000) || null, quien: texto(x?.quien, 60) || null, estado, meta: texto(x?.meta, 60) || null };
}

export function validarNumero(f: any, i = 0) {
  const fecha = texto(f?.fecha, 10);
  const numero = texto(f?.numero, 60);
  const valor = typeof f?.valor === 'string' ? Number(f.valor.replace(/,/g, '')) : Number(f?.valor);
  if (!esDia(fecha)) throw new CerebroError(`fila ${i + 1}: la fecha va así: 2027-01-15.`);
  if (!RE_NUMERO.test(numero)) throw new CerebroError(`fila ${i + 1}: «numero» en minúsculas y sin espacios.`);
  if (esAutomatico(numero)) throw new CerebroError(`fila ${i + 1}: «${numero}» lo cuenta Minilytics solo; no se sube.`);
  if (f?.valor === '' || f?.valor == null || !Number.isFinite(valor)) throw new CerebroError(`fila ${i + 1}: sin valor no se guarda. Un día que no se sabe se deja fuera, nunca en cero.`);
  return { fecha, numero, valor, fuente: texto(f?.fuente, 60) || null };
}

async function siguienteId(env: Env, tabla: 'cerebro_pruebas' | 'cerebro_ideas', siteId: string) {
  const r = await env.DB.prepare(`SELECT id FROM ${tabla} WHERE site_id = ?`).bind(siteId).all<{ id: string }>();
  const max = Math.max(0, ...(r.results ?? []).map((x) => Number(x.id)).filter((n) => Number.isInteger(n)));
  return String(max + 1);
}

export async function guardarMetas(env: Env, siteId: string, metas: unknown, aprobadaPor: string) {
  if (!Array.isArray(metas) || metas.length < 1 || metas.length > 5) throw new CerebroError('«metas» es una lista de 1 a 5 metas.');
  if (!aprobadaPor) throw new CerebroError('La meta solo la pone el dueño: manda «aprobada_por» con su nombre. Si no la ha dicho, pregúntale antes; no la inventes.');
  const filas = metas.map((m, i) => validarMeta(m, i));
  const ahora = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM cerebro_metas WHERE site_id = ?').bind(siteId),
    ...filas.map((m, i) =>
      env.DB.prepare('INSERT INTO cerebro_metas (site_id, orden, meta, numero, cuenta, inicio, objetivo, fecha, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(siteId, i, m.meta, m.numero, m.cuenta, m.inicio, m.objetivo, m.fecha, aprobadaPor.slice(0, 60), ahora),
    ),
  ]);
  return filas.length;
}

export async function anotarPrueba(env: Env, siteId: string, p: ReturnType<typeof validarPrueba>, quien: string) {
  const id = p.id ?? (await siguienteId(env, 'cerebro_pruebas', siteId));
  const ya = await env.DB.prepare('SELECT id FROM cerebro_pruebas WHERE site_id = ? AND id = ?').bind(siteId, id).first();
  if (ya) throw new CerebroError(`La prueba ${id} ya está en el cuaderno. El cuaderno no se reescribe: anota otra.`, 409);
  await env.DB.prepare('INSERT INTO cerebro_pruebas (site_id, id, fecha, que, por_que, numero, espera, dias, quien, meta, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(siteId, id, p.fecha, p.que, p.por_que, p.numero, p.espera, p.dias, p.quien ?? quien, p.meta, Date.now())
    .run();
  return id;
}

/** Una idea nueva, o con `id` de una que ya existe: cambia solo lo que se manda (texto, estado). */
export async function sumarIdea(env: Env, siteId: string, x: ReturnType<typeof validarIdea>, quien: string) {
  if (x.id) {
    const ya = await env.DB.prepare('SELECT idea, estado FROM cerebro_ideas WHERE site_id = ? AND id = ?').bind(siteId, x.id).first<{ idea: string; estado: string }>();
    if (ya) {
      await env.DB.prepare('UPDATE cerebro_ideas SET idea = ?, estado = ? WHERE site_id = ? AND id = ?')
        .bind(x.idea || ya.idea, x.estado ?? ya.estado, siteId, x.id)
        .run();
      return x.id;
    }
    if (!x.idea) throw new CerebroError(`No hay idea ${x.id}. Para una nueva, manda «idea».`, 404);
  }
  const id = x.id ?? (await siguienteId(env, 'cerebro_ideas', siteId));
  await env.DB.prepare('INSERT INTO cerebro_ideas (site_id, id, fecha, idea, trabajo, por_que, quien, estado, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(siteId, id, x.fecha, x.idea, x.trabajo, x.por_que, x.quien ?? quien, x.estado ?? 'nueva', x.meta)
    .run();
  return id;
}

export async function guardarTexto(env: Env, siteId: string, tipo: 'aprendido' | 'semana', clave: string, t: string, quien: string) {
  if (t.length < 10) throw new CerebroError('«texto» está vacío.');
  if (t.length > 30000) throw new CerebroError('«texto» es muy largo (máximo 30,000 caracteres): se lee en cada trabajo, que sea corto.');
  await env.DB.prepare(
    'INSERT INTO cerebro_textos (site_id, tipo, clave, texto, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (site_id, tipo, clave) DO UPDATE SET texto = excluded.texto, quien = excluded.quien, actualizado = excluded.actualizado',
  )
    .bind(siteId, tipo, clave, t, quien, Date.now())
    .run();
}

/** Sube números por día. Un día que ya tiene otro valor no se pisa sin `corregir` (como el juez de Python). */
/** Valida una lista de números sin escribir: cada fila y que ningún día venga dos veces con distinto valor. */
export function validarNumeros(filas: unknown[]) {
  const ok = filas.map((f, i) => validarNumero(f, i));
  const vistos = new Map<string, number>();
  for (const f of ok) {
    const k = `${f.numero}|${f.fecha}`;
    if (vistos.has(k) && vistos.get(k) !== f.valor) throw new CerebroError(`${f.numero} del ${f.fecha} viene dos veces con distinto valor. Deja solo el correcto.`);
    vistos.set(k, f.valor);
  }
  return ok;
}

const SQL_NUMERO = 'INSERT INTO cerebro_numeros (site_id, fecha, numero, valor, fuente) VALUES (?, ?, ?, ?, ?) ON CONFLICT (site_id, numero, fecha) DO UPDATE SET valor = excluded.valor, fuente = excluded.fuente';

export async function subirNumeros(env: Env, siteId: string, filas: unknown, corregir: boolean) {
  if (!Array.isArray(filas) || !filas.length || filas.length > 2000) throw new CerebroError('«filas» es una lista de 1 a 2,000 días.');
  const ok = validarNumeros(filas);
  if (!corregir) {
    const nums = [...new Set(ok.map((f) => f.numero))];
    const r = await env.DB.prepare(`SELECT fecha, numero, valor FROM cerebro_numeros WHERE site_id = ? AND numero IN (${nums.map(() => '?').join(',')})`)
      .bind(siteId, ...nums)
      .all<{ fecha: string; numero: string; valor: number }>();
    const antes = new Map((r.results ?? []).map((x) => [`${x.numero}|${x.fecha}`, Number(x.valor)]));
    const choque = ok.find((f) => antes.has(`${f.numero}|${f.fecha}`) && antes.get(`${f.numero}|${f.fecha}`) !== f.valor);
    if (choque) {
      throw new CerebroError(`${choque.numero} del ${choque.fecha} ya dice ${antes.get(`${choque.numero}|${choque.fecha}`)} y ahora llega ${choque.valor}. Si el nuevo es el correcto, manda corregir: true.`, 409);
    }
  }
  for (let i = 0; i < ok.length; i += 100) {
    await env.DB.batch(ok.slice(i, i + 100).map((f) => env.DB.prepare(SQL_NUMERO).bind(siteId, f.fecha, f.numero, f.valor, f.fuente)));
  }
  return ok.length;
}

// ---------- el JSON instalable ----------

export const FORMATO = 1;

export async function exportar(env: Env, site: Site) {
  const c = await leerCerebro(env, site.id);
  const [ctx, nums] = await Promise.all([
    env.DB.prepare('SELECT texto FROM seo_contexto WHERE site_id = ? ORDER BY actualizado DESC LIMIT 1').bind(site.id).first<{ texto: string }>(),
    env.DB.prepare('SELECT fecha, numero, valor, fuente FROM cerebro_numeros WHERE site_id = ? ORDER BY numero, fecha').bind(site.id).all(),
  ]);
  return {
    cerebro: FORMATO,
    sitio: site.domain,
    exportado: new Date().toISOString(),
    verdad: ctx?.texto ?? null,
    metas: c.metas.map(({ actualizado: _a, ...m }) => m),
    pruebas: c.pruebas,
    ideas: c.ideas,
    aprendido: c.aprendido,
    semanas: c.semanas.map(({ fecha, texto: t }) => ({ fecha, texto: t })),
    numeros: nums.results ?? [],
  };
}

/**
 * Instala un cerebro entero. Lo que trae, reemplaza (metas, pruebas, ideas, lo aprendido); las semanas y los
 * números se suman y corrigen día por día. Lo que no trae, no se toca. Todo se valida antes de escribir nada.
 */
export async function importar(env: Env, site: Site, j: any, quien: string) {
  if (!j || typeof j !== 'object' || Number(j.cerebro) !== FORMATO) throw new CerebroError(`No es un cerebro instalable: falta "cerebro": ${FORMATO}.`);
  const hoy = hoyDe(site);
  // Una lista vacía de metas es «no trae metas»: nunca borra la que hay.
  const metas = Array.isArray(j.metas) && j.metas.length ? j.metas.map((m: any, i: number) => validarMeta(m, i)) : null;
  if (metas && metas.length > 5) throw new CerebroError('Máximo 5 metas.');
  const aprobo = (i: number) => texto(j.metas[i]?.quien, 60) || texto(j.aprobada_por, 60);
  if (metas && metas.some((_m: unknown, i: number) => !aprobo(i))) {
    throw new CerebroError('Las metas solo las pone el dueño: manda «aprobada_por» (o «quien» en cada meta).');
  }
  const pruebas = Array.isArray(j.pruebas) ? j.pruebas.map(validarPrueba) : null;
  const ideas = Array.isArray(j.ideas) ? j.ideas.map((x: any) => validarIdea(x, hoy)) : null;
  const semanas = Array.isArray(j.semanas) ? j.semanas : [];
  for (const s of semanas) {
    if (!esDia(s?.fecha) || typeof s?.texto !== 'string') throw new CerebroError('Cada semana trae {fecha: AAAA-MM-DD, texto}.');
    if (lunesDe(s.fecha) !== s.fecha) throw new CerebroError(`La semana ${s.fecha} no es lunes; esa semana es la del ${lunesDe(s.fecha)}.`);
  }
  const numeros = Array.isArray(j.numeros) && j.numeros.length ? validarNumeros(j.numeros) : [];
  if (pruebas) {
    pruebas.forEach((p: any, i: number) => (p.id = p.id ?? String(i + 1)));
    const ids = pruebas.map((p: any) => p.id);
    if (new Set(ids).size !== ids.length) throw new CerebroError('Dos pruebas traen el mismo id.');
  }
  if (ideas) ideas.forEach((x: any, i: number) => (x.id = x.id ?? String(i + 1)));
  const verdad = texto(j.verdad, 20000);

  const ahora = Date.now();
  const q: D1PreparedStatement[] = [];
  if (metas) {
    q.push(env.DB.prepare('DELETE FROM cerebro_metas WHERE site_id = ?').bind(site.id));
    metas.forEach((m: any, i: number) =>
      q.push(
        env.DB.prepare('INSERT INTO cerebro_metas (site_id, orden, meta, numero, cuenta, inicio, objetivo, fecha, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(site.id, i, m.meta, m.numero, m.cuenta, m.inicio, m.objetivo, m.fecha, aprobo(i), ahora),
      ),
    );
  }
  if (pruebas) {
    q.push(env.DB.prepare('DELETE FROM cerebro_pruebas WHERE site_id = ?').bind(site.id));
    for (const p of pruebas) {
      q.push(
        env.DB.prepare('INSERT INTO cerebro_pruebas (site_id, id, fecha, que, por_que, numero, espera, dias, quien, meta, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(site.id, p.id, p.fecha, p.que, p.por_que, p.numero, p.espera, p.dias, p.quien ?? quien, p.meta, ahora),
      );
    }
  }
  if (ideas) {
    q.push(env.DB.prepare('DELETE FROM cerebro_ideas WHERE site_id = ?').bind(site.id));
    for (const x of ideas) {
      q.push(
        env.DB.prepare('INSERT INTO cerebro_ideas (site_id, id, fecha, idea, trabajo, por_que, quien, estado, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(site.id, x.id, x.fecha, x.idea, x.trabajo, x.por_que, x.quien ?? quien, x.estado ?? 'nueva', x.meta),
      );
    }
  }
  const upTexto = 'INSERT INTO cerebro_textos (site_id, tipo, clave, texto, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (site_id, tipo, clave) DO UPDATE SET texto = excluded.texto, quien = excluded.quien, actualizado = excluded.actualizado';
  if (typeof j.aprendido === 'string' && j.aprendido.trim()) q.push(env.DB.prepare(upTexto).bind(site.id, 'aprendido', '', j.aprendido.trim().slice(0, 30000), quien, ahora));
  for (const s of semanas) q.push(env.DB.prepare(upTexto).bind(site.id, 'semana', s.fecha, s.texto.slice(0, 30000), quien, ahora));
  if (verdad.length >= 40) {
    const actual = await env.DB.prepare('SELECT texto FROM seo_contexto WHERE site_id = ? ORDER BY actualizado DESC LIMIT 1').bind(site.id).first<{ texto: string }>();
    if (actual?.texto !== verdad) q.push(env.DB.prepare('INSERT INTO seo_contexto (site_id, actualizado, texto, quien) VALUES (?, ?, ?, ?)').bind(site.id, ahora, verdad, quien));
  }
  // Todo ya se validó: ahora se escribe. Los números van por tandas, sin tope (la historia crece un día a la vez).
  if (q.length) await env.DB.batch(q);
  for (let i = 0; i < numeros.length; i += 100) {
    await env.DB.batch(numeros.slice(i, i + 100).map((f) => env.DB.prepare(SQL_NUMERO).bind(site.id, f.fecha, f.numero, f.valor, f.fuente)));
  }
  const n = numeros.length;
  return { metas: metas?.length ?? null, pruebas: pruebas?.length ?? null, ideas: ideas?.length ?? null, semanas: semanas.length, numeros: n, verdad: verdad.length >= 40 };
}

// ---------- rutas ----------

async function responder(c: Context<AppEnv>, fn: () => Promise<unknown>, ok = 200) {
  try {
    return c.json((await fn()) as object, ok as 200);
  } catch (e) {
    if (e instanceof CerebroError) return c.json({ error: e.message }, e.status as 400);
    throw e;
  }
}
const cuerpo = (c: Context<AppEnv>) => c.req.json<any>().catch(() => ({}));

export const cerebroResumen = (c: Context<AppEnv>) =>
  responder(c, () => resumen(c.env, c.get('site'), esDia(c.req.query('hoy')) ? c.req.query('hoy') : undefined));

export const cerebroJuez = (c: Context<AppEnv>) =>
  responder(c, async () => {
    const site = c.get('site');
    const hoy = esDia(c.req.query('hoy')) ? (c.req.query('hoy') as string) : hoyDe(site);
    return (await juezDe(c.env, site, hoy, !!c.req.query('picos'))).veredictos;
  });

export const cerebroMetas = (c: Context<AppEnv>) =>
  responder(c, async () => {
    const b = await cuerpo(c);
    return { ok: true, metas: await guardarMetas(c.env, c.get('site').id, b.metas, texto(b.aprobada_por, 60)) };
  });

export const cerebroPrueba = (c: Context<AppEnv>) =>
  responder(c, async () => ({ ok: true, id: await anotarPrueba(c.env, c.get('site').id, validarPrueba(await cuerpo(c)), quienDe(c)) }), 201);

export const cerebroIdea = (c: Context<AppEnv>) =>
  responder(c, async () => ({ ok: true, id: await sumarIdea(c.env, c.get('site').id, validarIdea(await cuerpo(c), hoyDe(c.get('site'))), quienDe(c)) }), 201);

export const cerebroAprendido = (c: Context<AppEnv>) =>
  responder(c, async () => {
    const b = await cuerpo(c);
    await guardarTexto(c.env, c.get('site').id, 'aprendido', '', texto(b.texto, 40000), quienDe(c, b));
    return { ok: true };
  });

export const cerebroSemana = (c: Context<AppEnv>) =>
  responder(c, async () => {
    const lunes = c.req.param('lunes') ?? '';
    if (!esDia(lunes)) throw new CerebroError('La semana va con la fecha de su lunes: /semanas/2027-01-04.');
    if (c.req.method === 'GET') {
      const r = await c.env.DB.prepare("SELECT texto, quien, actualizado FROM cerebro_textos WHERE site_id = ? AND tipo = 'semana' AND clave = ?").bind(c.get('site').id, lunes).first();
      if (!r) throw new CerebroError(`No hay página de la semana del ${lunes}.`, 404);
      return { fecha: lunes, ...r };
    }
    if (lunesDe(lunes) !== lunes) throw new CerebroError(`${lunes} no es lunes; esa semana es la del ${lunesDe(lunes)}.`);
    const b = await cuerpo(c);
    await guardarTexto(c.env, c.get('site').id, 'semana', lunes, texto(b.texto, 40000), quienDe(c, b));
    return { ok: true, fecha: lunes };
  });

export const cerebroNumeros = (c: Context<AppEnv>) =>
  responder(c, async () => {
    const b = await cuerpo(c);
    return { ok: true, guardados: await subirNumeros(c.env, c.get('site').id, b.filas, b.corregir === true) };
  });

export const cerebroExportar = (c: Context<AppEnv>) => responder(c, () => exportar(c.env, c.get('site')));

export const cerebroImportar = (c: Context<AppEnv>) => responder(c, async () => ({ ok: true, ...(await importar(c.env, c.get('site'), await cuerpo(c), quienDe(c))) }));
