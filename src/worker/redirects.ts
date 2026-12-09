/**
 * Redirects 301 de cada sitio, guardados en `seo_redirects` (desde → hacia, día, fuente).
 * Search Console no sabe que /viejo/ ahora es /nuevo/: aquí se lo decimos, y las páginas del
 * dashboard, /api/v1/seo/resumen y las oportunidades suman la URL vieja dentro de la nueva.
 *
 * - GET    /api/v1/seo/redirects            la lista, con el destino final de cada cadena
 * - POST   /api/v1/seo/redirects            {redirects:[{desde,hacia,dia?}], fuente?} o {archivo: "_redirects", dia?, fuente?}
 * - DELETE /api/v1/seo/redirects?desde=/x/  quita uno
 */
import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { haceCiclo, leerArchivoRedirects, normalizar, resolver, type Redirect } from './lib/redirects';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const hoy = () => new Date().toISOString().slice(0, 10);

export async function redirectsDe(db: D1Database, siteId: string): Promise<(Redirect & { quien: string | null; creado: number })[]> {
  const r = await db
    .prepare('SELECT desde, hacia, dia, fuente, quien, creado FROM seo_redirects WHERE site_id = ? ORDER BY dia DESC, desde')
    .bind(siteId)
    .all<Redirect & { quien: string | null; creado: number }>();
  return r.results;
}

/** Cuántos hay y el último cambio: cambia la llave de la caché de páginas cuando se agrega o quita uno. */
export async function versionRedirects(db: D1Database, siteId: string): Promise<string> {
  const r = await db.prepare('SELECT COUNT(*) AS n, MAX(creado) AS m FROM seo_redirects WHERE site_id = ?').bind(siteId).first<{ n: number; m: number | null }>();
  return `${r?.n ?? 0}-${r?.m ?? 0}`;
}

export interface Entrada {
  desde: unknown;
  hacia: unknown;
  dia?: unknown;
  fuente?: unknown;
}

/** Guarda (o actualiza) los redirects. Los que no sirven regresan en `ignorados` con su razón. */
export async function guardarRedirects(env: Env, site: Site, entradas: Entrada[], o: { dia?: string; fuente?: string | null; quien?: string } = {}) {
  const actuales = await redirectsDe(env.DB, site.id);
  const mapa = new Map(actuales.map((r) => [r.desde, r.hacia]));
  const ignorados: { desde: string; hacia: string; razon: string }[] = [];
  const listos: Redirect[] = [];
  for (const e of entradas.slice(0, 5000)) {
    const desde = normalizar(String(e.desde ?? ''), site.domain);
    const hacia = normalizar(String(e.hacia ?? ''), site.domain);
    const dia = typeof e.dia === 'string' && DIA.test(e.dia) ? e.dia : o.dia && DIA.test(o.dia) ? o.dia : hoy();
    const fuente = (typeof e.fuente === 'string' ? e.fuente : o.fuente ?? null)?.slice(0, 300) ?? null;
    if (!desde || !hacia) ignorados.push({ desde, hacia, razon: 'falta desde o hacia' });
    else if (/^https?:\/\//.test(desde)) ignorados.push({ desde, hacia, razon: 'la URL vieja es de otro dominio' });
    else if (haceCiclo(mapa, desde, hacia)) ignorados.push({ desde, hacia, razon: 'haría un ciclo' });
    else {
      mapa.set(desde, hacia);
      listos.push({ desde, hacia, dia, fuente });
    }
  }
  const ahora = Date.now();
  const sql = `INSERT INTO seo_redirects (site_id, desde, hacia, dia, fuente, quien, creado) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(site_id, desde) DO UPDATE SET hacia = excluded.hacia, dia = excluded.dia, fuente = excluded.fuente, quien = excluded.quien, creado = excluded.creado`;
  for (let i = 0; i < listos.length; i += 50) {
    await env.DB.batch(listos.slice(i, i + 50).map((r) => env.DB.prepare(sql).bind(site.id, r.desde, r.hacia, r.dia, r.fuente ?? null, o.quien ?? null, ahora)));
  }
  return { guardados: listos.length, ignorados };
}

export async function borrarRedirect(db: D1Database, siteId: string, desde: string, dominio: string) {
  const r = await db.prepare('DELETE FROM seo_redirects WHERE site_id = ? AND desde = ?').bind(siteId, normalizar(desde, dominio)).run();
  return r.meta.changes > 0;
}

/** La lista para leer: cada redirect con su destino final y la cadena si hay saltos. */
export async function listaRedirects(db: D1Database, siteId: string) {
  const todos = await redirectsDe(db, siteId);
  const mapa = new Map(todos.map((r) => [r.desde, r.hacia]));
  return {
    total: todos.length,
    redirects: todos.map((r) => {
      const { destino, via } = resolver(mapa, r.desde);
      return { ...r, destino, cadena: via.length ? [r.desde, ...via, destino] : null };
    }),
  };
}

/** Cuerpo de POST: una lista, o el texto de un `_redirects` (solo entran los 301/308 sin comodines). */
export async function guardarDesdeCuerpo(env: Env, site: Site, b: any, quien: string) {
  const comun = { dia: typeof b?.dia === 'string' ? b.dia : undefined, fuente: typeof b?.fuente === 'string' ? b.fuente : null, quien };
  if (typeof b?.archivo === 'string') {
    const { redirects, ignorados } = leerArchivoRedirects(b.archivo, site.domain);
    const r = await guardarRedirects(env, site, redirects, comun);
    return { ...r, ignoradosDelArchivo: ignorados };
  }
  if (!Array.isArray(b?.redirects)) throw new Error('Manda {"redirects":[{"desde","hacia","dia"}]} o {"archivo":"<texto de _redirects>"}');
  return guardarRedirects(env, site, b.redirects, comun);
}

const quien = (c: Context<AppEnv>) => (c.req.header('x-quien') || c.req.query('quien') || 'api').slice(0, 40);

export const seoRedirects = async (c: Context<AppEnv>) => c.json(await listaRedirects(c.env.DB, c.get('site').id));

export async function seoGuardarRedirects(c: Context<AppEnv>) {
  try {
    return c.json(await guardarDesdeCuerpo(c.env, c.get('site'), await c.req.json().catch(() => ({})), quien(c)), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
}

export async function seoBorrarRedirect(c: Context<AppEnv>) {
  const site = c.get('site');
  const desde = c.req.query('desde') ?? '';
  if (!desde) return c.json({ error: 'Pasa ?desde=/ruta-vieja/' }, 400);
  return (await borrarRedirect(c.env.DB, site.id, desde, site.domain)) ? c.json({ ok: true }) : c.json({ error: 'No existe ese redirect' }, 404);
}
