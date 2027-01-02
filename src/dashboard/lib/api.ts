export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = any>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data: any = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    window.dispatchEvent(new Event('ml:logout'));
  }
  if (!res.ok) throw new ApiError(res.status, data.error ?? res.statusText);
  return data as T;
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
  gsc_property?: string | null;
  pinned?: number | boolean;
  seo_activo?: number | boolean;
  /** 1 = el agente publica en su fecha aunque nadie haya aprobado. */
  publica_sin_aprobar?: number | boolean;
  starter_activo?: number | boolean;
  /** Client who owns the site (sees it read-only); null = yours. */
  client_id?: string | null;
  /** Token del panel público de solo lectura (/share/<token>); null = no se comparte. */
  share_token?: string | null;
  created_at: number;
  visitors24h?: number;
  online?: number;
}

export interface Kpis {
  visitors: number;
  sessions: number;
  pageviews: number;
  bounceRate: number;
  avgDuration: number;
  revenue: number;
  payments: number;
  customers: number;
  conversionRate: number;
  revenuePerVisitor: number;
}

export interface Overview {
  range: { from: number; to: number; granularity: 'hour' | 'day' | 'week' | 'month' };
  currency: string;
  decimals: number;
  current: Kpis;
  previous: Kpis;
  online: number;
  series: {
    bucket: string;
    visitors: number;
    /** Visitors in the matching bucket of the previous period. */
    prevVisitors?: number;
    pageviews: number;
    revenue: number;
    payments: number;
    /** Change markers (rules, merged PRs) that fall in this bucket; see POST /api/v1/events. */
    cambios?: { ts: number; titulo: string; area: string | null; link: string | null }[];
  }[];
}

export interface BreakdownRow {
  label: string | null;
  visitors: number;
  pageviews?: number;
  revenue: number;
  customers: number;
  extra?: string | null;
}

export type Filters = Record<string, string>;

export interface Query {
  period: string;
  from?: string;
  to?: string;
  granularity?: string;
  filters: Filters;
}

export function qs(q: Query, extra: Record<string, string | number> = {}) {
  const p = new URLSearchParams();
  p.set('period', q.period);
  if (q.from) p.set('from', q.from);
  if (q.to) p.set('to', q.to);
  if (q.granularity) p.set('granularity', q.granularity);
  if (Object.keys(q.filters).length) p.set('filters', JSON.stringify(q.filters));
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
}

export interface Pair {
  cur: number;
  prev: number;
}

export interface GscKpis {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface PortfolioPoint {
  date: string;
  visitors: number;
  prevVisitors: number;
  clicks: number | null;
  prevClicks: number | null;
  impressions: number | null;
  /** Minor units, in the portfolio's main currency (totals.revenue[0]). */
  revenue: number;
  prevRevenue: number;
}

export type Trend = 'growing' | 'steady' | 'declining' | 'new';

export interface PortfolioSite {
  id: string;
  name: string;
  domain: string;
  currency: string;
  decimals: number;
  pinned: boolean;
  /** SEO switch (INT-2288): off = nothing that costs DataForSEO runs on this site. */
  seoActivo?: boolean;
  online: number;
  visitors: Pair;
  pageviews: Pair;
  revenue: Pair;
  trend: Trend;
  mainMetric: 'visitors' | 'clicks';
  better: number;
  trackingSilent: boolean;
  gsc: { current: GscKpis; previous: GscKpis } | null;
  dr: { dr4: number | null; dr3: number | null; dr4First: number | null; date: string | null } | null;
  series: PortfolioPoint[];
}

export interface Portfolio {
  period: string;
  grupo?: string;
  days: number;
  range: { from: string; to: string; prevFrom: string; prevTo: string };
  granularity: 'day' | 'week';
  totals: {
    visitors: Pair;
    pageviews: Pair;
    clicks: Pair;
    impressions: Pair;
    online: number;
    hasGsc: boolean;
    revenue: { currency: string; decimals: number; cur: number; prev: number; sites: number }[];
  };
  series: PortfolioPoint[];
  sites: PortfolioSite[];
}

export interface DrInfo {
  configured: boolean;
  error: string | null;
  dr4: number | null;
  dr3: number | null;
  dr4Before: number | null;
  dr3Before: number | null;
  updated: string | null;
  history: { date: string; dr3: number | null; dr4: number | null }[];
}

export interface Seo {
  gsc: {
    configured: boolean;
    property: string | null;
    error: string | null;
    syncedAt: number | null;
    firstDate: string | null;
    lastDate: string | null;
    current: GscKpis;
    previous: GscKpis;
    series: {
      date: string;
      clicks: number | null;
      impressions: number | null;
      ctr: number | null;
      position: number | null;
      prevClicks: number | null;
      prevImpressions: number | null;
    }[];
  };
  dr: DrInfo;
  /** Cambios registrados y actualizaciones de Google dentro del periodo. */
  anotaciones?: SeoAnotacion[];
}

export interface SeoAnotacion {
  fecha: string;
  tipo: 'cambio' | 'google';
  texto: string;
  url?: string | null;
  fin?: string | null;
  link?: string | null;
}

export interface SeoSemana {
  inicio: string;
  fin: string;
  clics: number;
  impresiones: number;
  posicion: number | null;
  clicsMarca: number | null;
  impresionesMarca: number | null;
  clicsSinMarca: number | null;
  dias: number;
  ia: { total: number; porFuente: Record<string, number> };
  anotaciones: SeoAnotacion[];
}

interface ParCambio {
  antes: number | null;
  despues: number | null;
  cambio: number | null;
}

export interface SeoSemanas {
  marcas: string[];
  errorMarca: string | null;
  semanas: SeoSemana[];
  comparacion: {
    semanas: number;
    antes: { desde: string; hasta: string };
    despues: { desde: string; hasta: string };
    clics: ParCambio;
    clicsSinMarca: ParCambio;
    clicsMarca: ParCambio;
    visitasIa: ParCambio;
    actualizacionesGoogle: string[];
  } | null;
  nota: string;
}

export interface SeoTopRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  prevClicks: number;
  prevImpressions: number;
  prevPosition: number | null;
  /** Old URLs that 301 to this page (pages only): what each one added and since when. */
  hijos?: { key: string; dia: string | null; via: string[]; clicks: number; impressions: number; position: number; prevClicks: number; prevImpressions: number }[];
  /** This URL alone, without its old URLs. */
  propia?: { clicks: number; impressions: number; prevClicks: number; prevImpressions: number };
}

export interface SeoRedirect {
  desde: string;
  hacia: string;
  dia: string;
  fuente: string | null;
  quien: string | null;
  destino: string;
  cadena: string[] | null;
}

export interface Pieza {
  ref: string;
  titulo: string;
  canal: string | null;
  link: string | null;
  ts?: number;
}

export interface Cliente {
  nombre: string;
  /** Sum of every payment of the client (minor units, refunds subtracted). */
  ltv: number;
  ventas: number;
  desde: number;
}

export interface CobroAtribucion {
  id: string;
  ts: number;
  amount: number;
  currency: string;
  name: string | null;
  email: string | null;
  provider: string;
  customer_id?: string | null;
  deal_id?: string | null;
  /** Client identifiers a decision can be remembered by (cliente, deal, email, empresa). */
  claves: { key: string; label: string }[];
  cliente?: Cliente | null;
  /** 'cliente' when the decision comes from a rule remembered for the client. */
  via?: 'venta' | 'cliente';
  client_key?: string;
  status?: 'attributed' | 'unknown';
  channel?: string | null;
  pieces?: Pieza[];
  note?: string | null;
  /** Who referred the sale (Referido) or where it came from (Otro). */
  referido?: string | null;
  decided_at?: number;
}

export interface ReporteAtribucion {
  resumen: { ligado: number; atribuido: number; desconocido: number; pendiente: number; pendientes: number };
  porCanal: { canal: string; ingresos: number; ventas: number }[];
  porPieza: (Pieza & { ingresos: number; ventas: number })[];
  porReferido: { referido: string; ingresos: number; ventas: number; auto: number }[];
}

export interface Venta extends CobroAtribucion {
  visitor_id: string | null;
  matched_by: string | null;
  visit_source: string | null;
  visit_channel: string | null;
  visit_campaign: string | null;
  visit_ref: string | null;
  /** Referrer taken from the visit's ?ref= or referral UTM. */
  referido_auto: string | null;
}

/** Una página de Search Console: últimos 28 días contra los 28 anteriores (src/worker/lib/paginas.ts). */
export interface SeoPagina {
  pagina: string;
  estado: 'pagina1' | 'pagina2' | 'lejos' | 'sin_aparecer';
  tendencia: 'sube' | 'baja' | 'nueva' | 'estable' | 'pocos_datos';
  actual: { impresiones: number; clics: number; posicion: number | null };
  anterior: { impresiones: number; clics: number; posicion: number | null };
  cambio: number;
  cambioPct: number | null;
  semanas: number[];
  sugerencia: string | null;
  enMedicion: { dia: string; que: string } | null;
  /** 3 vende, 2 tema del cliente ideal, 1 neutral, 0 no compra aquí. */
  nivel: 0 | 1 | 2 | 3;
  cuidar: { estado: 'bien' | 'alerta'; motivo: string } | null;
  prioridad: { tipo: 'recuperar' | 'cuidar' | 'clic' | 'subir'; clicsEnJuego: number; que: string } | null;
}

export interface SeoPaginas {
  sitio: { id: string; nombre: string; dominio: string };
  error: string | null;
  datosHasta: string | null;
  semanas: { inicio: string; fin: string }[];
  total: number;
  paginas: SeoPagina[];
}
