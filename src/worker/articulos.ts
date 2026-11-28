import type { Env } from './env';
import { leerReporte } from './reportes';

/**
 * The state of each article in an SEO plan. The plan says what to write; this says where each one is.
 * Nothing goes live without Gabriel's yes: the agent leaves a «borrador» (with the doc link), Gabriel
 * approves it here, and only then may the agent mark it «publicado» (decision 2026-11-28).
 */
export const ESTADOS = ['por_escribir', 'borrador', 'aprobado', 'publicado', 'descartado'] as const;
export type EstadoArticulo = (typeof ESTADOS)[number];
export type Quien = 'agente' | 'admin';

export interface EstadoFila {
  n: number;
  estado: EstadoArticulo;
  doc_url: string | null;
  url: string | null;
  nota: string | null;
  quien: string | null;
  actualizado: number | null;
}

/** Which moves each side may make. The agent never approves; Gabriel can do anything (fix a mistake, mark a manual upload). */
const PASOS: Record<Quien, Partial<Record<EstadoArticulo, EstadoArticulo[]>>> = {
  agente: {
    borrador: ['por_escribir', 'borrador'],
    publicado: ['aprobado', 'publicado'],
  },
  admin: {
    por_escribir: ['borrador', 'aprobado', 'descartado', 'publicado'],
    borrador: ['por_escribir', 'aprobado', 'descartado', 'publicado'],
    aprobado: ['por_escribir', 'borrador', 'descartado', 'publicado', 'aprobado'],
    publicado: ['por_escribir', 'borrador', 'aprobado', 'publicado'],
    descartado: ['por_escribir', 'borrador', 'aprobado', 'descartado'],
  },
};

function liga(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !/^https?:\/\/\S+$/.test(v.trim()) || v.length > 500) throw new Error('La liga debe empezar con http:// o https://');
  return v.trim();
}

/** The articles of a plan with their state. Articles without a row are «por_escribir». */
export async function articulosDelPlan(env: Env, siteId: string, reporteId: string) {
  const rep = await leerReporte(env, siteId, reporteId);
  if (!rep) return null;
  if (rep.tipo !== 'plan') throw new Error('Solo un reporte de tipo plan tiene artículos');
  const items = (rep.bloques as Array<{ tipo: string; items?: Array<Record<string, unknown>> }>)
    .filter((b) => b.tipo === 'articulos')
    .flatMap((b) => b.items ?? []);
  const filas = await env.DB.prepare('SELECT n, estado, doc_url, url, nota, quien, actualizado FROM seo_articulos WHERE reporte_id = ? AND site_id = ?')
    .bind(reporteId, siteId)
    .all<EstadoFila>();
  const por = new Map(filas.results.map((f) => [f.n, f]));
  return items.map((it) => {
    const n = Number(it.n);
    const f = por.get(n);
    return { ...it, n, formato: it.formato === 'video' ? ('video' as const) : ('articulo' as const), estado: f?.estado ?? 'por_escribir', doc_url: f?.doc_url ?? null, url: f?.url ?? null, nota: f?.nota ?? null, quien: f?.quien ?? null, actualizado: f?.actualizado ?? null };
  });
}

/** The next article for the agent: the first approved one not yet published, else the first one still to write. */
export async function siguienteArticulo(env: Env, siteId: string, reporteId: string) {
  const lista = await articulosDelPlan(env, siteId, reporteId);
  if (!lista) return null;
  return lista.find((a) => a.estado === 'aprobado') ?? lista.find((a) => a.estado === 'por_escribir' && a.formato !== 'video') ?? null;
}

export async function marcarArticulo(
  env: Env,
  siteId: string,
  reporteId: string,
  n: number,
  cambio: { estado?: unknown; doc_url?: unknown; url?: unknown; nota?: unknown },
  quien: Quien,
  nombre: string,
) {
  const lista = await articulosDelPlan(env, siteId, reporteId);
  if (!lista) throw new Error('No existe ese reporte');
  const actual = lista.find((a) => a.n === n);
  if (!actual) throw new Error(`El plan no tiene el artículo #${n}`);
  const estado = (cambio.estado ?? actual.estado) as EstadoArticulo;
  if (!ESTADOS.includes(estado)) throw new Error(`Estado no válido. Usa: ${ESTADOS.join(', ')}`);
  const permitidos = PASOS[quien][estado] ?? [];
  if (!permitidos.includes(actual.estado as EstadoArticulo)) {
    throw new Error(
      quien === 'agente' && estado === 'publicado'
        ? `El artículo #${n} no está aprobado (está «${actual.estado}»): Gabriel lo aprueba en Minilytics antes de publicarlo`
        : `No se puede pasar el artículo #${n} de «${actual.estado}» a «${estado}»`,
    );
  }
  const doc = liga(cambio.doc_url);
  const url = liga(cambio.url);
  if (estado === 'borrador' && !(doc ?? actual.doc_url)) throw new Error('Un borrador necesita la liga del doc para revisarlo (doc_url)');
  const nota = typeof cambio.nota === 'string' ? cambio.nota.trim().slice(0, 300) || null : actual.nota;
  if (estado === 'por_escribir') {
    await env.DB.prepare('DELETE FROM seo_articulos WHERE reporte_id = ? AND n = ? AND site_id = ?').bind(reporteId, n, siteId).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO seo_articulos (reporte_id, n, site_id, estado, doc_url, url, nota, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (reporte_id, n) DO UPDATE SET estado = excluded.estado, doc_url = excluded.doc_url, url = excluded.url, nota = excluded.nota, quien = excluded.quien, actualizado = excluded.actualizado`,
    )
      .bind(reporteId, n, siteId, estado, doc === undefined ? actual.doc_url : doc, url === undefined ? actual.url : url, nota, nombre.slice(0, 40), Date.now())
      .run();
  }
  return (await articulosDelPlan(env, siteId, reporteId))!.find((a) => a.n === n)!;
}
