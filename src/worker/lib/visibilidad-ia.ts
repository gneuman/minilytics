/**
 * Visibilidad en IA (GRO-1101): when a buyer asks ChatGPT, Claude, Gemini or Perplexity what to buy,
 * does the answer name you? Does it cite your site? Whom does it cite instead?
 *
 * Pure functions only: reading DataForSEO's answer, checking the brand, and the summary the page shows.
 * The calls and the database live in src/worker/visibilidad.ts.
 */

export const MOTORES = [
  { id: 'chat_gpt', nombre: 'ChatGPT' },
  { id: 'claude', nombre: 'Claude' },
  { id: 'gemini', nombre: 'Gemini' },
  { id: 'perplexity', nombre: 'Perplexity' },
] as const;
export type Motor = (typeof MOTORES)[number]['id'];
/**
 * The model each assistant answers with: the cheap one with web search, like a buyer on the free plan.
 * DataForSEO docs (2026-12): ai_optimization/{motor}/llm_responses/live.
 */
export const MODELOS: Record<Motor, string> = { chat_gpt: 'gpt-5-mini', claude: 'claude-haiku-4-5', gemini: 'gemini-2.5-flash', perplexity: 'sonar' };

/** A model as DataForSEO lists it (ai_optimization/{motor}/llm_responses/models). */
export interface ModeloLlm { model_name: string; reasoning: boolean; web_search_supported: boolean }

/**
 * Which model to ask with, from the live list: ours (MODELOS) if it is there and searches the web; else the
 * first web-search model of the same family, preferring one that doesn't reason (cheaper, and it accepts
 * force_web_search); else any web-search model. null when the list has none. Pure.
 */
export function elegirModelo(motor: Motor, lista: ModeloLlm[]): ModeloLlm | null {
  const web = lista.filter((m) => m.web_search_supported);
  const nuestro = web.find((m) => m.model_name === MODELOS[motor]);
  if (nuestro) return nuestro;
  const familia = MODELOS[motor].split('-').slice(0, 2).join('-');
  const orden = (a: ModeloLlm, b: ModeloLlm) => Number(a.reasoning) - Number(b.reasoning);
  return [...web.filter((m) => m.model_name.startsWith(familia))].sort(orden)[0] ?? [...web].sort(orden)[0] ?? null;
}

/**
 * The live task for one question: web search on, from Mexico where the engine allows it. A reasoning model
 * doesn't accept force_web_search (DataForSEO answers "Invalid Field"), so it only gets web_search.
 */
export function tarea(motor: Motor, pregunta: string, pais = 'MX', modelo: { model_name: string; reasoning: boolean } = { model_name: MODELOS[motor], reasoning: false }): Record<string, unknown> {
  const t: Record<string, unknown> = { user_prompt: pregunta.slice(0, 500), model_name: modelo.model_name, max_output_tokens: 1500 };
  if (motor === 'chat_gpt' || motor === 'claude') {
    Object.assign(t, { web_search: true, web_search_country_iso_code: pais });
    if (!modelo.reasoning) t.force_web_search = true;
  }
  if (motor === 'gemini') t.web_search = true;
  if (motor === 'perplexity') t.web_search_country_iso_code = pais;
  return t;
}

/**
 * Where the buyer asks from: Mexico for Mexican sites, the US for the rest (DSS answers for Montana, not CDMX).
 * Decided by the site's own settings: currency MXN or a Mexican timezone → MX.
 */
export function paisDe(site: { currency?: string | null; timezone?: string | null }): string {
  if ((site.currency ?? '').toUpperCase() === 'MXN') return 'MX';
  if (/^America\/(Mexico_City|Monterrey|Merida|Cancun|Chihuahua|Hermosillo|Mazatlan|Tijuana|Matamoros|Ojinaga|Bahia_Banderas)/.test(site.timezone ?? '')) return 'MX';
  return 'US';
}

export const esMotor = (s: string): s is Motor => MOTORES.some((m) => m.id === s);

/** Most questions a site can have: 50, like the buyer-question sets the market sells. */
export const MAX_PREGUNTAS = 50;
/** Most a single answer may cost (USD) before DataForSEO's call is refused by the month's cap. */
export const MAXIMO_POR_RESPUESTA = 0.1;
/** What we tell the person before spending: a typical answer with web search, in USD. */
export const ESTIMADO_POR_RESPUESTA = 0.02;

export interface Fuente {
  url: string;
  dominio: string;
  titulo: string | null;
}

export const dominioDe = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * DataForSEO's LLM Responses result → the answer's text and its sources. Tolerant on purpose:
 * text lives in items[].sections[].text (or items[].text), sources in sections[].annotations[],
 * items[].annotations[] or a top-level list; we take whatever has a URL.
 */
export function leerRespuesta(r: any): { texto: string; fuentes: Fuente[]; modelo: string | null; costo: number } {
  const textos: string[] = [];
  const urls = new Map<string, Fuente>();
  const fuente = (a: any) => {
    // Gemini gives a redirect in url and the real page in direct_url.
    const url = [a?.direct_url, a?.url, a?.link].find((u) => typeof u === 'string' && /^https?:\/\//.test(u)) ?? null;
    if (!url) return;
    const limpia = url.replace(/[?#].*$/, '').replace(/\/$/, '');
    if (!urls.has(limpia)) urls.set(limpia, { url: limpia, dominio: dominioDe(url), titulo: typeof a?.title === 'string' ? a.title : null });
  };
  for (const it of r?.items ?? []) {
    if (typeof it?.text === 'string') textos.push(it.text);
    for (const s of it?.sections ?? []) {
      if (typeof s?.text === 'string') textos.push(s.text);
      for (const a of s?.annotations ?? []) fuente(a);
    }
    for (const a of it?.annotations ?? []) fuente(a);
  }
  // Pages it read but didn't cite count only when the answer has no citations at all.
  if (!urls.size) for (const a of r?.search_results ?? []) fuente(a);
  const texto = textos.join('\n\n').trim();
  // Links written in the text itself also count as sources (Markdown or bare).
  for (const m of texto.matchAll(/https?:\/\/[^\s)\]>"']+/g)) fuente({ url: m[0] });
  return {
    texto,
    fuentes: [...urls.values()].filter((f) => f.dominio),
    modelo: typeof r?.model_name === 'string' ? r.model_name : null,
    costo: Number(r?.money_spent) || 0,
  };
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * The ways an answer can name the site: its domain, its domain without the TLD when it's distinctive
 * (gabrielneuman.com → "gabrielneuman"), the site's name and any extra names the person adds.
 */
export function marcasDe(dominio: string, nombre: string | null, extra: string[] = []): string[] {
  const d = dominio.toLowerCase().replace(/^www\./, '');
  const base = d.split('.')[0];
  const out = new Set<string>([d]);
  if (base.length >= 5) out.add(base);
  for (const n of [nombre, ...extra]) {
    const x = sinAcentos(String(n ?? '').trim());
    if (x.length >= 4 && x !== 'mi sitio') out.add(x);
  }
  return [...out];
}

/** Does the text name any of these brands, as a whole word (so "acme" doesn't match "acmetools")? */
export function nombra(texto: string, marcas: string[]): boolean {
  const t = sinAcentos(texto);
  return marcas.some((m) => {
    const e = sinAcentos(m).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
    return new RegExp(`(^|[^a-z0-9])${e}($|[^a-z0-9])`).test(t);
  });
}

export function evaluar(texto: string, fuentes: Fuente[], dominio: string, marcas: string[]) {
  const d = dominio.toLowerCase().replace(/^www\./, '');
  const citado = fuentes.some((f) => f.dominio === d || f.dominio.endsWith('.' + d));
  return { nombrado: citado || nombra(texto, marcas), citado };
}

export interface FilaRespuesta {
  pregunta_id: string;
  motor: string;
  fecha: string;
  nombrado: number;
  citado: number;
  fuentes: string | null;
  creada: number;
}

export interface Resumen {
  preguntas: number;
  revisadas: number;
  /** Questions where at least one assistant names you, out of those checked. */
  nombrado: number;
  citado: number;
  porMotor: { motor: Motor; nombre: string; revisadas: number; nombrado: number; citado: number }[];
  /** The domains assistants cite instead of you, most cited first. */
  competidores: { dominio: string; veces: number; preguntas: number }[];
  /** Per month: share of checked questions that named you (latest answer of each question that month). */
  tendencia: { mes: string; revisadas: number; nombrado: number }[];
  ultima: string | null;
}

/** Keeps the latest answer of each (question, engine) pair. */
export function ultimas<T extends FilaRespuesta>(filas: T[]): T[] {
  const m = new Map<string, T>();
  for (const f of filas) {
    const k = `${f.pregunta_id}|${f.motor}`;
    const prev = m.get(k);
    if (!prev || f.creada > prev.creada) m.set(k, f);
  }
  return [...m.values()];
}

const fuentesDe = (f: FilaRespuesta): Fuente[] => {
  try {
    return JSON.parse(f.fuentes ?? '[]') as Fuente[];
  } catch {
    return [];
  }
};

export function resumir(preguntas: string[], filas: FilaRespuesta[], dominio: string): Resumen {
  const vivas = new Set(preguntas);
  const todas = filas.filter((f) => vivas.has(f.pregunta_id));
  const ult = ultimas(todas);
  const porPregunta = new Map<string, { nombrado: boolean; citado: boolean }>();
  for (const f of ult) {
    const p = porPregunta.get(f.pregunta_id) ?? { nombrado: false, citado: false };
    p.nombrado ||= !!f.nombrado;
    p.citado ||= !!f.citado;
    porPregunta.set(f.pregunta_id, p);
  }

  const d = dominio.toLowerCase().replace(/^www\./, '');
  const comp = new Map<string, { veces: number; preguntas: Set<string> }>();
  for (const f of ult) {
    for (const dom of new Set(fuentesDe(f).map((x) => x.dominio))) {
      if (!dom || dom === d || dom.endsWith('.' + d)) continue;
      const c = comp.get(dom) ?? { veces: 0, preguntas: new Set<string>() };
      c.veces++;
      c.preguntas.add(f.pregunta_id);
      comp.set(dom, c);
    }
  }

  const meses = new Map<string, FilaRespuesta[]>();
  for (const f of todas) meses.set(f.fecha.slice(0, 7), [...(meses.get(f.fecha.slice(0, 7)) ?? []), f]);
  const tendencia = [...meses.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mes, fs]) => {
      const pp = new Map<string, boolean>();
      for (const f of ultimas(fs)) pp.set(f.pregunta_id, (pp.get(f.pregunta_id) ?? false) || !!f.nombrado);
      return { mes, revisadas: pp.size, nombrado: [...pp.values()].filter(Boolean).length };
    });

  return {
    preguntas: preguntas.length,
    revisadas: porPregunta.size,
    nombrado: [...porPregunta.values()].filter((p) => p.nombrado).length,
    citado: [...porPregunta.values()].filter((p) => p.citado).length,
    porMotor: MOTORES.map((m) => {
      const fs = ult.filter((f) => f.motor === m.id);
      return { motor: m.id, nombre: m.nombre, revisadas: fs.length, nombrado: fs.filter((f) => f.nombrado).length, citado: fs.filter((f) => f.citado).length };
    }),
    competidores: [...comp.entries()]
      .map(([dominio, c]) => ({ dominio, veces: c.veces, preguntas: c.preguntas.size }))
      .sort((a, b) => b.preguntas - a.preguntas || b.veces - a.veces || a.dominio.localeCompare(b.dominio))
      .slice(0, 15),
    tendencia,
    ultima: ult.reduce<string | null>((a, f) => (!a || f.fecha > a ? f.fecha : a), null),
  };
}

/** Cleans what the person typed: one question per line, trimmed, no repeats, at most 300 characters. */
export function limpiarPreguntas(texto: string): string[] {
  const vistas = new Set<string>();
  const out: string[] = [];
  for (const l of String(texto ?? '').split(/\r?\n/)) {
    const p = l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim().slice(0, 300);
    const k = sinAcentos(p).replace(/\s+/g, ' ');
    if (p.length < 8 || vistas.has(k)) continue;
    vistas.add(k);
    out.push(p);
  }
  return out;
}
