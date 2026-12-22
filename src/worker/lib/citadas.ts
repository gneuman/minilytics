/**
 * The pages AI assistants cite when a buyer asks (GRO-1284): getting named on them is how an assistant ends up
 * naming you. Everything comes from the answers already saved in ia_respuestas, so the list costs nothing.
 *
 * The idea, the kinds of page and the "unknown is not no" rule come from iannuttall/seo (Apache-2.0,
 * packages/core/src/commands/cited-pages.ts and link-context.ts); rewritten here without its HTML parser,
 * in Spanish and with the follow-up. Pure functions; the fetch and the table live in src/worker/citadas.ts.
 */
import { analizarMencion, dominioDe, fuentesDe, nombra, ultimas, type FilaRespuesta } from './visibilidad-ia';

export type Tipo = 'lista' | 'articulo' | 'directorio' | 'foro' | 'video' | 'podcast' | 'red_social' | 'servicio' | 'portada' | 'tienda';

const TIPOS: [Tipo, RegExp][] = [
  ['tienda', /(apps\.apple\.com|play\.google\.com|chromewebstore\.google\.com|mercadolibre\.|\/\/(www\.)?amazon\.)/],
  ['video', /\/\/(www\.|m\.)?(youtube\.com|youtu\.be|vimeo\.com)\//],
  ['red_social', /\/\/([a-z]{2,3}\.)?(linkedin\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|threads\.net)\//],
  ['foro', /(reddit\.com|quora\.com|stackexchange\.com|stackoverflow\.com|\/\/(foro|forum|community|comunidad)\.|\/(foro|forum)s?\/)/],
  ['podcast', /(podcasts\.apple\.com|spotify\.com\/(episode|show)|\/podcasts?\/|\/episod(e|io)s?\/)/],
  ['directorio', /(\/\/(www\.)?(clutch\.co|g2\.com|capterra\.|sortlist\.|goodfirms\.co|designrush\.com|producthunt\.com|trustpilot\.com)|\b(directorio|directory)\b)/],
  ['lista', /\b(mejores (?!resultados|practicas|prácticas|formas)|mejores-(?!resultados|practicas|formas)|mejor[- ](consultor|agencia|empresa)|top[- ]?\d+|\d+[- ](mejores|empresas|agencias|consultor[a-z]*|herramientas|best)|best|ranking|comparativa|alternativas?)/],
];

/** Somebody else selling the same thing. Read on the path only: a title says "consultoría" in any article. */
const SERVICIO =
  /(^|\/)(servicios?|services?|soluciones|solutions|productos?|products?|precios|pricing|consultoria|consulting|cursos?|talleres|agencias?)(\/|$)|^\/([a-z]{2}(-[a-z0-9]+)?\/)?(consultor|consultoria|agencia|direccion-de|taller|curso|precios)[a-z0-9-]*$/;

/** What kind of page it is, from its URL and title alone: a guess that decides what can be done with it. */
export function tipoDe(url: string, titulo: string | null): Tipo {
  const t = `${url} ${titulo ?? ''}`.toLowerCase();
  const x = TIPOS.find(([, re]) => re.test(t))?.[0];
  if (x) return x;
  try {
    // A home page is somebody else's business: nothing to ask for.
    const ruta = new URL(url).pathname.toLowerCase().replace(/(.)\/$/, '$1');
    return ruta === '/' ? 'portada' : SERVICIO.test(ruta) ? 'servicio' : 'articulo';
  } catch {
    return 'articulo';
  }
}

/** Kinds where an editor can add the site. The rest is answered (forum), made (video) or sold by a rival. */
export const SE_PIDE: ReadonlySet<Tipo> = new Set(['lista', 'directorio', 'podcast', 'articulo']);
/** Lists and directories exist to add names; an article needs a better reason. */
const orden = (t: Tipo) => (t === 'lista' || t === 'directorio' ? 0 : SE_PIDE.has(t) ? 1 : 2);

export type Menciona = 'si' | 'no' | 'no_se';
export const ESTADOS = ['contactada', 'ganada', 'descartada'] as const;
export type Estado = (typeof ESTADOS)[number];

export interface Citada {
  url: string;
  dominio: string;
  titulo: string | null;
  tipo: Tipo;
  /** Latest answers that cite it. */
  veces: number;
  /** Of those, how many don't name the site: what there is to win. */
  sinTi: number;
  preguntas: string[];
  motores: string[];
}

/** The external pages cited in the latest answer of each question and assistant, the most to win first. */
export function paginasCitadas(preguntas: { id: string; pregunta: string }[], filas: FilaRespuesta[], dominio: string, marcas: string[]): Citada[] {
  const d = dominio.toLowerCase().replace(/^www\./, '');
  const texto = new Map(preguntas.map((p) => [p.id, p.pregunta]));
  const m = new Map<string, Citada>();
  for (const f of ultimas(filas.filter((x) => texto.has(x.pregunta_id)))) {
    const fuentes = fuentesDe(f);
    const nombrado = !!f.nombrado || !!f.citado || analizarMencion(f.texto ?? '', marcas).menciona;
    for (const x of fuentes) {
      if (x.dominio === d || x.dominio.endsWith('.' + d) || !/^https?:\/\//.test(x.url)) continue;
      const c = m.get(x.url) ?? { url: x.url, dominio: x.dominio, titulo: x.titulo, tipo: tipoDe(x.url, x.titulo), veces: 0, sinTi: 0, preguntas: [], motores: [] };
      c.veces++;
      if (!nombrado) c.sinTi++;
      c.titulo ??= x.titulo;
      const p = texto.get(f.pregunta_id)!;
      if (!c.preguntas.includes(p)) c.preguntas.push(p);
      if (!c.motores.includes(f.motor)) c.motores.push(f.motor);
      m.set(x.url, c);
    }
  }
  return [...m.values()].sort(
    (a, b) => orden(a.tipo) - orden(b.tipo) || b.sinTi - a.sinTi || b.preguntas.length - a.preguntas.length || b.veces - a.veces || a.url.localeCompare(b.url),
  );
}

/** The text a person sees: no scripts, styles or tags. */
export function textoVisible(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&([aeioun])(acute|tilde|uml);/gi, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Under this, the page writes its text with JavaScript and we didn't see it. */
const MIN_TEXTO = 500;

/**
 * Does the page name the site or link to it? A page cut short or without text is `no_se`, never `no`: nobody
 * should be asked for a mention they may already give.
 */
export function mencionEn(html: string, dominio: string, marcas: string[], cortada = false): { menciona: Menciona; enlaza: boolean; razon: string | null } {
  const d = dominio.toLowerCase().replace(/^www\./, '');
  const enlaza = [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi)].some(([, u]) => {
    const h = dominioDe(u);
    return h === d || h.endsWith('.' + d);
  });
  const texto = textoVisible(html);
  if (enlaza || nombra(texto, marcas)) return { menciona: 'si', enlaza, razon: null };
  const razon = cortada ? 'La página es muy larga y no se leyó completa' : texto.length < MIN_TEXTO ? 'La página arma su texto con JavaScript' : null;
  return { menciona: razon ? 'no_se' : 'no', enlaza: false, razon };
}

/** A contacted page that now names the site is won; the rest keeps the state a person gave it. */
export const estadoTras = (estado: Estado | null, menciona: Menciona): Estado | null => (estado === 'contactada' && menciona === 'si' ? 'ganada' : estado);

/** Only public web pages: the URL comes from an assistant's answer, not from a person. */
export function esPublica(url: string): boolean {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && !u.port && !u.username && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) && !/\.(local|internal|localhost)$/i.test(u.hostname);
  } catch {
    return false;
  }
}
