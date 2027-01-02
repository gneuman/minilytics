import type { Env } from './env';
import { randomId } from './lib/crypto';
import { leerReporte, listarReportes } from './reportes';
import { guardarAfirmaciones, leerDatos, permitirReinicio } from './calidad';
import { evaluarCalidad, validarAfirmaciones } from './lib/calidad';

/**
 * The state of each article in an SEO plan. The plan says what to write; this says where each one is.
 * The draft lives here (Markdown, with its frontmatter), not in an outside doc: Gabriel reads it under
 * «Por aprobar», comments, asks for changes or approves, and the agent takes it from here whenever it
 * runs. Nothing goes live without his yes (decision 2026-11-28), except on a site with `publica_sin_aprobar`
 * (Gabriel, 2027-01-02): there the date wins, the agent corrects the draft itself and publishes it, and whoever
 * reviews does it afterwards (`tras_publicar`).
 */
export const ESTADOS = ['por_escribir', 'borrador', 'cambios', 'aprobado', 'publicado', 'descartado'] as const;
export type EstadoArticulo = (typeof ESTADOS)[number];
/**
 * `revisor` = whoever reviews in the Dream 100 (d100.gnb.mx, Publicaciones → Artículos). Gabriel
 * (2026-12-15): «aprueba quien revisa en D100»: their yes counts as his. They approve, send back with a
 * comment, or fix the text and the social pieces of a draft or an approved, unpublished article (2026-12-16); they never publish or discard.
 */
export type Quien = 'agente' | 'admin' | 'revisor';
const MAX_CONTENIDO = 200_000;
/** What is left to do once it is live: a person's review (`pendiente`) or taking their fix to the site (`actualizar`). */
export type TrasPublicar = 'pendiente' | 'actualizar' | null;

/** Which moves each side may make. The agent never approves; Gabriel can do anything (fix a mistake, mark a manual upload). */
const PASOS: Record<Quien, Partial<Record<EstadoArticulo, EstadoArticulo[]>>> = {
  agente: {
    borrador: ['por_escribir', 'borrador', 'cambios'],
    publicado: ['aprobado', 'publicado'],
  },
  revisor: {
    aprobado: ['borrador'],
    cambios: ['borrador'],
  },
  admin: {
    por_escribir: ['borrador', 'cambios', 'aprobado', 'descartado', 'publicado'],
    borrador: ['por_escribir', 'cambios', 'aprobado', 'descartado', 'publicado'],
    cambios: ['borrador', 'aprobado', 'cambios'],
    aprobado: ['por_escribir', 'borrador', 'cambios', 'descartado', 'publicado', 'aprobado'],
    publicado: ['por_escribir', 'borrador', 'aprobado', 'publicado'],
    descartado: ['por_escribir', 'borrador', 'aprobado', 'descartado'],
  },
};

interface Fila {
  n: number;
  estado: EstadoArticulo;
  doc_url: string | null;
  url: string | null;
  nota: string | null;
  quien: string | null;
  actualizado: number | null;
  tiene_contenido: number;
  tras_publicar: TrasPublicar;
}

/** The social pieces and the newsletter draft that go out with the post (same shape scripts/distribuir-seo.mjs reads). */
export interface Distribucion {
  piezas: Array<{ tipo: string; texto: string; formato?: string; acuerdo?: number }>;
  newsletter?: Record<string, string>;
}
const CAMPOS_NEWSLETTER = ['asunto', 'asuntoB', 'tituloLargo', 'preheader', 'bloquePrincipal', 'behindTheBuild', 'estaSemana', 'trabajaConmigo', 'ctaTexto'];

export function validarDistribucion(v: unknown): Distribucion | null {
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('distribucion debe ser un objeto { piezas, newsletter }');
  const d = v as Record<string, unknown>;
  const piezas = (Array.isArray(d.piezas) ? d.piezas : []).slice(0, 6).map((p, i) => {
    const x = (p ?? {}) as Record<string, unknown>;
    const texto = typeof x.texto === 'string' ? x.texto.trim() : '';
    if (!texto) throw new Error(`La pieza ${i + 1} no trae texto`);
    if (texto.length > 3000) throw new Error(`La pieza ${i + 1} pasa de 3,000 caracteres`);
    return {
      tipo: typeof x.tipo === 'string' ? x.tipo.slice(0, 20) : 'pieza',
      texto,
      ...(typeof x.formato === 'string' ? { formato: x.formato.slice(0, 30) } : {}),
      ...(typeof x.acuerdo === 'number' ? { acuerdo: x.acuerdo } : {}),
    };
  });
  let newsletter: Record<string, string> | undefined;
  if (d.newsletter && typeof d.newsletter === 'object') {
    newsletter = {};
    for (const k of CAMPOS_NEWSLETTER) {
      const val = (d.newsletter as Record<string, unknown>)[k];
      if (typeof val === 'string' && val.trim()) newsletter[k] = val.trim().slice(0, 3000);
    }
  }
  return { piezas, ...(newsletter ? { newsletter } : {}) };
}

function liga(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !/^https?:\/\/\S+$/.test(v.trim()) || v.length > 500) throw new Error('La liga debe empezar con http:// o https://');
  return v.trim();
}

/** The articles of a plan with their state (without the draft text). Articles without a row are «por_escribir». */
export async function articulosDelPlan(env: Env, siteId: string, reporteId: string) {
  const rep = await leerReporte(env, siteId, reporteId);
  if (!rep) return null;
  if (rep.tipo !== 'plan') throw new Error('Solo un reporte de tipo plan tiene artículos');
  const items = (rep.bloques as Array<{ tipo: string; items?: Array<Record<string, unknown>> }>)
    .filter((b) => b.tipo === 'articulos')
    .flatMap((b) => b.items ?? []);
  const filas = await env.DB.prepare(
    'SELECT n, estado, doc_url, url, nota, quien, actualizado, tras_publicar, contenido IS NOT NULL AS tiene_contenido FROM seo_articulos WHERE reporte_id = ? AND site_id = ?',
  )
    .bind(reporteId, siteId)
    .all<Fila>();
  const por = new Map(filas.results.map((f) => [f.n, f]));
  return items.map((it) => {
    const n = Number(it.n);
    const f = por.get(n);
    return {
      ...it,
      n,
      reporte_id: reporteId,
      titulo: typeof it.titulo === 'string' ? it.titulo : '',
      formato: it.formato === 'video' ? ('video' as const) : ('articulo' as const),
      estado: f?.estado ?? ('por_escribir' as EstadoArticulo),
      doc_url: f?.doc_url ?? null,
      url: f?.url ?? null,
      nota: f?.nota ?? null,
      quien: f?.quien ?? null,
      actualizado: f?.actualizado ?? null,
      tiene_contenido: !!f?.tiene_contenido,
      tras_publicar: f?.tras_publicar ?? null,
    };
  });
}

/** One article with its full draft and its comments, oldest first. */
export async function leerArticulo(env: Env, siteId: string, reporteId: string, n: number) {
  const lista = await articulosDelPlan(env, siteId, reporteId);
  const a = lista?.find((x) => x.n === n);
  if (!a) return null;
  const fila = await env.DB.prepare('SELECT contenido, distribucion, calidad FROM seo_articulos WHERE reporte_id = ? AND n = ? AND site_id = ?')
    .bind(reporteId, n, siteId)
    .first<{ contenido: string | null; distribucion: string | null; calidad: string | null }>();
  const com = await env.DB.prepare('SELECT id, quien, texto, creado FROM seo_comentarios WHERE reporte_id = ? AND n = ? AND site_id = ? ORDER BY creado, id')
    .bind(reporteId, n, siteId)
    .all<{ id: string; quien: string; texto: string; creado: number }>();
  const distribucion = fila?.distribucion ? (JSON.parse(fila.distribucion) as Distribucion) : null;
  const imgs = await env.DB.prepare('SELECT nombre, bytes FROM seo_imagenes WHERE reporte_id = ? AND n = ? AND site_id = ? ORDER BY nombre')
    .bind(reporteId, n, siteId)
    .all<{ nombre: string; bytes: number }>();
  // La calidad se calcula al leer (src/worker/lib/calidad.ts): el libro y las rondas guardados, contra el texto de hoy.
  const datos = leerDatos(fila?.calidad);
  const busqueda = typeof (a as Record<string, unknown>).busqueda === 'string' ? ((a as Record<string, unknown>).busqueda as string) : null;
  const calidad = fila?.contenido ? { ...evaluarCalidad(fila.contenido, datos.afirmaciones, datos.rondas, busqueda), libro: datos.afirmaciones, rondas: datos.rondas } : null;
  return { ...a, contenido: fila?.contenido ?? null, distribucion, imagenes: imgs.results, comentarios: com.results, calidad };
}

const TIPOS_IMAGEN: Record<string, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const MAX_IMAGEN = 900_000;

/** Saves (or replaces) one image of a draft. `nombre` is the file name it will have on the site. */
export async function guardarImagen(env: Env, siteId: string, reporteId: string, n: number, nombre: string, bytes: Uint8Array) {
  const m = /^[a-z0-9][a-z0-9-]{0,120}\.(webp|png|jpe?g)$/.exec(nombre);
  if (!m) throw new Error('El nombre de la imagen va en minúsculas, con guiones y termina en .webp, .png o .jpg');
  if (!bytes.length) throw new Error('La imagen está vacía');
  if (bytes.length > MAX_IMAGEN) throw new Error('La imagen pasa de 900 KB');
  const a = (await articulosDelPlan(env, siteId, reporteId))?.find((x) => x.n === n);
  if (!a) throw new Error(`El plan no tiene el artículo #${n}`);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await env.DB.prepare(
    `INSERT INTO seo_imagenes (reporte_id, n, nombre, site_id, tipo, datos, bytes, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (reporte_id, n, nombre) DO UPDATE SET tipo = excluded.tipo, datos = excluded.datos, bytes = excluded.bytes, creado = excluded.creado`,
  )
    .bind(reporteId, n, nombre, siteId, TIPOS_IMAGEN[m[1]], btoa(bin), bytes.length, Date.now())
    .run();
  return { nombre, bytes: bytes.length };
}

export async function leerImagen(env: Env, siteId: string, reporteId: string, n: number, nombre: string) {
  const r = await env.DB.prepare('SELECT tipo, datos FROM seo_imagenes WHERE reporte_id = ? AND n = ? AND nombre = ? AND site_id = ?')
    .bind(reporteId, n, nombre, siteId)
    .first<{ tipo: string; datos: string }>();
  if (!r) return null;
  const bin = atob(r.datos);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { tipo: r.tipo, bytes: out };
}

/** ¿Este sitio publica en su fecha aunque nadie haya aprobado? */
export async function publicaSinAprobar(env: Env, siteId: string) {
  const s = await env.DB.prepare('SELECT publica_sin_aprobar FROM sites WHERE id = ?').bind(siteId).first<{ publica_sin_aprobar: number }>();
  return !!s?.publica_sin_aprobar;
}

/** Published articles whose text a person fixed afterwards, in any plan of the site: the agent takes the fix to the site. */
export async function porActualizar(env: Env, siteId: string) {
  const r = await env.DB.prepare("SELECT reporte_id, n, url FROM seo_articulos WHERE site_id = ? AND estado = 'publicado' AND tras_publicar = 'actualizar' ORDER BY actualizado")
    .bind(siteId)
    .all<{ reporte_id: string; n: number; url: string | null }>();
  return r.results;
}

/**
 * Everything waiting on Gabriel across the site's plans: drafts to read, newest first. With `publicados`, also
 * what went live without a person's review, or with a fix still to be taken to the site.
 */
export async function porAprobar(env: Env, siteId: string, publicados = false) {
  const planes = (await listarReportes(env, siteId)).filter((r) => r.tipo === 'plan');
  const out = [];
  for (const p of planes) {
    for (const a of (await articulosDelPlan(env, siteId, p.id)) ?? []) {
      if (a.estado === 'borrador' || a.estado === 'cambios' || a.estado === 'aprobado' || (publicados && a.estado === 'publicado' && a.tras_publicar)) out.push({ ...a, plan: p.titulo });
    }
  }
  const orden: Partial<Record<EstadoArticulo, number>> = { borrador: 0, cambios: 1, aprobado: 2 };
  return out.sort((x, y) => (orden[x.estado] ?? 9) - (orden[y.estado] ?? 9) || (y.actualizado ?? 0) - (x.actualizado ?? 0));
}

/**
 * The agent's next job in a plan: publish what was approved, then redo what Gabriel sent back with
 * comments, then write the next one (videos are skipped: Gabriel records those).
 */
export async function siguienteArticulo(env: Env, siteId: string, reporteId: string) {
  const lista = await articulosDelPlan(env, siteId, reporteId);
  if (!lista) return null;
  const a =
    lista.find((x) => x.estado === 'aprobado') ??
    lista.find((x) => x.estado === 'cambios') ??
    lista.find((x) => x.estado === 'por_escribir' && x.formato !== 'video');
  if (!a) return null;
  const accion = a.estado === 'aprobado' ? 'publicar' : a.estado === 'cambios' ? 'corregir' : 'escribir';
  return { accion, ...(a.estado === 'por_escribir' ? a : await leerArticulo(env, siteId, reporteId, a.n)) };
}

export async function comentar(env: Env, siteId: string, reporteId: string, n: number, texto: unknown, quien: string) {
  const t = typeof texto === 'string' ? texto.trim() : '';
  if (!t) throw new Error('El comentario está vacío');
  if (t.length > 4000) throw new Error('El comentario es muy largo (máximo 4,000 caracteres)');
  const a = (await articulosDelPlan(env, siteId, reporteId))?.find((x) => x.n === n);
  if (!a) throw new Error(`El plan no tiene el artículo #${n}`);
  await env.DB.prepare('INSERT INTO seo_comentarios (id, site_id, reporte_id, n, quien, texto, creado) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(randomId(8), siteId, reporteId, n, quien.slice(0, 40), t, Date.now())
    .run();
}

export async function marcarArticulo(
  env: Env,
  siteId: string,
  reporteId: string,
  n: number,
  cambio: { estado?: unknown; doc_url?: unknown; url?: unknown; nota?: unknown; contenido?: unknown; distribucion?: unknown; afirmaciones?: unknown; correccion?: unknown; leido?: unknown },
  quien: Quien,
  nombre: string,
) {
  const lista = await articulosDelPlan(env, siteId, reporteId);
  if (!lista) throw new Error('No existe ese reporte');
  const actual = lista.find((a) => a.n === n);
  if (!actual) throw new Error(`El plan no tiene el artículo #${n}`);
  // Quien revisa en el Dream 100 también corrige el texto y las piezas mientras el borrador espera su revisión
  // (Gabriel, 2026-12-16: «tener todo en este flujo por revisar listos para publicar»). Nunca las ligas.
  const editaTexto = cambio.contenido !== undefined || cambio.distribucion !== undefined;
  if (quien === 'revisor' && (cambio.doc_url !== undefined || cambio.url !== undefined)) {
    throw new Error('Quien revisa no cambia las ligas del artículo');
  }
  // Por revisar o aprobado sin publicar todavía; en «cambios» el texto es del agente.
  const editableRevisor = actual.estado === 'borrador' || actual.estado === 'aprobado';
  if (quien === 'revisor' && editaTexto && (!editableRevisor || (cambio.estado !== undefined && cambio.estado !== actual.estado))) {
    throw new Error(`El artículo #${n} está «${actual.estado}»: solo se edita por revisar o aprobado sin publicar`);
  }
  const estado = (cambio.estado ?? actual.estado) as EstadoArticulo;
  if (!ESTADOS.includes(estado)) throw new Error(`Estado no válido. Usa: ${ESTADOS.join(', ')}`);
  const permitidos = PASOS[quien][estado] ?? [];
  // Gabriel can always edit an article without moving it (spelling, a sentence, a social piece).
  const soloEditar = (quien === 'admin' && estado === actual.estado && actual.estado !== 'por_escribir') || (quien === 'revisor' && editaTexto && editableRevisor && estado === actual.estado);
  // La persona movió el artículo mientras el agente lo publicaba: lo que está en vivo ya no es lo último que dijo.
  const cambioDespues = typeof cambio.leido === 'number' && (actual.actualizado ?? 0) > cambio.leido;
  // Publicar en su fecha sin aprobación (solo los sitios que lo tienen prendido). «cambios» solo cuando los pidieron a media publicación.
  const sinAprobar =
    quien === 'agente' &&
    estado === 'publicado' &&
    (actual.estado === 'borrador' || (actual.estado === 'cambios' && cambioDespues)) &&
    (await publicaSinAprobar(env, siteId));
  const correccion = typeof cambio.correccion === 'string' ? cambio.correccion.trim() : '';
  if (sinAprobar && !correccion) throw new Error('Para publicar sin aprobación manda correccion: qué se revisó y qué se corrigió (ortografía, estilo, datos)');
  if (sinAprobar && !actual.tiene_contenido) throw new Error(`El artículo #${n} no tiene su texto aquí: sin él nadie puede revisarlo después`);
  if (!soloEditar && !sinAprobar && !permitidos.includes(actual.estado)) {
    throw new Error(
      quien === 'agente' && estado === 'publicado'
        ? `El artículo #${n} no está aprobado (está «${actual.estado}»): Gabriel lo aprueba en Minilytics antes de publicarlo`
        : `No se puede pasar el artículo #${n} de «${actual.estado}» a «${estado}»`,
    );
  }
  const doc = liga(cambio.doc_url);
  const url = liga(cambio.url);
  let contenido: string | null | undefined;
  if (cambio.contenido !== undefined) {
    if (cambio.contenido !== null && typeof cambio.contenido !== 'string') throw new Error('contenido debe ser texto (Markdown)');
    contenido = typeof cambio.contenido === 'string' ? cambio.contenido.trim() || null : null;
    if (contenido && contenido.length > MAX_CONTENIDO) throw new Error('El borrador es demasiado grande (máximo 200 KB)');
  }
  if (estado === 'borrador' && !(contenido ?? (contenido === undefined && actual.tiene_contenido)) && !(doc ?? actual.doc_url)) {
    throw new Error('Un borrador necesita su texto (contenido, en Markdown) para que Gabriel lo lea');
  }
  const distribucion = cambio.distribucion === undefined ? undefined : validarDistribucion(cambio.distribucion);
  // El libro de afirmaciones viaja con el borrador; se valida antes de escribir nada.
  if (cambio.afirmaciones !== undefined) {
    if (quien === 'revisor') throw new Error('Quien revisa no cambia el libro de afirmaciones');
    validarAfirmaciones(cambio.afirmaciones);
  }
  let tras: TrasPublicar = null;
  if (estado === 'publicado') {
    if (quien === 'agente') tras = cambioDespues ? 'actualizar' : sinAprobar || actual.tras_publicar === 'pendiente' ? 'pendiente' : null;
    else if (actual.estado === 'publicado') tras = contenido !== undefined || actual.tras_publicar === 'actualizar' ? 'actualizar' : cambio.estado === 'publicado' ? null : actual.tras_publicar;
  }
  const nota = typeof cambio.nota === 'string' ? cambio.nota.trim().slice(0, 300) || null : actual.nota;
  if (estado === 'por_escribir') {
    await env.DB.prepare('DELETE FROM seo_articulos WHERE reporte_id = ? AND n = ? AND site_id = ?').bind(reporteId, n, siteId).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO seo_articulos (reporte_id, n, site_id, estado, doc_url, url, nota, quien, actualizado, contenido, distribucion, tras_publicar) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (reporte_id, n) DO UPDATE SET estado = excluded.estado, doc_url = excluded.doc_url, url = excluded.url, nota = excluded.nota,
         quien = excluded.quien, actualizado = excluded.actualizado, tras_publicar = excluded.tras_publicar, contenido = CASE WHEN ? THEN excluded.contenido ELSE seo_articulos.contenido END,
         distribucion = CASE WHEN ? THEN excluded.distribucion ELSE seo_articulos.distribucion END`,
    )
      .bind(
        reporteId,
        n,
        siteId,
        estado,
        doc === undefined ? actual.doc_url : doc,
        url === undefined ? actual.url : url,
        nota,
        nombre.slice(0, 40),
        Date.now(),
        contenido ?? null,
        distribucion ? JSON.stringify(distribucion) : null,
        tras,
        contenido === undefined ? 0 : 1,
        distribucion === undefined ? 0 : 1,
      )
      .run();
  }
  if (estado !== 'por_escribir' && cambio.afirmaciones !== undefined) await guardarAfirmaciones(env, siteId, reporteId, n, cambio.afirmaciones);
  if (sinAprobar) await comentar(env, siteId, reporteId, n, `Salió en su fecha sin revisión de una persona. Corrección automática: ${correccion}`.slice(0, 4000), nombre);
  // Pedir cambios abre otra versión: la revisión con otro modelo puede empezar de cero.
  if (estado === 'cambios' && actual.estado !== 'cambios' && quien !== 'agente') await permitirReinicio(env, siteId, reporteId, n);
  // Tell the agent in the thread that Gabriel changed the text, so it doesn't overwrite it from its copy.
  if (quien !== 'agente' && (contenido !== undefined || distribucion !== undefined)) {
    const que = [contenido !== undefined && 'el texto', distribucion !== undefined && 'las piezas de redes y newsletter'].filter(Boolean).join(' y ');
    await comentar(env, siteId, reporteId, n, `${quien === 'admin' ? 'Gabriel' : nombre} editó ${que}. Usa esta versión.`, nombre);
  }
  return (await leerArticulo(env, siteId, reporteId, n))!;
}

/**
 * What the reviewer in the Dream 100 does with a draft: approve it (the daily agent publishes it on its
 * next run) or send it back with a comment that says what to change. A send-back without a comment is
 * refused: the agent would not know what to fix.
 */
/** Quien revisa en el Dream 100 corrige el texto o las piezas de un borrador sin moverlo de estado. */
export async function editarRevision(env: Env, siteId: string, reporteId: string, n: number, cambio: { contenido?: unknown; distribucion?: unknown }, nombre: string) {
  if (cambio.contenido === undefined && cambio.distribucion === undefined) throw new Error('Manda contenido o distribucion');
  if (cambio.contenido !== undefined && !(typeof cambio.contenido === 'string' && cambio.contenido.trim())) throw new Error('El texto del artículo no puede quedar vacío');
  return marcarArticulo(env, siteId, reporteId, n, { contenido: cambio.contenido, distribucion: cambio.distribucion }, 'revisor', nombre);
}

export async function revisar(env: Env, siteId: string, reporteId: string, n: number, accion: unknown, comentario: unknown, nombre: string) {
  if (accion !== 'aprobar' && accion !== 'cambios') throw new Error('accion debe ser «aprobar» o «cambios»');
  const texto = typeof comentario === 'string' ? comentario.trim() : '';
  if (accion === 'cambios' && !texto) throw new Error('Para pedir cambios escribe qué hay que cambiar');
  const a = (await articulosDelPlan(env, siteId, reporteId))?.find((x) => x.n === n);
  if (!a) throw new Error(`El plan no tiene el artículo #${n}`);
  const destino: EstadoArticulo = accion === 'aprobar' ? 'aprobado' : 'cambios';
  if (!(PASOS.revisor[destino] ?? []).includes(a.estado)) throw new Error(`El artículo #${n} está «${a.estado}»: solo se revisa un borrador`);
  // Un borrador retenido (un [TK], una cifra sin fuente, la revisión con otro modelo que no pasa) no se aprueba
  // desde D100: se manda a cambios. Gabriel sí puede aprobarlo en Minilytics si decide que está bien.
  if (accion === 'aprobar') {
    const calidad = (await leerArticulo(env, siteId, reporteId, n))?.calidad;
    if (calidad?.retenido) throw new Error(`El artículo #${n} está retenido: ${calidad.razones.join(' · ')}. Pide cambios con esas razones`);
  }
  // The comment goes first, so the agent finds it when it picks up the «cambios».
  if (texto) await comentar(env, siteId, reporteId, n, texto, nombre);
  return marcarArticulo(env, siteId, reporteId, n, { estado: destino }, 'revisor', nombre);
}
