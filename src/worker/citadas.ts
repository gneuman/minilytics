import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { ESTADOS, SE_PIDE, esPublica, estadoTras, mencionEn, paginasCitadas, type Estado, type Menciona } from './lib/citadas';
import { marcasDe } from './lib/visibilidad-ia';
import { filasDe, preguntasDe } from './visibilidad';

/**
 * Pages the assistants cite and their follow-up (GRO-1284). Free: the list comes from saved answers and the
 * check only reads public pages. Nothing here writes to anybody.
 *
 * - GET  …/ia/citadas            The list, with whether each page names the site and how the contact goes.
 * - POST …/ia/citadas/revisar    Reads up to 8 pages now and says whether they name the site.
 * - PUT  …/ia/citadas            {url, estado, nota}: contactada, ganada, descartada or null.
 */

const UA = 'Mozilla/5.0 (compatible; Minilytics/1.0)';
const MAX_BYTES = 1_000_000;
const POR_VEZ = 8;
/** A page read less than this ago isn't read again unless asked by URL. */
const VIGENCIA = 7 * 86_400_000;

interface Fila {
  url: string;
  estado: Estado | null;
  nota: string | null;
  menciona: Menciona | null;
  enlaza: number;
  razon: string | null;
  revisada: number | null;
}

async function listaDe(env: Env, site: Site) {
  const [preguntas, filas, seg] = await Promise.all([
    preguntasDe(env, site.id),
    filasDe(env, site.id),
    env.DB.prepare('SELECT url, estado, nota, menciona, enlaza, razon, revisada FROM ia_citadas WHERE site_id = ?').bind(site.id).all<Fila>(),
  ]);
  const por = new Map(seg.results.map((x) => [x.url, x]));
  return paginasCitadas(preguntas, filas, site.domain, marcasDe(site.domain, site.name)).map((c) => {
    const s = por.get(c.url);
    return {
      ...c,
      sePide: SE_PIDE.has(c.tipo),
      estado: s?.estado ?? null,
      nota: s?.nota ?? null,
      menciona: s?.menciona ?? null,
      enlaza: !!s?.enlaza,
      razon: s?.razon ?? null,
      revisada: s?.revisada ?? null,
    };
  });
}

export async function iaCitadas(c: Context<AppEnv>) {
  const paginas = await listaDe(c.env, c.get('site'));
  const n = (f: (p: (typeof paginas)[number]) => boolean) => paginas.filter(f).length;
  return c.json({
    resumen: {
      paginas: paginas.length,
      porContactar: n((p) => p.sePide && p.menciona === 'no' && !p.estado),
      sinRevisar: n((p) => p.sePide && !p.revisada && p.estado !== 'descartada'),
      teMencionan: n((p) => p.menciona === 'si'),
      contactadas: n((p) => p.estado === 'contactada'),
      ganadas: n((p) => p.estado === 'ganada'),
    },
    paginas,
    nota: 'Salen de la última respuesta de cada asistente. sinTi = respuestas que citan la página y no te nombran. menciona no_se = no se pudo leer: ábrela antes de escribirle a alguien.',
  });
}

async function leer(url: string): Promise<{ html: string; cortada: boolean } | { error: string }> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') ?? '')) {
      await r.body?.cancel();
      return { error: r.ok ? 'No es una página web' : `La página contestó ${r.status}` };
    }
    const lector = r.body!.getReader();
    const deco = new TextDecoder();
    let html = '';
    let bytes = 0;
    while (true) {
      const { done, value } = await lector.read();
      if (done) return { html: html + deco.decode(), cortada: false };
      bytes += value.byteLength;
      html += deco.decode(value, { stream: true });
      if (bytes >= MAX_BYTES) {
        await lector.cancel();
        return { html, cortada: true };
      }
    }
  } catch {
    return { error: 'La página no contestó' };
  }
}

export async function iaRevisarCitadas(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<{ url?: string }>().catch(() => ({}) as { url?: string });
  const lista = await listaDe(c.env, site);
  const ahora = Date.now();
  // Contacted pages first (did they add us?), then the ones never read, then the oldest.
  const tocan = b.url
    ? lista.filter((p) => p.url === b.url)
    : lista
        .filter((p) => p.sePide && p.estado !== 'descartada' && ahora - (p.revisada ?? 0) > VIGENCIA)
        .sort((x, y) => Number(y.estado === 'contactada') - Number(x.estado === 'contactada') || (x.revisada ?? 0) - (y.revisada ?? 0));
  if (b.url && !tocan.length) return c.json({ error: 'Esa página no está en la lista de citadas' }, 404);
  const marcas = marcasDe(site.domain, site.name);
  const revisadas = await Promise.all(
    tocan.slice(0, POR_VEZ).map(async (p) => {
      const r = esPublica(p.url) ? await leer(p.url) : { error: 'No es una página pública' };
      const m = 'error' in r ? { menciona: 'no_se' as const, enlaza: false, razon: r.error } : mencionEn(r.html, site.domain, marcas, r.cortada);
      return { url: p.url, ...m, estado: estadoTras(p.estado, m.menciona) };
    }),
  );
  if (revisadas.length)
    await c.env.DB.batch(
      revisadas.map((r) =>
        c.env.DB.prepare(
          `INSERT INTO ia_citadas (site_id, url, estado, menciona, enlaza, razon, revisada, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, 'revision', ?)
           ON CONFLICT(site_id, url) DO UPDATE SET estado = excluded.estado, menciona = excluded.menciona, enlaza = excluded.enlaza, razon = excluded.razon, revisada = excluded.revisada, actualizado = excluded.actualizado`,
        ).bind(site.id, r.url, r.estado, r.menciona, r.enlaza ? 1 : 0, r.razon, ahora, ahora),
      ),
    );
  return c.json({ revisadas, faltan: Math.max(0, tocan.length - revisadas.length) });
}

export async function iaSeguirCitada(c: Context<AppEnv>) {
  const site = c.get('site');
  const b = await c.req.json<{ url?: string; estado?: string | null; nota?: string }>().catch(() => ({}) as { url?: string; estado?: string; nota?: string });
  const estado = b.estado || null;
  if (estado && !(ESTADOS as readonly string[]).includes(estado)) return c.json({ error: `estado: ${ESTADOS.join(', ')} o null` }, 400);
  if (!b.url || !(await listaDe(c.env, site)).some((p) => p.url === b.url)) return c.json({ error: 'Esa página no está en la lista de citadas' }, 404);
  const quien = (c.req.header('x-quien') || 'panel').slice(0, 40);
  await c.env.DB.prepare(
    `INSERT INTO ia_citadas (site_id, url, estado, nota, quien, actualizado) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(site_id, url) DO UPDATE SET estado = excluded.estado, nota = COALESCE(excluded.nota, nota), quien = excluded.quien, actualizado = excluded.actualizado`,
  )
    .bind(site.id, b.url, estado, typeof b.nota === 'string' ? b.nota.slice(0, 500) : null, quien, Date.now())
    .run();
  return c.json({ ok: true });
}
