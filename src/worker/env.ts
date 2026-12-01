import type { Context, Next } from 'hono';
import { esLlaveAgentes } from './agentes';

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
      (await c.env.DB.prepare('SELECT * FROM sites WHERE domain = ?').bind(ref.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).first<Site>())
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
  if (!site) return c.json({ error: faltaSitio(c) ? 'Con la llave maestra (mla_) pasa el sitio en x-sitio' : 'invalid api key' }, faltaSitio(c) ? 400 : 401);
  c.set('site', site);
  await next();
}

/** The master key came without the site: say so instead of a bare 401. */
function faltaSitio(c: Context<AppEnv>) {
  const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  return key.startsWith('mla_') && !(c.req.header('x-sitio') || c.req.query('sitio'));
}
