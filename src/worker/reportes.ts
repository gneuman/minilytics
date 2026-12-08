/**
 * SEO reports of a site: the baseline (the "before"), the content plan and each measurement. The
 * agent builds them with the estrategia-seo skill and posts them here; Minilytics keeps every
 * version with its date and shows them in the dashboard (SEO → Reportes), to the client too.
 *
 * A report is a list of typed blocks, rendered as text (never as HTML). Validation keeps only the
 * known fields and cuts every string, so a bad post can't break the page.
 */
import type { Env } from './env';
import { randomId } from './lib/crypto';

// semanal, plan_mes y calendario los arman los flujos (INT-2284, src/worker/flujos.ts).
export const TIPOS = ['linea_base', 'plan', 'medicion', 'semanal', 'plan_mes', 'calendario', 'salud', 'competencia'] as const;
export type TipoReporte = (typeof TIPOS)[number];

const MAX_BLOQUES = 40;
const MAX_ITEMS = 200;
const MAX_BYTES = 300_000;

type Raw = Record<string, any>;
const txt = (v: unknown, max = 400): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const uno = <T extends string>(v: unknown, opciones: readonly T[]): T | undefined => (opciones.includes(v as T) ? (v as T) : undefined);
const lista = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, MAX_ITEMS) : []);
/** Drops the keys whose value is undefined, so the stored JSON stays small. */
const limpio = <T extends Raw>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const ESTADOS_PASO = ['hecho', 'espera', 'despues'] as const;
const ESTADOS_HERRAMIENTA = ['existe', 'mejorar', 'nueva'] as const;
const TONOS = ['bien', 'mal', 'nota', 'alerta'] as const;

/** One block, validated. Unknown types are dropped. */
function bloque(b: Raw): Raw | null {
  const base = { titulo: txt(b.titulo, 160), texto: txt(b.texto, 2000), pie: txt(b.pie, 600) };
  switch (b.tipo) {
    case 'texto':
      return limpio({ tipo: 'texto', ...base, tono: uno(b.tono, TONOS) });
    case 'cifras':
      return limpio({
        tipo: 'cifras',
        ...base,
        items: lista(b.items).map((i) => limpio({ etiqueta: txt(i.etiqueta, 80) ?? '', valor: txt(i.valor, 40) ?? '—', detalle: txt(i.detalle, 120), tono: uno(i.tono, TONOS) })),
      });
    case 'barras':
      return limpio({
        tipo: 'barras',
        ...base,
        items: lista(b.items).map((i) => limpio({ etiqueta: txt(i.etiqueta, 120) ?? '', valor: num(i.valor) ?? 0, detalle: txt(i.detalle, 80), destacar: i.destacar === true || undefined })),
      });
    case 'tabla': {
      const columnas = (Array.isArray(b.columnas) ? b.columnas : []).slice(0, 10).map((c: unknown) => txt(c, 60) ?? '');
      return limpio({
        tipo: 'tabla',
        ...base,
        columnas,
        filas: (Array.isArray(b.filas) ? b.filas : [])
          .slice(0, MAX_ITEMS)
          .filter(Array.isArray)
          .map((f: unknown[]) => f.slice(0, columnas.length).map((c) => (typeof c === 'number' && Number.isFinite(c) ? c : (txt(c, 200) ?? '')))),
      });
    }
    case 'pasos':
      return limpio({
        tipo: 'pasos',
        ...base,
        items: lista(b.items).map((i) => limpio({ titulo: txt(i.titulo, 120) ?? '', texto: txt(i.texto, 600), estado: uno(i.estado, ESTADOS_PASO) })),
      });
    case 'herramientas':
      return limpio({
        tipo: 'herramientas',
        ...base,
        items: lista(b.items).map((i) =>
          limpio({
            nombre: txt(i.nombre, 120) ?? '',
            url: txt(i.url, 200),
            problema: txt(i.problema, 300),
            busqueda: txt(i.busqueda, 120),
            volumen: num(i.volumen),
            estado: uno(i.estado, ESTADOS_HERRAMIENTA),
            captura: txt(i.captura, 300),
            porQue: txt(i.porQue, 600),
          }),
        ),
      });
    case 'articulos':
      return limpio({
        tipo: 'articulos',
        ...base,
        // The CTRs behind clicsMax / clicsEsperados, shown in the column headers (e.g. 0.112 = 11.2%).
        ctrMax: num(b.ctrMax),
        ctrEsperado: num(b.ctrEsperado),
        items: lista(b.items).map((i, n) =>
          limpio({
            n: num(i.n) ?? n + 1,
            titulo: txt(i.titulo, 160) ?? '',
            busqueda: txt(i.busqueda, 120),
            volumen: num(i.volumen),
            dificultad: num(i.dificultad),
            angulo: txt(i.angulo, 80),
            herramienta: txt(i.herramienta, 120),
            semana: txt(i.semana, 40),
            iaArriba: i.iaArriba === true || undefined,
            formato: uno(i.formato, ['articulo', 'video'] as const),
            clicsMax: num(i.clicsMax),
            clicsEsperados: num(i.clicsEsperados),
          }),
        ),
      });
    case 'objetivo':
      return limpio({
        tipo: 'objetivo',
        ...base,
        estado: uno(b.estado, ['borrador', 'aprobado'] as const) ?? 'borrador',
        items: (Array.isArray(b.items) ? b.items : []).slice(0, 20).map((x: unknown) => txt(x, 300)).filter(Boolean),
      });
    case 'calendario':
      return limpio({
        tipo: 'calendario',
        ...base,
        mes: typeof b.mes === 'string' && /^\d{4}-\d{2}$/.test(b.mes) ? b.mes : undefined,
        items: lista(b.items)
          .filter((i) => typeof i.dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.dia))
          .map((i) => limpio({ dia: i.dia as string, titulo: txt(i.titulo, 160) ?? '', tipo: uno(i.tipo, ['jugada', 'articulo', 'reporte', 'medicion'] as const) ?? 'jugada', detalle: txt(i.detalle, 300) })),
      });
    default:
      return null;
  }
}

export interface ReporteEntrada {
  tipo: TipoReporte;
  titulo: string;
  fecha: string;
  resumen?: string;
  fuentes?: string;
  bloques: Raw[];
}

/** Validates a posted report. Throws with a message the agent can fix. */
export function validarReporte(b: Raw): ReporteEntrada {
  const tipo = uno(b?.tipo, TIPOS);
  if (!tipo) throw new Error(`"tipo" debe ser uno de: ${TIPOS.join(', ')}`);
  const titulo = txt(b.titulo, 160);
  if (!titulo) throw new Error('Falta "titulo"');
  const fecha = typeof b.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : new Date().toISOString().slice(0, 10);
  const bloques = (Array.isArray(b.bloques) ? b.bloques : []).slice(0, MAX_BLOQUES).map(bloque).filter((x): x is Raw => !!x);
  if (!bloques.length) throw new Error('Falta "bloques": al menos uno de texto, cifras, barras, tabla, pasos, herramientas, articulos, objetivo o calendario');
  const out = limpio({ tipo, titulo, fecha, resumen: txt(b.resumen, 1200), fuentes: txt(b.fuentes, 1000), bloques });
  if (JSON.stringify(out).length > MAX_BYTES) throw new Error('El reporte es demasiado grande (máximo 300 KB)');
  return out;
}

export async function guardarReporte(env: Env, siteId: string, r: ReporteEntrada, quien: string | null) {
  const id = randomId(8);
  await env.DB.prepare('INSERT INTO seo_reportes (id, site_id, tipo, titulo, fecha, datos, quien, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, siteId, r.tipo, r.titulo, r.fecha, JSON.stringify({ resumen: r.resumen, fuentes: r.fuentes, bloques: r.bloques }), quien, Date.now())
    .run();
  return id;
}

export async function listarReportes(env: Env, siteId: string) {
  const r = await env.DB.prepare('SELECT id, tipo, titulo, fecha, quien, creado FROM seo_reportes WHERE site_id = ? ORDER BY fecha DESC, creado DESC LIMIT 100')
    .bind(siteId)
    .all<{ id: string; tipo: TipoReporte; titulo: string; fecha: string; quien: string | null; creado: number }>();
  return r.results;
}

export async function leerReporte(env: Env, siteId: string, id: string) {
  const r = await env.DB.prepare('SELECT id, tipo, titulo, fecha, datos, quien, creado FROM seo_reportes WHERE site_id = ? AND id = ?')
    .bind(siteId, id)
    .first<{ id: string; tipo: TipoReporte; titulo: string; fecha: string; datos: string; quien: string | null; creado: number }>();
  if (!r) return null;
  const { datos, ...meta } = r;
  return { ...meta, ...JSON.parse(datos) };
}

export async function borrarReporte(env: Env, siteId: string, id: string) {
  const r = await env.DB.prepare('DELETE FROM seo_reportes WHERE site_id = ? AND id = ?').bind(siteId, id).run();
  await env.DB.prepare('DELETE FROM seo_articulos WHERE site_id = ? AND reporte_id = ?').bind(siteId, id).run();
  await env.DB.prepare('DELETE FROM seo_comentarios WHERE site_id = ? AND reporte_id = ?').bind(siteId, id).run();
  await env.DB.prepare('DELETE FROM seo_imagenes WHERE site_id = ? AND reporte_id = ?').bind(siteId, id).run();
  return (r.meta?.changes ?? 0) > 0;
}
