/**
 * Páginas que suben y bajan (lib/paginas.ts).
 *
 * - GET /api/v1/seo/paginas          agentes, con la llave.
 * - GET /api/sites/:id/seo/paginas   lo mismo para el tablero.
 * - GET /api/v1/seo/prioridades      ?limite=10: solo qué atacar primero, qué cuidar y qué está en
 *   medición (lib/prioridades.ts). Es lo que lee el SEO diario. Para no volver a ver una:
 *   POST /api/v1/seo/oportunidades/descartar {tipo: "prioridad", clave: "/ruta/", nota}.
 *
 * Gratis: solo Search Console (una consulta por semana, en caché 6 h). No toca DataForSEO.
 * Las conversiones por página salen de los propios eventos `goal` de Minilytics (90 días), sin contar
 * el 404 ni las visitas que llegan de una IA (`modelo_*`): eso no es alguien que quiere comprar.
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { parseServiceAccount } from './lib/google';
import { analizarPaginas, bloques, juntarSemanas, type PaginaSemanas } from './lib/paginas';
import { enOrden, priorizar } from './lib/prioridades';
import type { Semana } from './lib/semanas';
import { redirectsDe, versionRedirects } from './redirects';
import { compradorDe } from './seo-control';
import { soloRuta } from './lib/comprador';
import { cacheGet, cacheSet, gscQuery, isoDay, resolveProperty } from './seo';

const DAY = 86_400_000;
const TTL = 6 * 3_600_000;
/** Una fila de D1 aguanta 2 MB: se guardan las páginas con más apariciones. */
const MAX_PAGINAS = 2000;

interface Guardado {
  version: string;
  semanas: Semana[];
  paginas: PaginaSemanas[];
  total: number;
}

async function leer(env: Env, site: Site): Promise<Guardado | { error: string }> {
  if (!parseServiceAccount(env.GSC_SERVICE_ACCOUNT)) return { error: 'not-configured' };
  const version = await versionRedirects(env.DB, site.id);
  // Una sola llave por sitio, que se sobrescribe: la caché no crece cada día.
  const key = `gsc:paginas:${site.id}`;
  const hit = await cacheGet<Guardado>(env.DB, key, TTL);
  if (hit?.version === version) return hit;
  try {
    const property = await resolveProperty(env, site);
    if (!property) return { error: 'no-property' };
    // Solo días definitivos: los de hoy y ayer llegan a medias y harían ver una baja que no existe.
    const dias = await gscQuery(env, property, {
      startDate: isoDay(Date.now() - 14 * DAY),
      endDate: isoDay(Date.now()),
      dimensions: ['date'],
      dataState: 'final',
    });
    const ultimo = (dias.rows ?? []).map((r) => r.keys[0]).sort().pop() ?? isoDay(Date.now() - 3 * DAY);
    const semanas = bloques(ultimo);
    const filas = await Promise.all(
      semanas.map((s) => gscQuery(env, property, { startDate: s.inicio, endDate: s.fin, dimensions: ['page'], rowLimit: 25000, dataState: 'final' })),
    );
    const todas = juntarSemanas(filas.map((f) => f.rows ?? []), site.domain, await redirectsDe(env.DB, site.id));
    const peso = (p: PaginaSemanas) => p.semanas.slice(-8).reduce((a, [i]) => a + i, 0);
    const paginas = todas.sort((a, b) => peso(b) - peso(a)).slice(0, MAX_PAGINAS);
    const out: Guardado = { version, semanas, paginas, total: todas.length };
    await cacheSet(env.DB, key, out);
    return out;
  } catch (e) {
    return { error: (e as Error).message.slice(0, 300) };
  }
}

export async function paginasDe(env: Env, site: Site) {
  const sitio = { id: site.id, nombre: site.name, dominio: site.domain };
  const r = await leer(env, site);
  if ('error' in r) return { sitio, error: r.error, datosHasta: null, semanas: [], total: 0, paginas: [] };
  const [cambios, descartes, comprador, metas] = await Promise.all([
    env.DB.prepare('SELECT url, dia, que FROM seo_cambios WHERE site_id = ? AND dia >= ?')
      .bind(site.id, isoDay(Date.now() - 40 * DAY))
      .all<{ url: string; dia: string; que: string }>(),
    env.DB.prepare('SELECT clave FROM seo_descartes WHERE site_id = ?').bind(site.id).all<{ clave: string }>(),
    compradorDe(env, site.id),
    env.DB.prepare(
      `SELECT path, COUNT(DISTINCT visitor_id) AS n FROM events
       WHERE site_id = ? AND type = 'goal' AND ts >= ? AND name <> '404' AND name NOT LIKE 'modelo\\_%' ESCAPE '\\'
       GROUP BY path`,
    )
      .bind(site.id, Date.now() - 90 * DAY)
      .all<{ path: string | null; n: number }>(),
  ]);
  const conversiones = new Map<string, number>();
  for (const m of metas.results) {
    if (!m.path) continue;
    const k = soloRuta(m.path);
    conversiones.set(k, (conversiones.get(k) ?? 0) + m.n);
  }
  const tendencias = analizarPaginas(r.paginas, cambios.results, site.domain, isoDay(Date.now()));
  return {
    sitio,
    error: null,
    datosHasta: r.semanas[r.semanas.length - 1].fin,
    semanas: r.semanas,
    /** Páginas que Google mostró en las 10 semanas (la lista trae hasta 2,000). */
    total: r.total,
    paginas: priorizar(tendencias, r.paginas, comprador, new Set(descartes.results.map((d) => d.clave)), conversiones),
  };
}

export const seoPaginas = async (c: Context<AppEnv>) => c.json(await paginasDe(c.env, c.get('site')));

export async function seoPrioridades(c: Context<AppEnv>) {
  const r = await paginasDe(c.env, c.get('site'));
  if (r.error) return c.json({ sitio: r.sitio, error: r.error, prioridades: [], alertas: [], cuidar: [], enMedicion: [] });
  const limite = Math.min(50, Math.max(1, Math.round(Number(c.req.query('limite'))) || 10));
  const orden = enOrden(r.paginas);
  const cuidar = r.paginas.filter((p) => p.cuidar).sort((a, b) => b.nivel - a.nivel || b.actual.clics - a.actual.clics);
  return c.json({
    sitio: r.sitio,
    error: null,
    datosHasta: r.datosHasta,
    total: orden.length,
    prioridades: orden.slice(0, limite).map((p) => ({ pagina: p.pagina, nivel: p.nivel, conversiones: p.conversiones, ...p.prioridad!, actual: p.actual, anterior: p.anterior, semanas: p.semanas })),
    alertas: cuidar.filter((p) => p.cuidar!.estado === 'alerta').map((p) => ({ pagina: p.pagina, nivel: p.nivel, motivo: p.cuidar!.motivo, actual: p.actual, anterior: p.anterior, enMedicion: p.enMedicion })),
    cuidar: cuidar.filter((p) => p.cuidar!.estado === 'bien').map((p) => ({ pagina: p.pagina, nivel: p.nivel, conversiones: p.conversiones, clics: p.actual.clics, posicion: p.actual.posicion })),
    enMedicion: r.paginas.filter((p) => p.enMedicion).map((p) => ({ pagina: p.pagina, ...p.enMedicion! })),
    nota:
      'prioridades: una tarea por página, en orden. tipo: recuperar (viene bajando), cuidar (cayó esta semana), clic (la ven y no le dan clic), subir (cerca de los primeros lugares). nivel: 3 vende (en la ficha o con conversiones en 90 días), 2 tema del cliente ideal, 1 neutral, 0 no compra aquí (nunca entra a prioridades). clicsEnJuego es un estimado cada 28 días, no una promesa. cuidar: no cambiarles URL ni título. enMedicion: no tocar hasta que se midan.',
  });
}
