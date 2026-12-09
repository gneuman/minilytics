/**
 * Las herramientas de SEO del MCP (Timón). Cada una es un GET gratis de /api/v1/seo/* que ya existe: el MCP no
 * repite la lógica, la llama por dentro con la misma llave, así que contesta exactamente lo mismo que la API.
 * Lo que gasta créditos (serp, volumen, investigar, dr) o escribe (cambios, contexto, redirects) NO está aquí.
 */
import { PERIODS } from './lib/time';

/** Llama una ruta de la API con la llave de la sesión MCP. */
export type Api = (path: string) => Promise<{ status: number; body: unknown }>;

export class SeoToolError extends Error {}

const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const limit = (def: number, max: number) => ({ type: 'integer', minimum: 1, maximum: max, default: def, description: `Max rows (default ${def}, max ${max}).` });
const sinArgs = { type: 'object', properties: {}, additionalProperties: false };

export const SEO_TOOLS = [
  {
    name: 'seo_next',
    title: 'Timón: next SEO step',
    description:
      'START HERE for any SEO work. The one step to do now on this site and up to 5 jobs, each with who does it (timon = you, persona = a person on the team decides). Steps in order: contexto (no business context or older than 90 days), desbloquear (pages Google cannot read), mejorar (Search Console opportunities on pages that already rank), crear (articles of the plan to approve, publish or write). Pages changed less than 28 days ago go last: they are being measured. Route each job with the timon prompts: desbloquear → timon_tecnico, mejorar → timon_desarrollo, crear → timon_creacion.',
    inputSchema: sinArgs,
    annotations: readOnly('Timón: next SEO step'),
  },
  {
    name: 'seo_context',
    title: 'Business context',
    description: 'The business context written for SEO: what the site sells, to whom, in which country, conversion pages, competitors and goals. Every SEO decision reads it. null means nobody wrote it yet: ask the person, never invent it.',
    inputSchema: { type: 'object', properties: { versions: { type: 'boolean', default: false, description: 'Also list the last 20 versions (date, who, length).' } }, additionalProperties: false },
    annotations: readOnly('Business context'),
  },
  {
    name: 'seo_summary',
    title: 'Search Console summary',
    description:
      'Google Search Console for the site: clicks, impressions, CTR and position for the period vs the previous one, top searches and top pages (each with clicks, impressions, CTR and position; pages with 301s carry their old URLs in hijos), Domain Rating (Ahrefs, cached) and tracked positions. error "no-property" means Search Console is not connected for this site: stop and say so.',
    inputSchema: {
      type: 'object',
      properties: { period: { type: 'string', enum: PERIODS.filter((p) => p !== 'custom'), default: '90d' }, limit: limit(50, 300) },
      additionalProperties: false,
    },
    annotations: readOnly('Search Console summary'),
  },
  {
    name: 'seo_opportunities',
    title: 'SEO opportunities',
    description:
      'Pages and searches worth working on, from Search Console: casi_primera (position 4-15), ctr_bajo (many impressions, few clicks), se_apaga (losing clicks) and canibalizacion (two URLs for one search), each with clicsExtra, an estimate (not a promise) of monthly clicks to gain.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 7, maximum: 90, default: 28, description: 'Window in days.' },
        brands: { type: 'array', maxItems: 20, items: { type: 'string' }, description: 'Brand names to leave out of the searches (e.g. the site\'s own brand).' },
        limit: limit(20, 100),
      },
      additionalProperties: false,
    },
    annotations: readOnly('SEO opportunities'),
  },
  {
    name: 'seo_indexing',
    title: 'Indexing status',
    description: 'Each URL\'s latest indexing check (last 120 days) with a label: arreglar (Google cannot read it, fix first), revisar, esperado (out on purpose, like a 301) or indexada, and Google\'s reason.',
    inputSchema: sinArgs,
    annotations: readOnly('Indexing status'),
  },
  {
    name: 'seo_changes',
    title: 'Logged changes and their result',
    description: 'Changes logged on the site (URL, day, what changed, target search) and their measurement: clicks, impressions and position 28 days before vs 28 days after. Do not touch a URL whose measurement has not arrived yet.',
    inputSchema: sinArgs,
    annotations: readOnly('Logged changes'),
  },
  {
    name: 'seo_positions',
    title: 'Tracked positions',
    description: 'Positions of the tracked keywords for the site (already collected; this does not run new searches).',
    inputSchema: sinArgs,
    annotations: readOnly('Tracked positions'),
  },
  {
    name: 'seo_redirects',
    title: 'Redirects (301)',
    description: 'The site\'s 301 redirects known to Minilytics (from → to, since when). Search Console data of an old URL adds up in its final destination.',
    inputSchema: sinArgs,
    annotations: readOnly('Redirects'),
  },
  {
    name: 'seo_plan',
    title: 'Content plan',
    description: 'The month\'s content plan: its articles with their state (borrador, cambios, aprobado, publicado) and the next one to work on. A person approves each article before it is published.',
    inputSchema: sinArgs,
    annotations: readOnly('Content plan'),
  },
] as const;

export const SEO_TOOL_NAMES = new Set<string>(SEO_TOOLS.map((t) => t.name));

const int = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Math.max(min, Math.min(max, v !== undefined && v !== null && Number.isFinite(n) ? Math.floor(n) : def));
};

/** La ruta de la API que contesta cada herramienta. Exportada para probarla sin red. */
export function rutaDe(name: string, a: Record<string, unknown>): string {
  const q = new URLSearchParams();
  switch (name) {
    case 'seo_next':
      return '/api/v1/seo/siguiente';
    case 'seo_context':
      return a.versions === true ? '/api/v1/seo/contexto?versiones=1' : '/api/v1/seo/contexto';
    case 'seo_summary': {
      const period = typeof a.period === 'string' ? a.period : '90d';
      if (period === 'custom' || !(PERIODS as readonly string[]).includes(period)) throw new SeoToolError(`Unknown period "${period}".`);
      q.set('period', period);
      q.set('limite', String(int(a.limit, 50, 1, 300)));
      return `/api/v1/seo/resumen?${q}`;
    }
    case 'seo_opportunities': {
      q.set('dias', String(int(a.days, 28, 7, 90)));
      q.set('limite', String(int(a.limit, 20, 1, 100)));
      const marcas = Array.isArray(a.brands) ? a.brands.filter((m): m is string => typeof m === 'string' && !!m.trim()).slice(0, 20) : [];
      if (marcas.length) q.set('marca', marcas.map((m) => m.trim()).join(','));
      return `/api/v1/seo/oportunidades?${q}`;
    }
    case 'seo_indexing':
      return '/api/v1/seo/indexacion';
    case 'seo_changes':
      return '/api/v1/seo/cambios';
    case 'seo_positions':
      return '/api/v1/seo/posiciones';
    case 'seo_redirects':
      return '/api/v1/seo/redirects';
    case 'seo_plan':
      return '/api/v1/seo/plan';
  }
  throw new SeoToolError(`Unknown tool "${name}".`);
}

export async function callSeoTool(api: Api, name: string, a: Record<string, unknown>): Promise<unknown> {
  const r = await api(rutaDe(name, a));
  if (r.status >= 200 && r.status < 300) return r.body;
  const msg = r.body && typeof r.body === 'object' && 'error' in r.body ? String((r.body as { error: unknown }).error) : `HTTP ${r.status}`;
  if (msg === 'no-property') throw new SeoToolError('no-property: Search Console is not connected for this site (add Minilytics\' service account to the property). Say so and stop; do not invent data.');
  throw new SeoToolError(msg);
}
