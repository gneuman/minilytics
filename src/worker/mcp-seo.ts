/**
 * Las herramientas de SEO del MCP (Timón). Cada una es un GET gratis de /api/v1/seo/* que ya existe: el MCP no
 * repite la lógica, la llama por dentro con la misma llave, así que contesta exactamente lo mismo que la API.
 * Lo que gasta créditos (serp, volumen, investigar, dr) NO está aquí. Lo único que escribe es la meta del negocio
 * (seo_save_context), que guarda una versión nueva sin borrar las anteriores: así no se pregunta lo mismo dos veces.
 */
import { PERIODS } from './lib/time';

/** Llama una ruta de la API con la llave de la sesión MCP. */
export type Api = (path: string, init?: { method: 'PUT' | 'POST'; body: unknown }) => Promise<{ status: number; body: unknown }>;

export class SeoToolError extends Error {}

const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const limit = (def: number, max: number) => ({ type: 'integer', minimum: 1, maximum: max, default: def, description: `Max rows (default ${def}, max ${max}).` });
const sinArgs = { type: 'object', properties: {}, additionalProperties: false };

export const SEO_TOOLS = [
  {
    name: 'seo_next',
    title: 'Timón: next SEO step',
    description:
      'START HERE for any SEO work. The one step to do now on this site and up to 5 jobs, each with who does it (timon = you, persona = a person on the team decides). Steps in order: contexto (no business context or older than 90 days), desbloquear (pages Google cannot read), ia (the site is below level 4 of 5 for AI assistants: the missing fixes in order, from the free checker at gabrielneuman.com/artefactos/lee-tu-sitio-la-ia/; persona jobs are decisions for the owner (which AI bots get in, what AI may do with the content)), mejorar (Search Console opportunities on pages that already rank), crear (articles of the plan to approve, publish or write). Pages changed less than 28 days ago go last: they are being measured. Route each job with the timon prompts: desbloquear → timon_tecnico, ia → timon_tecnico, mejorar → timon_desarrollo, crear → timon_creacion.',
    inputSchema: sinArgs,
    annotations: readOnly('Timón: next SEO step'),
  },
  {
    name: 'seo_context',
    title: 'Business meta (context)',
    description: 'The business meta: the research done once per business (offer, customer and their words, competitors, proof, story and voice, topic clusters, authors, money pages, goals, pending). Read it BEFORE asking the person anything: never ask again what is already here. null means it was never written: build it (see the timon_creacion prompt) and save it with seo_save_context.',
    inputSchema: { type: 'object', properties: { versions: { type: 'boolean', default: false, description: 'Also list the last 20 versions (date, who, length).' } }, additionalProperties: false },
    annotations: readOnly('Business context'),
  },
  {
    name: 'seo_save_context',
    title: 'Save business meta',
    description:
      'Save a new version of the business meta (the full markdown text, with the section titles of the timon_creacion prompt). Older versions are kept. Use it the first time a business uses Timón, and whenever you learn something new (a proof, a customer phrase, a competitor), so nobody is asked the same thing twice. Send the WHOLE meta, not just the new part. What only the owner decides (offer, prices, claims) needs their approval before saving.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', minLength: 40, maxLength: 20000, description: 'The complete business meta in markdown.' } },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: { title: 'Save business meta', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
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
      'Pages and searches worth working on, from Search Console: casi_primera (position 4-15), ctr_bajo (many impressions, few clicks), se_apaga (losing clicks) and canibalizacion (two URLs for one search), each with clicsExtra, an estimate (not a promise) of monthly clicks to gain. Ordered by nivel first (3 = a page that sells, 2 = a topic of the ideal customer, 1 = neutral, 0 = searches that never buy here) and then by clicsExtra, when the site has its buyer set (orden = comprador). Work from the top; leave nivel 0 alone.',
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
    description: 'Changes logged on the site (URL, day, what changed, target search) and their measurement: clicks, impressions and position 28 days before vs 28 days after. resultado: subio, bajo, igual or poco_trafico (too few clicks to judge: never say it worked or failed). actualizaciones lists Google updates in the measured days: say so before crediting or blaming the change. Do not touch a URL whose measurement has not arrived yet.',
    inputSchema: sinArgs,
    annotations: readOnly('Logged changes'),
  },
  {
    name: 'seo_weekly',
    title: 'Week by week',
    description:
      'Complete Monday-to-Sunday weeks: Search Console clicks split into brand and non-brand searches, visits from AI assistants (ChatGPT, Gemini, Perplexity, Copilot, Claude) by referrer, and on each week the changes logged on the site and Google updates. Ends with the last 4 weeks against the 4 before. Free: no DataForSEO credits.',
    inputSchema: {
      type: 'object',
      properties: {
        weeks: { type: 'integer', minimum: 2, maximum: 26, description: 'Weeks to show (default 12).' },
        brands: { type: 'array', items: { type: 'string' }, description: 'Extra brand words besides the domain name (e.g. the owner\'s name).' },
      },
      additionalProperties: false,
    },
    annotations: readOnly('Week by week'),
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
    case 'seo_weekly': {
      q.set('semanas', String(int(a.weeks, 12, 2, 26)));
      const marcas = Array.isArray(a.brands) ? a.brands.filter((m): m is string => typeof m === 'string' && !!m.trim()).slice(0, 20) : [];
      if (marcas.length) q.set('marca', marcas.map((m) => m.trim()).join(','));
      return `/api/v1/seo/semanas?${q}`;
    }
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
  if (name === 'seo_save_context') {
    const text = typeof a.text === 'string' ? a.text.trim() : '';
    if (text.length < 40) throw new SeoToolError('"text" is required: the whole business meta in markdown (at least 40 characters).');
    if (text.length > 20000) throw new SeoToolError('"text" is too long (max 20,000 characters). Keep the meta short: it is read on every task.');
    const r = await api('/api/v1/seo/contexto', { method: 'PUT', body: { texto: text } });
    if (r.status >= 200 && r.status < 300) return { ok: true, saved: r.body };
    throw new SeoToolError(r.body && typeof r.body === 'object' && 'error' in r.body ? String((r.body as { error: unknown }).error) : `HTTP ${r.status}`);
  }
  const r = await api(rutaDe(name, a));
  if (r.status >= 200 && r.status < 300) return r.body;
  const msg = r.body && typeof r.body === 'object' && 'error' in r.body ? String((r.body as { error: unknown }).error) : `HTTP ${r.status}`;
  if (msg === 'no-property') throw new SeoToolError('no-property: Search Console is not connected for this site (add Minilytics\' service account to the property). Say so and stop; do not invent data.');
  throw new SeoToolError(msg);
}
