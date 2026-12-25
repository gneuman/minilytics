import type { Context, Next } from 'hono';
import { esLlaveAgentes } from './agentes';
import { anotarFilas, contarFilas, revisarFilas, yaContado } from './lib/filas-leidas';
import { idLlave, revisarTope } from './lib/tope-llave';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Dashboard login password (set with `wrangler secret put ADMIN_PASSWORD`). */
  ADMIN_PASSWORD: string;
  /** Random string used to sign the login cookie (`wrangler secret put SESSION_SECRET`). */
  SESSION_SECRET: string;
  /** Optional: Google service account JSON key with access to Search Console (`wrangler secret put GSC_SERVICE_ACCOUNT`). */
  GSC_SERVICE_ACCOUNT?: string;
  /** Optional: Ahrefs API v3 key for the free Domain Rating endpoint (`wrangler secret put AHREFS_API_KEY`). */
  AHREFS_API_KEY?: string;
  /** Optional: DataForSEO API login and password (secrets). Only Minilytics talks to DataForSEO. */
  DATAFORSEO_LOGIN?: string;
  DATAFORSEO_PASSWORD?: string;
  /** Optional: monthly DataForSEO spend cap in USD (default 20). */
  DATAFORSEO_MONTHLY_BUDGET?: string;
  /** Optional: the Dream 100's token to review the plan's drafts (`wrangler secret put REVISOR_TOKEN`, 32+ chars). See revision.ts. */
  REVISOR_TOKEN?: string;
}

export interface Site {
  id: string;
  name: string;
  domain: string;
  timezone: string;
  currency: string;
  api_key: string;
  dodo_webhook_secret: string | null;
  stripe_webhook_secret: string | null;
  /** Search Console property ("sc-domain:example.com" or "https://example.com/"); null = match the domain. */
  gsc_property?: string | null;
  /** Client who owns this site (sees it read-only); null = the admin's own site. */
  client_id?: string | null;
  /** Place in the custom order of the websites list (null = after the ordered ones, by creation). */
  position?: number | null;
  pinned?: number;
  /** 0 = SEO off: nothing that costs DataForSEO runs on this site (INT-2288). */
  seo_activo?: number;
  /** 1 = AutoridadPro Starter on: its prompts and the post analysis show up in this site's connector (GRO-1199). */
  starter_activo?: number;
  /** Token del panel público de solo lectura (/share/<token>); null = no se comparte. */
  share_token?: string | null;
  created_at: number;
}

/** Who is logged in to the dashboard: the admin, or a client who only sees their own sites. */
export type Who = { role: 'admin' } | { role: 'client'; clientId: string; name: string };

export type AppEnv = { Bindings: Env; Variables: { site: Site; who: Who } };

const siteCache = new Map<string, { site: Site | null; at: number }>();

/** Sites change rarely; cache them per isolate so ingestion costs one fewer read per event. */
export async function getSite(db: D1Database, id: string): Promise<Site | null> {
  const hit = siteCache.get(id);
  if (hit && Date.now() - hit.at < 60_000) return hit.site;
  const site = await db.prepare('SELECT * FROM sites WHERE id = ?').bind(id).first<Site>();
  siteCache.set(id, { site, at: Date.now() });
  return site;
}

export function forgetSite(id: string) {
  siteCache.delete(id);
}

/**
 * Resolve the site from `Authorization: Bearer <key>`, or null. Two keys work:
 *  - a site's own key (`ml_…`): that site;
 *  - the master key (the agents key, `mla_…`): any site, named in `x-sitio` (or `?sitio=`) by id or domain.
 * Every API route reads, writes and ingests through here, so the master key works on all of them
 * (Gabriel, 2026-12-01: «necesito poder ver TODOS los sitios con mi API maestra»).
 */
export async function siteFromApiKey(c: Context<AppEnv>): Promise<Site | null> {
  const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!key) return null;
  if (key.startsWith('mla_')) {
    if (!(await esLlaveAgentes(c.env, key))) return null;
    const ref = (c.req.header('x-sitio') || c.req.query('sitio') || '').trim().toLowerCase();
    if (!ref) return null;
    return (
      (await getSite(c.env.DB, ref)) ??
      (await c.env.DB.prepare('SELECT * FROM sites WHERE domain = ? ORDER BY created_at LIMIT 1').bind(ref.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).first<Site>())
    );
  }
  return c.env.DB.prepare('SELECT * FROM sites WHERE api_key = ?').bind(key).first<Site>();
}

/**
 * Middleware for the API-key endpoints (/api/v1/read/*, /summary, /events).
 * Loads the site from the Bearer key into `c.set('site')` — the same variable
 * `loadSite` uses — so `makeCtx(c)` and the stats functions work unchanged.
 */
export async function requireApiKey(c: Context<AppEnv>, next: Next) {
  const site = await siteFromApiKey(c);
  if (!site) return sinSitio(c);
  // Todo loop tiene tope (INT-2426): la API lo exige, no solo el documento. Ver lib/tope-llave.ts.
  const llave = c.req.header('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  const tope = await revisarTope(c.env.DB, llave, site.id);
  if (!tope.ok) {
    c.header?.('Retry-After', String(tope.segundos));
    return c.json({ error: tope.motivo }, 429);
  }
  c.set('site', site);
  const id = await idLlave(llave);
  return conTopeFilas(c, id, site.id, next);
}

/**
 * Tope por FILAS leídas (lib/filas-leidas.ts) alrededor de una llamada: revisa lo gastado hoy por
 * `llave` y por todos, cuenta lo que lee la llamada y lo anota al final. El límite de D1 es de toda la
 * cuenta y al pasarlo cae también la agenda. Lo usan el API con llave y el tablero (llave «panel»).
 */
export async function conTopeFilas(c: Context<AppEnv>, llave: string, sitio: string, next: Next) {
  // Una llamada interna (el MCP llama al API por dentro) ya la cuenta la llamada de afuera.
  if (yaContado(c.env.DB)) return next();
  const real = c.env.DB;
  const filas = await revisarFilas(real, llave);
  if (!filas.ok) {
    c.header?.('Retry-After', String(filas.segundos));
    return c.json({ error: filas.motivo }, 429);
  }
  const acc = { filas: 0 };
  c.env = { ...c.env, DB: contarFilas(real, acc) };
  try {
    await next();
  } finally {
    c.env = { ...c.env, DB: real };
    // Si anotar falla, la llamada ya se respondió: va a los logs, no se traga en silencio.
    await anotarFilas(real, llave, sitio, acc.filas).catch((e) => console.error('anotarFilas', e));
  }
}

/**
 * Why no site came out of the key, with its own status: a bad key is 401; the master key without
 * x-sitio is 400; the master key with a site that doesn't exist is 404. Never a bare 401 for those.
 */
export async function sinSitio(c: Context<AppEnv>) {
  const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  if (key.startsWith('mla_') && (await esLlaveAgentes(c.env, key))) {
    const ref = c.req.header('x-sitio') || c.req.query('sitio');
    if (!ref) return c.json({ error: 'Con la llave maestra (mla_) pasa el sitio en x-sitio' }, 400);
    return c.json({ error: `No existe el sitio «${ref}»` }, 404);
  }
  return c.json({ error: 'invalid api key' }, 401);
}
