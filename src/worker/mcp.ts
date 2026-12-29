import type { Context } from 'hono';
import type { AppEnv, Env, Site } from './env';
import { currencyDecimals } from './payments';
import { breakdown, customers, funnel, overview, parseFilters, realtime, visitorProfile, visitors, type Ctx, type FunnelStep } from './stats';
import { PERIODS, resolveRange, tzOffset } from './lib/time';
import { BOT_GROUPS, BotFilterError, botSummary } from './bots';
import { precioPara, seoActivo } from './creditos';
import { correr } from './flujos';
import { leerReporte, listarReportes } from './reportes';
import { MAXIMO_SALUD_USD } from './salud';
import { randomId } from './lib/crypto';
import { cacheSet } from './seo';
import { SEO_TOOLS, SEO_TOOL_NAMES, SeoToolError, callSeoTool, type Api } from './mcp-seo';
import { TIMON_PROMPTS } from './timon-skills.gen';
import { AI_TOOLS, AI_TOOL_NAMES, AiToolError, callAiTool } from './mcp-ia';
import { CEREBRO_TOOLS, CEREBRO_TOOL_NAMES, CerebroToolError, callCerebroTool } from './mcp-cerebro';
import { STARTER_PROMPTS } from './starter-skills.gen';
import { STARTER_TOOLS, STARTER_TOOL_NAMES, StarterError, callStarterTool, starterActivo } from './starter';

/**
 * Minilytics como servidor MCP (Streamable HTTP, sin estado, respuestas JSON) en POST /mcp: un asistente de IA lee
 * la analítica y los ingresos de UN sitio. El sitio sale de la llave, nunca de un parámetro (INT-2286, camino 1):
 * la llave del sitio (ml_…), o la llave maestra de agentes (mla_…) con el sitio en x-sitio. Todo es de solo lectura
 * (salvo run_site_audit, que cobra créditos solo tras quote_site_audit y el sí de la persona) y los resultados van acotados para que un chat no jale tablas enormes (ni gaste lecturas de D1).
 *
 * Portado de surendrapandar/minilytics (MIT), commits da22a80 y c801d5f: herramientas, forma de los resultados y
 * JSON-RPC. Sin OAuth ni tokens personales: aquí la identidad es la llave del sitio.
 */

const SERVER_VERSION = '1.2.0-gnb';
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LATEST = '2025-06-18';

const INSTRUCTIONS = `Minilytics is the site owner's web analytics with revenue attribution: it links each payment (Stripe, Dodo Payments or its API) to the visitor and traffic source that brought it. This connection is for one website: the one its key belongs to.
- Marketing brain: before any marketing work (content, offers, campaigns, growth ideas) call cerebro_next. It says the goal (a number and a date, set only by the owner), the one test running now, the ideas and what to do next. One test at a time; tests are logged before they go out; the judge (cerebro_verdict) decides what worked.
- Periods: today, yesterday, 24h, 48h, 7d, 30d (default), 90d, 12m, all, or custom with from/to dates (YYYY-MM-DD, inclusive, in the site's timezone).
- Money is in major units of the site's currency (e.g. 199.00 MXN). Refunds are negative.
- "visitors" are unique people, "sessions" are visits. Bounce = a visit with one pageview and no goal.
- Filters (optional object) narrow everything to matching visits, e.g. {"source":"Google"}, {"country":"MX"}, {"utm_campaign":"launch"}, {"page":"/precios"}, {"goal":"signup"}. Use "" to match an empty value.
- Prefer short periods and small limits; for "which X made money" use get_breakdown and sort by revenue.
- get_overview's series also lists, per bucket, the changes logged on the site (cambios), so traffic spikes can be explained.
- Technical SEO audit (site health: 27 checks on up to 20 pages, mobile speed and backlinks): get_site_audit reads the latest one for free. Running a new one can cost the owner's credits, so run_site_audit only works with a quote_id from quote_site_audit (valid 15 minutes, one use): tell the user the price and their balance, and call run_site_audit only after they say yes. One audit per month.
- Crawler traffic (Googlebot, GPTBot, ClaudeBot, ChatGPT-User...) is separate from human visitors: use get_bot_traffic. It is only recorded when the site's server reports it; 0 usually means that isn't set up (site settings → Bot analytics in the dashboard).

SEO (Timón): for any SEO work, call seo_next first and follow the "timon" prompt. Work is split in four parts that never mix: timon_tecnico (Google can read the page), timon_desarrollo (the site is ordered so each page wins its search), timon_creacion (every new page goes through its 8 steps, with EEAT) and timon_autoridad (the team's knowledge turned into proof, content and outside mentions). timon_marca (outside SEO, needed to build: brand kit and design system once per business, and each page's design) and timon_rutinas (daily, weekly and monthly routines). Every decision answers two questions: which search does this page win, and does it show experience, expertise, authority and trust. All seo_* tools are free; only seo_save_context writes (a new version of the business meta, older ones kept). Read seo_context before asking the person anything and save what you learn there, so nobody is asked twice. Anything that spends credits, publishes, redirects or deletes needs a person's yes. Never invent figures, clients, testimonials or authors. Write in the site's language (Spanish for these sites).`;

const STARTER_INSTRUCTIONS = `AutoridadPro Starter («Una llamada, una semana») is on for this site: the owner's recorded calls of the week become the week's content in 5 steps. Start with the "starter" prompt and follow its steps in order (starter_viernes, starter_estrellas, starter_video_largo, starter_semana, starter_programar). The calls are read through the owner's call connector (Zoom, Fireflies or Fathom), never stored. Only the post analysis costs credits: quote_post_analysis first, tell the person the price, run_post_analysis only after they say yes.`;

// ---------- tool definitions (JSON Schema)

const PERIOD = { type: 'string', enum: PERIODS, default: '30d', description: 'Time period. "custom" needs from/to.' };
const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const FILTER_KEYS = [
  'channel', 'source', 'referrer_domain', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref',
  'country', 'region', 'city', 'browser', 'os', 'device', 'entry_page', 'exit_page', 'hostname', 'page', 'goal',
];
const FILTERS = {
  type: 'object',
  description: 'Only count visits matching all of these. country is a 2-letter code; page/entry_page/exit_page are paths like /pricing; goal is a goal name.',
  properties: Object.fromEntries(FILTER_KEYS.map((k) => [k, { type: 'string' }])),
  additionalProperties: false,
};
const RANGE_PROPS = { period: PERIOD, from: { ...DATE, description: 'Start date for period=custom.' }, to: { ...DATE, description: 'End date (inclusive) for period=custom.' } };
const limit = (def: number, max: number) => ({ type: 'integer', minimum: 1, maximum: max, default: def, description: `Max rows (default ${def}, max ${max}).` });
export const DIMENSIONS = [
  'source', 'channel', 'referrer', 'campaign', 'keyword', 'utm_source', 'utm_medium', 'utm_content', 'ref',
  'page', 'entry_page', 'exit_page', 'exit_link', 'goal', 'hostname',
  'country', 'region', 'city', 'browser', 'os', 'device',
];

const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

export const TOOLS = [
  {
    name: 'get_overview',
    title: 'Traffic & revenue overview',
    description:
      'Headline numbers for a period compared with the previous period of the same length: visitors, sessions, pageviews, bounce rate, average visit duration, revenue, payments, customers, conversion rate, revenue per visitor. Also a time series (hour/day/week/month buckets in site time) where each bucket has visitors, pageviews, revenue, payments and the changes logged that day (cambios: what changed on the site, e.g. a new page, a price change or a post). With compare=true each bucket also has prevVisitors for the matching bucket of the previous period. Plus how many people are online now.',
    inputSchema: {
      type: 'object',
      properties: {
        ...RANGE_PROPS,
        granularity: { type: 'string', enum: ['hour', 'day', 'week', 'month'], description: 'Bucket size of the series (picked automatically if omitted).' },
        compare: { type: 'boolean', default: false, description: 'Add the previous period\'s visitors to each bucket of the series (prevVisitors), for side-by-side trends. Totals for the previous period are always included.' },
        filters: FILTERS,
      },
      additionalProperties: false,
    },
    annotations: readOnly('Traffic & revenue overview'),
  },
  {
    name: 'get_breakdown',
    title: 'Top sources, pages, countries…',
    description:
      'Visitors, pageviews, revenue and paying customers grouped by one dimension, sorted by visitors. Use it for "where does traffic / money come from", top pages, top countries, devices, UTM campaigns, goals (custom events) and outbound links (exit_link). For source, "extra" is the referrer domain; for region/city it is the country.',
    inputSchema: {
      type: 'object',
      properties: {
        dimension: { type: 'string', enum: DIMENSIONS, description: 'What to group by.' },
        ...RANGE_PROPS,
        filters: FILTERS,
        sort: { type: 'string', enum: ['visitors', 'revenue'], default: 'visitors' },
        limit: limit(20, 100),
      },
      required: ['dimension'],
      additionalProperties: false,
    },
    annotations: readOnly('Breakdown by dimension'),
  },
  {
    name: 'get_realtime',
    title: 'Live visitors',
    description: 'Who is on the site right now (active in the last 5 minutes: page, location, source, device) and the pageviews, goals and payments of the last 30 minutes.',
    inputSchema: { type: 'object', properties: { limit: limit(25, 100) }, additionalProperties: false },
    annotations: readOnly('Live visitors'),
  },
  {
    name: 'list_customers',
    title: 'Customers & their journey',
    description: 'Payments in the period, newest first, each with the buyer (name/email if known), amount, whether it was a renewal, and where that customer came from (source, channel, campaign, ref, country, device, landing page, number of visits before paying).',
    inputSchema: { type: 'object', properties: { ...RANGE_PROPS, filters: FILTERS, limit: limit(25, 100) }, additionalProperties: false },
    annotations: readOnly('Customers'),
  },
  {
    name: 'list_visitors',
    title: 'Recent visitors',
    description: 'Visitors seen in the period, most recent first: visits, pageviews, time on site, source, location, device, identity if known, and total spent.',
    inputSchema: { type: 'object', properties: { ...RANGE_PROPS, filters: FILTERS, limit: limit(25, 100) }, additionalProperties: false },
    annotations: readOnly('Visitors'),
  },
  {
    name: 'get_visitor',
    title: 'One visitor’s full history',
    description: 'Everything one visitor did: identity, every visit with its source, the pages and goals in order, and their payments. visitor_id comes from list_visitors, list_customers or get_realtime.',
    inputSchema: { type: 'object', properties: { visitor_id: { type: 'string' } }, required: ['visitor_id'], additionalProperties: false },
    annotations: readOnly('Visitor profile'),
  },
  {
    name: 'list_funnels',
    title: 'Funnels',
    description: 'The conversion funnels set up for the site (ordered page or goal steps).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly('Funnels'),
  },
  {
    name: 'get_funnel',
    title: 'Funnel conversion',
    description: 'How many visitors reached each step of a funnel in order during the period, with step-to-step and overall conversion. Pass a saved funnel_id, or your own steps (2-10) to test any path.',
    inputSchema: {
      type: 'object',
      properties: {
        funnel_id: { type: 'string', description: 'A funnel from list_funnels.' },
        steps: {
          type: 'array',
          minItems: 2,
          maxItems: 10,
          description: 'Ad-hoc steps instead of funnel_id. Page paths support * wildcards, e.g. /blog/*.',
          items: { type: 'object', properties: { type: { type: 'string', enum: ['page', 'goal'] }, value: { type: 'string' } }, required: ['type', 'value'], additionalProperties: false },
        },
        ...RANGE_PROPS,
        filters: FILTERS,
      },
      additionalProperties: false,
    },
    annotations: readOnly('Funnel conversion'),
  },
  {
    name: 'get_bot_traffic',
    title: 'Crawler traffic',
    description:
      'Requests from crawlers and AI bots (separate from human visitors): total requests, the bots (e.g. GPTBot, ClaudeBot, ChatGPT-User, Googlebot) with their category and how many pages each read, the most-crawled pages, a requests-per-bucket trend and the latest crawls. Only recorded when the site\'s server reports crawler requests to Minilytics; all zeros usually means that is not set up yet. Bot names come from user agents and are not verified.',
    inputSchema: {
      type: 'object',
      properties: {
        ...RANGE_PROPS,
        granularity: { type: 'string', enum: ['hour', 'day', 'week', 'month'], description: 'Bucket size of the trend (picked automatically if omitted).' },
        group: {
          type: 'string',
          enum: ['answers', 'indexing', 'training', 'other'],
          description: 'answers = AI assistants fetching a page for a user (ChatGPT-User, Claude-User, Perplexity-User); indexing = AI search and search engines; training = AI training crawlers (GPTBot, ClaudeBot, Bytespider); other = SEO tools, link previews, unknown bots.',
        },
        bots: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Only these bot names, as returned in "bots".' },
        pages: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Only these paths, e.g. ["/pricing", "/llms.txt"].' },
        limit: limit(20, 100),
      },
      additionalProperties: false,
    },
    annotations: readOnly('Crawler traffic'),
  },
  {
    name: 'get_site_audit',
    title: 'Latest technical SEO audit',
    description:
      'The latest technical SEO audit of the site (monthly "Salud del sitio"): how many pages were crawled, the problems found grouped by kind from most to least serious (broken, blocked or erroring pages, redirect chains and loops, broken internal links, noindex, canonical conflicts, duplicate or thin content, titles, descriptions, headings, images without alt, slow responses), mobile speed of key pages (Lighthouse) and backlinks vs the month before. Free: it only reads a saved report. If there is none, use quote_site_audit.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly('Latest technical SEO audit'),
  },
  {
    name: 'quote_site_audit',
    title: 'Price of a new technical SEO audit',
    description:
      'Before running a new technical SEO audit: what it would cost the owner in credits (USD; the maximum is taken up front and what is not used comes back), their current credit balance, whether it covers it, whether SEO is switched on for the site and whether this month\'s audit already exists (then running again costs nothing and just returns it). Free: it spends nothing. When it can run, it returns a quote_id (valid 15 minutes, one use) that run_site_audit requires: show the price to the user and only use it after they agree.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly('Price of a new technical SEO audit'),
  },
  {
    name: 'run_site_audit',
    title: 'Run a technical SEO audit (uses credits)',
    description:
      'Runs this month\'s technical SEO audit and returns it. COSTS the owner\'s credits. It needs the quote_id of a quote_site_audit made in the last 15 minutes for this site, and only after the user agreed to the quoted price: each quote works once. It refuses, without charging, if the quote is missing, expired or used, the price went up or the credits no longer cover it. If this month\'s audit already exists it is returned without a quote and without charging.',
    inputSchema: {
      type: 'object',
      properties: { quote_id: { type: 'string', description: 'The quote_id from quote_site_audit, once the user agreed to its price.' } },
      additionalProperties: false,
    },
    // destructiveHint: it spends money, so MCP clients ask the person before calling it.
    annotations: { title: 'Run a technical SEO audit (uses credits)', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
] as const;

// ---------- shaping results for an AI (readable dates, money in major units, nothing huge)

const TIME_KEYS = new Set(['ts', 'started_at', 'last_seen_at', 'last_seen', 'first_seen', 'created_at', 'now']);
const MONEY_KEYS = new Set(['amount', 'spent', 'revenue', 'revenuePerVisitor']);
const DURATION_KEYS = new Set(['duration', 'avgDuration']); // stored in ms, shown in seconds
const DROP_KEYS = new Set(['site_id', 'lat', 'lon', 'api_key', 'dodo_webhook_secret', 'stripe_webhook_secret', 'share_token', 'payload', 'owner_id']);

export function humanize(value: unknown, decimals: number): unknown {
  if (Array.isArray(value)) return value.map((v) => humanize(v, decimals));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (DROP_KEYS.has(k) || v === null || v === undefined) continue;
    if (TIME_KEYS.has(k) && typeof v === 'number') out[k] = new Date(v).toISOString();
    else if (MONEY_KEYS.has(k) && typeof v === 'number') out[k] = round(v / 10 ** decimals, decimals);
    else if (DURATION_KEYS.has(k) && typeof v === 'number') out[k] = Math.round(v / 1000);
    else if (k === 'props' && typeof v === 'string') out[k] = safeJson(v);
    else out[k] = humanize(v, decimals);
  }
  return out;
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (n: number) => round(n * 100, 2);
const change = (cur: number, prev: number) => (prev ? pct((cur - prev) / prev) : null);
function safeJson(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

// ---------- technical SEO audit (Salud del sitio): read free, run with credits

/** This site's latest audit, and whether it belongs to the current month. */
async function ultimaAuditoria(env: Env, site: Site) {
  const r = (await listarReportes(env, site.id)).find((x) => x.tipo === 'salud');
  return r ? { ...r, esteMes: r.fecha >= `${new Date().toISOString().slice(0, 7)}-01` } : null;
}

const COTIZACION = 'mcp:cotizacion:';
export const VIGENCIA_COTIZACION_MS = 15 * 60_000;

/** Takes a quote once: it's deleted as it's read, so two calls can't spend the same yes. */
async function usarCotizacion(env: Env, id: string): Promise<{ site: string; precio: number } | null> {
  const r = await env.DB.prepare('DELETE FROM seo_cache WHERE key = ? RETURNING value, fetched_at').bind(COTIZACION + id).first<{ value: string; fetched_at: number }>();
  if (!r || Date.now() - r.fetched_at > VIGENCIA_COTIZACION_MS) return null;
  try {
    return JSON.parse(r.value);
  } catch {
    return null;
  }
}

/** What a new audit would cost this site's owner and whether it can run, without spending anything. */
export async function cotizarAuditoria(env: Env, site: Site) {
  const ultima = await ultimaAuditoria(env, site);
  const activo = await seoActivo(env, site.id);
  const p = await precioPara(env, site.client_id ?? null, MAXIMO_SALUD_USD);
  const yaEsteMes = !!ultima?.esteMes;
  const notes = yaEsteMes
    ? `This month's audit already exists (${ultima!.fecha}): run_site_audit returns it without charging, or read it with get_site_audit.`
    : !activo
      ? 'SEO is switched off for this site, so nothing that costs can run. The owner (or their agency) turns it on in Minilytics → Flujos.'
      : p.incluido
        ? 'No charge for this site (own site or SEO included in the plan).'
        : p.alcanza
          ? `Costs up to ${p.precio} USD in credits, taken before it runs; what is not used comes back. Balance: ${p.saldo} USD.`
          : `Not enough credits: it costs up to ${p.precio} USD and the balance is ${p.saldo} USD. Ask the agency that manages the site to add credits.`;
  return {
    seo_on: activo,
    included: p.incluido,
    max_price_usd: yaEsteMes ? 0 : p.precio,
    credits_balance_usd: p.saldo,
    covered: yaEsteMes || p.alcanza,
    already_this_month: yaEsteMes,
    latest_audit: ultima ? { id: ultima.id, date: ultima.fecha } : null,
    includes: 'Crawl of up to 20 pages with 27 checks, mobile speed of 3 key pages (Lighthouse) and backlinks compared with last month. One per month.',
    notes,
  };
}

// ---------- tool implementations

class ToolError extends Error {}

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const int = (v: unknown, def: number, max: number) => Math.max(1, Math.min(max, Number.isFinite(Number(v)) && v !== undefined && v !== null ? Math.floor(Number(v)) : def));

function rangeQuery(a: Args) {
  const period = str(a.period) ?? '30d';
  if (!(PERIODS as readonly string[]).includes(period)) throw new ToolError(`Unknown period "${period}". Use one of: ${PERIODS.join(', ')}.`);
  if (period === 'custom' && !str(a.from)) throw new ToolError('period=custom needs "from" (YYYY-MM-DD).');
  const filters = a.filters && typeof a.filters === 'object' ? JSON.stringify(a.filters) : undefined;
  return { period, from: str(a.from), to: str(a.to), granularity: str(a.granularity), filters };
}

/** Lo mismo que makeCtx() del panel, pero desde los argumentos de la herramienta. */
function ctxFor(db: D1Database, site: Site, q: ReturnType<typeof rangeQuery>): Ctx {
  const range = resolveRange(q, site.timezone, site.created_at);
  return { db, site, range, filters: parseFilters(q.filters), offset: tzOffset(site.timezone, range.to) };
}

function describeRange(site: Site, r: { from: number; to: number; granularity: string }) {
  return { from: new Date(r.from).toISOString(), to: new Date(r.to).toISOString(), timezone: site.timezone, granularity: r.granularity };
}

export async function callTool(env: Env, site: Site, name: string, a: Args): Promise<unknown> {
  const d = currencyDecimals(site.currency);
  const base = { site: { id: site.id, domain: site.domain }, currency: site.currency };

  switch (name) {
    case 'get_overview': {
      const o = await overview(ctxFor(env.DB, site, rangeQuery(a)));
      const keys = Object.keys(o.current) as (keyof typeof o.current)[];
      const shape = (k: typeof o.current) => {
        const h = humanize(k, d) as Record<string, number>;
        return { ...h, bounceRate: pct(k.bounceRate), conversionRate: pct(k.conversionRate) };
      };
      // El panel siempre trae prevVisitors por cubeta; al asistente solo si lo pide.
      const series = a.compare === true ? o.series : o.series.map(({ prevVisitors: _p, ...b }) => b);
      return {
        ...base,
        range: describeRange(site, o.range),
        notes: 'bounceRate and conversionRate are percentages; avgDuration is in seconds; change is % vs the previous period (null when it was 0).',
        current: shape(o.current),
        previous: shape(o.previous),
        change: Object.fromEntries(keys.map((k) => [k, change(o.current[k], o.previous[k])])),
        online_now: o.online,
        series: humanize(series, d),
      };
    }
    case 'get_site_audit': {
      const ultima = await ultimaAuditoria(env, site);
      if (!ultima) return { site: base.site, audit: null, notes: 'No audit yet. Call quote_site_audit to see what a new one would cost.' };
      const r = await leerReporte(env, site.id, ultima.id);
      return { site: base.site, audit: r ? { id: r.id, title: r.titulo, date: r.fecha, summary: r.resumen, sources: r.fuentes, blocks: r.bloques } : null };
    }
    case 'quote_site_audit': {
      const q = await cotizarAuditoria(env, site);
      // Only a quote that can run gets an id; it's what run_site_audit asks for.
      if (q.already_this_month || !q.seo_on || !q.covered) return { site: base.site, quote_id: null, ...q };
      const id = randomId(9);
      await cacheSet(env.DB, COTIZACION + id, { site: site.id, precio: q.max_price_usd });
      return { site: base.site, quote_id: id, quote_expires_at: new Date(Date.now() + VIGENCIA_COTIZACION_MS).toISOString(), ...q };
    }
    case 'run_site_audit': {
      const q = await cotizarAuditoria(env, site);
      if (!q.already_this_month) {
        const id = str(a.quote_id);
        if (!id) throw new ToolError('"quote_id" is required: call quote_site_audit, show the price to the user and use its quote_id once they agree. Nothing was charged.');
        const cot = await usarCotizacion(env, id);
        if (!cot || cot.site !== site.id) throw new ToolError('That quote does not exist, expired (15 minutes) or was already used. Call quote_site_audit again and confirm the price with the user. Nothing was charged.');
        if (!q.seo_on) throw new ToolError(q.notes);
        if (q.max_price_usd > cot.precio) throw new ToolError(`The price is now up to ${q.max_price_usd} USD, more than the ${cot.precio} USD quoted. Quote again and confirm with the user. Nothing was charged.`);
        if (!q.covered) throw new ToolError(q.notes);
      }
      let hecho: Awaited<ReturnType<typeof correr>>;
      try {
        hecho = await correr(env, site, 'salud_mes', 'mcp');
      } catch (e) {
        throw new ToolError(`${(e as Error).message}. Nothing was charged.`);
      }
      const r = await leerReporte(env, site.id, hecho.id);
      const saldo = site.client_id ? (await precioPara(env, site.client_id, 0)).saldo : null;
      return {
        site: base.site,
        already_existed: hecho.yaExistia,
        credits_left_usd: saldo,
        audit: r ? { id: r.id, title: r.titulo, date: r.fecha, summary: r.resumen, sources: r.fuentes, blocks: r.bloques } : null,
      };
    }
    case 'get_bot_traffic': {
      let r: Awaited<ReturnType<typeof botSummary>>;
      try {
        r = await botSummary(env.DB, site, rangeQuery(a), { bots: a.bots, pages: a.pages, group: str(a.group) }, int(a.limit, 20, 100));
      } catch (e) {
        if (e instanceof BotFilterError) throw new ToolError(`${e.message}. group is one of ${Object.keys(BOT_GROUPS).join(', ')}; bots and pages are arrays of up to 100 strings.`);
        throw e;
      }
      return {
        site: base.site,
        range: describeRange(site, r.range),
        ...(r.total.requests === 0 ? { notes: 'No crawler requests recorded in this period. If there are none in any period, the site\'s server is probably not reporting them yet (site settings → Bot analytics).' } : {}),
        total: r.total,
        bots: r.bots,
        pages: r.pages,
        trend: r.trend,
        latest: humanize(r.recent, d),
      };
    }
    case 'get_breakdown': {
      const dim = str(a.dimension) ?? '';
      if (!DIMENSIONS.includes(dim)) throw new ToolError(`Unknown dimension "${dim}". Use one of: ${DIMENSIONS.join(', ')}.`);
      const ctx = ctxFor(env.DB, site, rangeQuery(a));
      const lim = int(a.limit, 20, 100);
      // Ordenar por ingresos necesita ver todas las filas antes (breakdown ordena por visitantes).
      let rows = await breakdown(ctx, dim, a.sort === 'revenue' ? 500 : lim);
      if (a.sort === 'revenue') rows = rows.sort((x, y) => y.revenue - x.revenue || y.visitors - x.visitors);
      return { ...base, dimension: dim, range: describeRange(site, ctx.range), rows: humanize(rows.slice(0, lim), d) };
    }
    case 'get_realtime': {
      const r = await realtime(env.DB, site);
      const lim = int(a.limit, 25, 100);
      return {
        ...base,
        now: new Date(r.now).toISOString(),
        online_now: r.visitors.length,
        active_visitors: humanize(r.visitors.slice(0, lim), d),
        last_30_minutes: humanize(r.feed.slice(0, lim).map(({ id: _id, ...e }) => e), d),
      };
    }
    case 'list_customers': {
      const ctx = ctxFor(env.DB, site, rangeQuery(a));
      const rows = (await customers(ctx)) as Record<string, unknown>[];
      const lim = int(a.limit, 25, 100);
      return { ...base, range: describeRange(site, ctx.range), total_in_period: rows.length >= 200 ? '200+' : rows.length, customers: humanize(rows.slice(0, lim), d) };
    }
    case 'list_visitors': {
      const ctx = ctxFor(env.DB, site, rangeQuery(a));
      const rows = (await visitors(ctx)) as Record<string, unknown>[];
      const lim = int(a.limit, 25, 100);
      return { ...base, range: describeRange(site, ctx.range), notes: 'duration is in seconds.', visitors: humanize(rows.slice(0, lim), d) };
    }
    case 'get_visitor': {
      const vid = str(a.visitor_id);
      if (!vid) throw new ToolError('"visitor_id" is required.');
      const p = await visitorProfile(env.DB, site, vid);
      if (!p.visitor && !p.sessions.length) throw new ToolError(`No visitor "${vid}" on ${site.domain}.`);
      return {
        ...base,
        visitor: humanize(p.visitor, d),
        sessions: humanize(p.sessions.slice(0, 50), d),
        events: humanize(p.events.slice(0, 200), d),
        events_truncated: p.events.length > 200,
        payments: humanize(p.payments, d),
      };
    }
    case 'list_funnels': {
      const rows = (await env.DB.prepare('SELECT id, name, steps, created_at FROM funnels WHERE site_id = ? ORDER BY created_at').bind(site.id).all<{ id: string; name: string; steps: string; created_at: number }>()).results;
      return { ...base, funnels: rows.map((f) => ({ id: f.id, name: f.name, steps: JSON.parse(f.steps) })) };
    }
    case 'get_funnel': {
      let steps: FunnelStep[];
      let funnelName: string | undefined;
      if (str(a.funnel_id)) {
        const f = await env.DB.prepare('SELECT name, steps FROM funnels WHERE id = ? AND site_id = ?').bind(str(a.funnel_id), site.id).first<{ name: string; steps: string }>();
        if (!f) throw new ToolError(`No funnel "${str(a.funnel_id)}". Call list_funnels.`);
        steps = JSON.parse(f.steps);
        funnelName = f.name;
      } else {
        steps = (Array.isArray(a.steps) ? a.steps : [])
          .filter((s: any) => s && (s.type === 'page' || s.type === 'goal') && typeof s.value === 'string' && s.value.trim())
          .slice(0, 10)
          .map((s: any) => ({ type: s.type, value: s.value.trim().slice(0, 200) }));
        if (steps.length < 2) throw new ToolError('Give a funnel_id, or at least 2 steps like [{"type":"page","value":"/precios"},{"type":"goal","value":"signup"}].');
      }
      const ctx = ctxFor(env.DB, site, rangeQuery(a));
      const res = (await funnel(ctx, steps)) as { visitors: number }[];
      const first = res[0]?.visitors ?? 0;
      return {
        ...base,
        funnel: funnelName,
        range: describeRange(site, ctx.range),
        steps: res.map((s, i) => ({
          ...s,
          from_previous_pct: i === 0 ? 100 : res[i - 1].visitors ? pct(s.visitors / res[i - 1].visitors) : 0,
          overall_pct: first ? pct(s.visitors / first) : 0,
        })),
      };
    }
  }
  throw new ToolError(`Unknown tool "${name}".`);
}

// ---------- JSON-RPC over Streamable HTTP

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: any;
}

const rpcResult = (id: RpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Límite por isolate, a medias pero suficiente para que un agente desbocado no martille la base. */
const WINDOW_MS = 5 * 60_000;
const MAX_CALLS = 150;
const calls = new Map<string, { n: number; at: number }>();
export function rateLimited(key: string, now = Date.now()): boolean {
  const c = calls.get(key);
  if (!c || now - c.at > WINDOW_MS) {
    if (calls.size > 5000) calls.clear();
    calls.set(key, { n: 1, at: now });
    return false;
  }
  c.n++;
  return c.n > MAX_CALLS;
}

/** Los prompts de Timón (skills/timon/*.md): la puerta, las cuatro partes, las rutinas y la lista de EEAT. */
const comoPrompt = (p: { name: string; title: string; description: string }) => ({
  name: p.name,
  title: p.title,
  description: p.description,
  arguments: [{ name: 'tarea', description: 'Optional: what the person asked for (a URL, a search, an article).', required: false }],
});
export const PROMPTS = TIMON_PROMPTS.map(comoPrompt);
/** AutoridadPro Starter (GRO-1199): only on sites where it is switched on. */
const promptsDe = (site: Site) => (starterActivo(site) ? [...PROMPTS, ...STARTER_PROMPTS.map(comoPrompt)] : PROMPTS);

export function getPrompt(name: string, args: Record<string, unknown> = {}, site?: Site) {
  const lista = site && starterActivo(site) ? [...TIMON_PROMPTS, ...STARTER_PROMPTS] : TIMON_PROMPTS;
  const p = lista.find((x) => x.name === name);
  if (!p) return null;
  const tarea = typeof args.tarea === 'string' && args.tarea.trim() ? `\n\n## Lo que pide la persona\n\n${args.tarea.trim().slice(0, 2000)}` : '';
  return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text + tarea } }] };
}

export const ALL_TOOLS = [...TOOLS, ...CEREBRO_TOOLS, ...SEO_TOOLS, ...AI_TOOLS];
const toolsDe = (site: Site) => (starterActivo(site) ? [...ALL_TOOLS, ...STARTER_TOOLS] : ALL_TOOLS);

export async function handleRpc(env: Env, site: Site, msg: RpcRequest, limitKey: string, api?: Api): Promise<object | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg?.id, -32600, 'Invalid JSON-RPC request');
  }
  const isNotification = msg.id === undefined;
  if (isNotification) return null; // notifications/initialized, cancelled… no llevan respuesta.
  const p = msg.params ?? {};

  switch (msg.method) {
    case 'initialize': {
      const asked = typeof p.protocolVersion === 'string' ? p.protocolVersion : LATEST;
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : LATEST,
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
        serverInfo: { name: 'minilytics', title: `Minilytics · ${site.domain}`, version: SERVER_VERSION },
        instructions: starterActivo(site) ? `${INSTRUCTIONS}\n\n${STARTER_INSTRUCTIONS}` : INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(msg.id, {});
    case 'tools/list':
      return rpcResult(msg.id, { tools: toolsDe(site) });
    case 'resources/list':
      return rpcResult(msg.id, { resources: [] });
    case 'resources/templates/list':
      return rpcResult(msg.id, { resourceTemplates: [] });
    case 'prompts/list':
      return rpcResult(msg.id, { prompts: promptsDe(site) });
    case 'prompts/get': {
      const got = getPrompt(String(p.name ?? ''), p.arguments && typeof p.arguments === 'object' ? p.arguments : {}, site);
      return got ? rpcResult(msg.id, got) : rpcError(msg.id, -32602, `Unknown prompt: ${String(p.name ?? '')}`);
    }
    case 'tools/call': {
      const name = String(p.name ?? '');
      if (!toolsDe(site).some((t) => t.name === name)) return rpcError(msg.id, -32602, `Unknown tool: ${name}`);
      if (rateLimited(limitKey)) {
        return rpcResult(msg.id, { isError: true, content: [{ type: 'text', text: 'Rate limit reached (150 calls per 5 minutes). Wait a few minutes and try again.' }] });
      }
      try {
        const args = p.arguments && typeof p.arguments === 'object' ? p.arguments : {};
        let data: unknown;
        if (STARTER_TOOL_NAMES.has(name)) data = await callStarterTool(env, site, name, args);
        else if (SEO_TOOL_NAMES.has(name)) {
          if (!api) throw new ToolError('SEO tools are not available on this connection.');
          data = await callSeoTool(api, name, args);
        } else if (CEREBRO_TOOL_NAMES.has(name)) {
          if (!api) throw new ToolError('Marketing brain tools are not available on this connection.');
          data = await callCerebroTool(api, name, args);
        } else if (AI_TOOL_NAMES.has(name)) {
          if (!api) throw new ToolError('AI visibility tools are not available on this connection.');
          data = await callAiTool(api, name, args);
        } else data = await callTool(env, site, name, args);
        return rpcResult(msg.id, { content: [{ type: 'text', text: JSON.stringify(data) }] });
      } catch (e) {
        const known = e instanceof ToolError || e instanceof SeoToolError || e instanceof AiToolError || e instanceof CerebroToolError || e instanceof StarterError;
        const text = known ? (e as Error).message : `Minilytics error: ${(e as Error).message}`;
        if (!known) console.error('mcp tool failed', name, e);
        return rpcResult(msg.id, { isError: true, content: [{ type: 'text', text }] });
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

/**
 * Las herramientas de SEO llaman por dentro a /api/v1/seo/* con la misma llave (y x-sitio, si es la de agentes):
 * la API decide qué sitio es, igual que en una llamada de afuera.
 */
export function apiInterna(c: Context<AppEnv>, fetchApp: (req: Request) => Response | Promise<Response>): Api {
  return async (path, init) => {
    const headers = new Headers();
    for (const h of ['authorization', 'x-sitio']) {
      const v = c.req.header(h);
      if (v) headers.set(h, v);
    }
    headers.set('x-quien', 'mcp');
    if (init) headers.set('content-type', 'application/json');
    const res = await fetchApp(new Request(new URL(path, c.req.url), init ? { method: init.method, headers, body: JSON.stringify(init.body) } : { headers }));
    const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    return { status: res.status, body };
  };
}

/** POST /mcp. requireApiKey ya dejó el sitio de la llave en c.get('site'). */
export async function mcpPost(c: Context<AppEnv>, api?: Api) {
  const site = c.get('site');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(rpcError(null, -32700, 'Parse error'), 400);
  }
  const batch = Array.isArray(body);
  const msgs = (batch ? body : [body]) as RpcRequest[];
  if (!msgs.length || msgs.length > 20) return c.json(rpcError(null, -32600, 'Send 1 to 20 messages'), 400);
  const out = (await Promise.all(msgs.map((m) => handleRpc(c.env, site, m, site.id, api)))).filter((r): r is object => r !== null);
  if (!out.length) return c.body(null, 202);
  return c.json(batch ? out : out[0]);
}

/** Sin flujo del servidor al cliente: todo se contesta en línea. */
export const mcpOther = (c: Context<AppEnv>) => {
  c.header('Allow', 'POST');
  return c.json(rpcError(null, -32000, 'Method not allowed. POST JSON-RPC messages to this URL.'), 405);
};
