/**
 * Páginas que suben y bajan (lib/paginas.ts).
 *
 * - GET /api/v1/seo/paginas          agentes, con la llave.
 * - GET /api/sites/:id/seo/paginas   lo mismo para el tablero.
 *
 * Gratis: solo Search Console (una consulta por semana, en caché 6 h). No toca DataForSEO.
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { parseServiceAccount } from './lib/google';
import { analizarPaginas, bloques, juntarSemanas, type PaginaSemanas } from './lib/paginas';
import type { Semana } from './lib/semanas';
import { redirectsDe, versionRedirects } from './redirects';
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
  const cambios = await env.DB.prepare('SELECT url, dia, que FROM seo_cambios WHERE site_id = ? AND dia >= ?')
    .bind(site.id, isoDay(Date.now() - 40 * DAY))
    .all<{ url: string; dia: string; que: string }>();
  return {
    sitio,
    error: null,
    datosHasta: r.semanas[r.semanas.length - 1].fin,
    semanas: r.semanas,
    /** Páginas que Google mostró en las 10 semanas (la lista trae hasta 2,000). */
    total: r.total,
    paginas: analizarPaginas(r.paginas, cambios.results, site.domain, isoDay(Date.now())),
  };
}

export const seoPaginas = async (c: Context<AppEnv>) => c.json(await paginasDe(c.env, c.get('site')));
