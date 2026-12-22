/**
 * Timón (INT-2310): el siguiente paso de un sitio y su contexto del negocio.
 *
 * - GET /api/v1/seo/siguiente   El paso que toca y hasta 5 trabajos (lib/siguiente.ts). Gratis: no gasta DataForSEO.
 * - GET /api/v1/seo/contexto    El contexto vigente y sus versiones anteriores (?versiones=1).
 * - PUT /api/v1/seo/contexto    {texto}: guarda una versión nueva.
 */
import type { Context } from 'hono';
import type { AppEnv } from './env';
import { porAprobar } from './articulos';
import { listarReportes } from './reportes';
import { oportunidadesDe, propiedadDe } from './seo-control';
import { ultimas } from './lib/indexacion';
import { siguiente } from './lib/siguiente';
import { listoParaIa } from './lib/listo-ia';
import { isoDay } from './seo';

const DIA = 86_400_000;

async function contextoVigente(c: Context<AppEnv>) {
  return c.env.DB.prepare('SELECT texto, actualizado, quien FROM seo_contexto WHERE site_id = ? ORDER BY actualizado DESC LIMIT 1')
    .bind(c.get('site').id)
    .first<{ texto: string; actualizado: number; quien: string | null }>();
}

export async function seoContexto(c: Context<AppEnv>) {
  const vigente = await contextoVigente(c);
  if (!c.req.query('versiones')) return c.json({ contexto: vigente ?? null });
  const r = await c.env.DB.prepare('SELECT actualizado, quien, length(texto) AS caracteres FROM seo_contexto WHERE site_id = ? ORDER BY actualizado DESC LIMIT 20')
    .bind(c.get('site').id)
    .all();
  return c.json({ contexto: vigente ?? null, versiones: r.results });
}

export async function seoGuardarContexto(c: Context<AppEnv>) {
  const b = await c.req.json<{ texto?: string }>().catch(() => ({}) as { texto?: string });
  const texto = (b.texto ?? '').trim();
  if (texto.length < 40) return c.json({ error: 'texto es obligatorio: qué vende, a quién, páginas de conversión, competidores y metas' }, 400);
  const ahora = Date.now();
  await c.env.DB.prepare('INSERT INTO seo_contexto (site_id, actualizado, texto, quien) VALUES (?, ?, ?, ?)')
    .bind(c.get('site').id, ahora, texto.slice(0, 20000), (c.req.header('x-quien') || 'api').slice(0, 40))
    .run();
  return c.json({ ok: true, actualizado: ahora }, 201);
}

export async function seoSiguiente(c: Context<AppEnv>) {
  const site = c.get('site');
  const hoy = Date.now();
  const [contexto, idx, cambios, articulos, reportes, pr, ia] = await Promise.all([
    contextoVigente(c),
    c.env.DB.prepare('SELECT url, fecha, etiqueta, razon FROM seo_indexacion WHERE site_id = ? AND fecha >= ? ORDER BY fecha DESC')
      .bind(site.id, isoDay(hoy - 120 * DIA))
      .all<{ url: string; fecha: string; etiqueta: 'arreglar' | 'revisar' | 'esperado' | 'indexada'; razon: string }>(),
    c.env.DB.prepare('SELECT url, dia FROM seo_cambios WHERE site_id = ?').bind(site.id).all<{ url: string; dia: string }>(),
    porAprobar(c.env, site.id),
    listarReportes(c.env, site.id),
    propiedadDe(c.env, site),
    listoParaIa(site.domain),
  ]);
  let oportunidades: Awaited<ReturnType<typeof oportunidadesDe>>['acciones'] = [];
  let errorGsc: string | null = pr.error ?? null;
  // Las oportunidades solo hacen falta si los pasos 1 y 2 no aplican; aun así son gratis (Search Console, caché de 12 h).
  if (pr.p && contexto) {
    try {
      oportunidades = (await oportunidadesDe(c.env, site, pr.p, { limite: 20 })).acciones;
    } catch (e) {
      errorGsc = (e as Error).message;
    }
  }
  const r = siguiente({
    hoy,
    contexto: contexto ? { texto: contexto.texto, actualizado: contexto.actualizado } : null,
    indexacion: ultimas(idx.results),
    oportunidades: oportunidades.map((o) => ({ tipo: o.tipo, clave: o.clave, pagina: o.pagina ?? null, busqueda: o.busqueda ?? null, que: o.que, clicsExtra: o.clicsExtra, nivel: o.nivel, datos: o.datos })),
    cambios: cambios.results,
    articulos: articulos.map((a) => ({ n: a.n, titulo: a.titulo, estado: a.estado, plan: a.plan })),
    hayPlan: reportes.some((x) => x.tipo === 'plan'),
    errorGsc,
    ia,
  });
  return c.json({
    sitio: { id: site.id, dominio: site.domain },
    ...r,
    ia: ia ? { nivel: ia.nivel, nombre: ia.nombre, faltan: ia.faltan.length, ver: 'https://www.gabrielneuman.com/artefactos/lee-tu-sitio-la-ia/' } : null,
    nota: 'Haz los trabajos de Timón, pide a la persona los suyos, registra cada cambio en POST /api/v1/seo/cambios y vuelve a pedir el siguiente paso. Nada se publica sin el sí del dueño.',
  });
}
