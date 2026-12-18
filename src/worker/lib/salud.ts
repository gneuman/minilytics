/**
 * Salud del sitio (INT-2287): lo que revisa una auditoría técnica, sin pagar un rastreador.
 * Idea tomada de OpenSEO (every-app/open-seo, MIT): rastreo propio gratis + Lighthouse y backlinks
 * de DataForSEO. Aquí solo vive la lógica pura: leer el sitemap y el HTML, encontrar los problemas y
 * armar el reporte. Pedir las páginas y llamar a DataForSEO es de ../salud.ts.
 * Los 27 chequeos siguen la lista de problemas de conqueror-seo (Shipper-dot-now, AGPL-3.0): de ahí solo
 * se tomó la idea de qué revisar; el código y los textos están escritos aquí desde cero.
 */
import { cifra } from './estados';
import type { ReporteEntrada } from '../reportes';

/** Pages crawled per run: the free Workers plan allows 50 subrequests per call. */
export const MAX_PAGINAS = 20;
/** Key pages measured with Lighthouse (~$0.005 each). */
export const MAX_VELOCIDAD = 3;

// ---------- sitemap y HTML

const ruta = (u: string) => {
  try {
    const x = new URL(u);
    return x.pathname + x.search || '/';
  } catch {
    return u;
  }
};

const decodificar = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();

/** The URLs of a sitemap. `indice` = it's a sitemap index: its URLs are other sitemaps. */
export function leerSitemap(xml: string): { indice: boolean; urls: string[] } {
  const indice = /<sitemapindex[\s>]/i.test(xml);
  const urls = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodificar(m[1]));
  return { indice, urls: [...new Set(urls)] };
}

/** Keeps the URLs of the site itself (same host, with or without www), home first, without repeats. */
export function escogerPaginas(urls: string[], dominio: string, max = MAX_PAGINAS): string[] {
  const host = dominio.replace(/^www\./, '').toLowerCase();
  const propias = urls.filter((u) => {
    try {
      const h = new URL(u).hostname.replace(/^www\./, '').toLowerCase();
      return h === host;
    } catch {
      return false;
    }
  });
  const sinFin = (u: string) => u.replace(/#.*$/, '');
  const unicas = [...new Set(propias.map(sinFin))];
  // Home first, then the shortest paths (the important pages usually sit higher); pagination
  // (/blog/2/, /page/3) last, because it repeats the same template.
  const paginado = (u: string) => (/\/(page\/)?\d+\/?$/.test(new URL(u).pathname) ? 1 : 0);
  unicas.sort((a, b) => paginado(a) - paginado(b) || new URL(a).pathname.length - new URL(b).pathname.length);
  return unicas.slice(0, max);
}

/** Internal links of a page, for sites without a sitemap. */
export function enlacesInternos(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\s[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const u = new URL(decodificar(m[1]), base);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.push(u.origin + u.pathname);
    } catch {
      /* not a URL */
    }
  }
  return [...new Set(out)];
}

export interface Lectura {
  titulo: string | null;
  descripcion: string | null;
  h1: number;
  noindex: boolean;
  canonical: string | null;
  /** Every distinct canonical declared in the HTML (more than one is a conflict). */
  canonicales: string[];
  /** Words of visible text, without menus, header, footer, scripts or styles. */
  palabras: number;
  /** Fingerprint of that text, to find pages with the same content. */
  huella: string;
  imagenes: number;
  /** <img> without an alt attribute (alt="" is fine: decorative image). */
  imagenesSinAlt: number;
  /** All http(s) links of the page, inside or outside the site. */
  enlaces: number;
  /** Links to the same site, resolved and without #fragment or ?query. */
  internos: string[];
  /** First jump in the heading levels, like 'H2 → H4', or null. */
  saltoEncabezado: string | null;
}

const meta = (html: string, nombre: string) => {
  for (const m of html.matchAll(/<meta\s[^>]*>/gi)) {
    const tag = m[0];
    if (new RegExp(`(?:name|property)\\s*=\\s*["']${nombre}["']`, 'i').test(tag)) {
      const c = tag.match(/content\s*=\s*["']([^"']*)["']/i);
      return c ? decodificar(c[1]) : '';
    }
  }
  return null;
};

/** Visible text: no head, scripts, styles, menus, header or footer (they repeat on every page). */
export function textoVisible(html: string): string {
  return decodificar(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(head|script|style|noscript|svg|template|nav|header|footer)[\s>][\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

/** FNV-1a, 32 bits: enough to tell if two texts are the same, without crypto. */
function huellaDe(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

const mismoHost = (a: string, b: string) => {
  try {
    return new URL(a).hostname.replace(/^www\./, '').toLowerCase() === new URL(b).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return false;
  }
};

/** What a crawler reads from a page's HTML. `base` is the page's URL, to resolve links and canonicals. */
export function leerPagina(html: string, base?: string): Lectura {
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titulo = t ? decodificar(t[1]) || null : null;
  const d = meta(html, 'description');
  const robots = meta(html, 'robots') ?? '';
  const resolver = (u: string) => {
    try {
      return base ? new URL(decodificar(u), base).toString() : decodificar(u);
    } catch {
      return decodificar(u);
    }
  };
  const canonicales = [
    ...new Set(
      [...html.matchAll(/<link\s[^>]*rel\s*=\s*["']canonical["'][^>]*>/gi)]
        .map((m) => m[0].match(/href\s*=\s*["']([^"']+)["']/i)?.[1])
        .filter((h): h is string => !!h)
        .map(resolver),
    ),
  ];
  const texto = textoVisible(html);
  const imgs = [...html.matchAll(/<img\s[^>]*>/gi)].map((m) => m[0]);
  const todos = base ? enlacesInternos(html, base) : [];
  // Heading levels in order; a jump down of more than one level (H2 → H4) breaks the outline.
  let saltoEncabezado: string | null = null;
  let previo = 0;
  for (const m of html.matchAll(/<h([1-6])[\s>]/gi)) {
    const n = Number(m[1]);
    if (previo && n > previo + 1 && !saltoEncabezado) saltoEncabezado = `H${previo} → H${n}`;
    previo = n;
  }
  return {
    titulo,
    descripcion: d || null,
    h1: (html.match(/<h1[\s>]/gi) ?? []).length,
    noindex: /noindex/i.test(robots),
    canonical: canonicales[0] ?? null,
    canonicales,
    palabras: texto ? texto.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0,
    huella: huellaDe(texto.toLowerCase()),
    imagenes: imgs.length,
    imagenesSinAlt: imgs.filter((i) => !/\salt\s*=/i.test(i)).length,
    enlaces: todos.length,
    internos: base ? todos.filter((u) => mismoHost(u, base)) : [],
    saltoEncabezado,
  };
}

/** The canonical of an HTTP `Link` header, or null. */
export function canonicalDeCabecera(link: string | null, base: string): string | null {
  if (!link) return null;
  for (const parte of link.split(/,(?=\s*<)/)) {
    const m = parte.match(/<([^>]+)>\s*;(.*)$/);
    if (m && /rel\s*=\s*"?canonical"?/i.test(m[2])) {
      try {
        return new URL(m[1].trim(), base).toString();
      } catch {
        return null;
      }
    }
  }
  return null;
}

// ---------- problemas

export interface PaginaRevisada {
  url: string;
  /** HTTP status; 0 = it didn't answer. With a redirect, the status of the first answer. */
  estado: number;
  /** Where a 3xx sends to (first hop). */
  destino?: string | null;
  /** Every hop after the first answer, in order, when the redirect was followed. */
  saltos?: string[];
  /** Status of the last hop followed (0 = it didn't answer). */
  estadoFinal?: number;
  /** The redirects come back to a URL already visited. */
  bucle?: boolean;
  /** Milliseconds until the server answered. */
  ms?: number;
  /** Canonical in the HTTP `Link` header. */
  canonicalHttp?: string | null;
  /** noindex in the `X-Robots-Tag` header. */
  noindexHttp?: boolean;
  lectura?: Lectura | null;
}

/** An internal link target that wasn't crawled but was checked: only its status matters. */
export interface DestinoRevisado {
  url: string;
  estado: number;
}

export type TipoProblema =
  | 'rota'
  | 'error_servidor'
  | 'no_responde'
  | 'bloqueada'
  | 'bucle_redirecciones'
  | 'enlace_roto'
  | 'noindex'
  | 'sin_titulo'
  | 'canonical_conflicto'
  | 'contenido_repetido'
  | 'titulo_repetido'
  | 'descripcion_repetida'
  | 'sin_h1'
  | 'cadena_redirecciones'
  | 'poco_texto'
  | 'sin_descripcion'
  | 'sin_enlaces'
  | 'imagenes_sin_alt'
  | 'titulo_largo'
  | 'titulo_corto'
  | 'descripcion_larga'
  | 'descripcion_corta'
  | 'varios_h1'
  | 'encabezados_saltados'
  | 'lenta'
  | 'canonical_otra'
  | 'redirige';

export interface Problema {
  tipo: TipoProblema;
  url: string;
  detalle: string;
}

/** Each kind of problem: how bad it is and what to do, in plain words. The order is the priority. */
export const PROBLEMAS: Record<TipoProblema, { grave: boolean; que: string; arreglo: string }> = {
  rota: { grave: true, que: 'Página rota', arreglo: 'Arréglala o redirígela a la página que la reemplaza' },
  error_servidor: { grave: true, que: 'Error del servidor', arreglo: 'Revisa el servidor o el código de esa página: hoy no carga para nadie' },
  no_responde: { grave: true, que: 'No respondió', arreglo: 'Revisa que el servidor esté arriba y no tarde más de 10 s' },
  bloqueada: { grave: true, que: 'Bloqueó al rastreador', arreglo: 'Revisa el firewall o la protección contra bots: si Google tampoco entra, la página no sale' },
  bucle_redirecciones: { grave: true, que: 'Redirección en círculo', arreglo: 'Corrige las reglas de redirección: la página nunca termina de cargar' },
  enlace_roto: { grave: true, que: 'Enlace a una página rota', arreglo: 'Cambia el enlace a una página que sí exista, o redirige la rota' },
  noindex: { grave: true, que: 'Google tiene prohibido mostrarla', arreglo: 'Quita el noindex si quieres que salga en Google' },
  sin_titulo: { grave: true, que: 'Sin título', arreglo: 'Ponle un título con la búsqueda que quieres ganar' },
  canonical_conflicto: { grave: false, que: 'Canonical contradictorio', arreglo: 'Declara una sola dirección canónica, que responda 200 y sea indexable' },
  contenido_repetido: { grave: false, que: 'Contenido repetido', arreglo: 'Junta las páginas en una, o escribe cada una para su propia búsqueda' },
  titulo_repetido: { grave: false, que: 'Título repetido', arreglo: 'Dale a cada página un título distinto' },
  descripcion_repetida: { grave: false, que: 'Descripción repetida', arreglo: 'Escribe una descripción distinta para cada página' },
  sin_h1: { grave: false, que: 'Sin H1', arreglo: 'Pon un encabezado principal que diga de qué trata' },
  cadena_redirecciones: { grave: false, que: 'Cadena de redirecciones', arreglo: 'Haz que la primera dirección lleve directo a la final, en un solo salto' },
  poco_texto: { grave: false, que: 'Poco texto', arreglo: 'Amplíala con contenido útil, júntala con otra o márcala noindex' },
  sin_descripcion: { grave: false, que: 'Sin descripción', arreglo: 'Escribe la frase que sale debajo del título en Google' },
  sin_enlaces: { grave: false, que: 'Sin enlaces', arreglo: 'Enlaza a páginas relacionadas para que Google y la gente sigan navegando' },
  imagenes_sin_alt: { grave: false, que: 'Imágenes sin texto alternativo', arreglo: 'Describe cada imagen en su alt (alt="" solo si es decorativa)' },
  titulo_largo: { grave: false, que: 'Título muy largo', arreglo: 'Córtalo a menos de 60 caracteres para que Google no lo corte' },
  titulo_corto: { grave: false, que: 'Título muy corto', arreglo: 'Alárgalo a una frase que diga qué ofrece la página' },
  descripcion_larga: { grave: false, que: 'Descripción muy larga', arreglo: 'Déjala en 160 caracteres o menos para que Google no la corte' },
  descripcion_corta: { grave: false, que: 'Descripción muy corta', arreglo: 'Alárgala a 120-160 caracteres con lo que gana quien hace clic' },
  varios_h1: { grave: false, que: 'Más de un H1', arreglo: 'Deja un solo encabezado principal' },
  encabezados_saltados: { grave: false, que: 'Encabezados que saltan niveles', arreglo: 'Baja un nivel a la vez: H1, luego H2, luego H3' },
  lenta: { grave: false, que: 'El servidor tarda en responder', arreglo: 'Usa caché o páginas estáticas para que responda en menos de 1.5 s' },
  canonical_otra: { grave: false, que: 'Apunta su canonical a otra página', arreglo: 'Si esta página debe salir en Google, pon su canonical a sí misma' },
  redirige: { grave: false, que: 'Redirige', arreglo: 'Cambia los enlaces y el sitemap a la dirección final' },
};

/** How many kinds of problem the crawl checks. */
export const CHEQUEOS = Object.keys(PROBLEMAS).length;

export const LARGO_TITULO = 60;
export const CORTO_TITULO = 15;
export const LARGO_DESCRIPCION = 160;
export const CORTO_DESCRIPCION = 70;
/** Fewer visible words than this is a thin page. */
export const POCAS_PALABRAS = 200;
/** Two pages with the same text only count when there is text to compare. */
export const PALABRAS_PARA_COMPARAR = 50;
export const RESPUESTA_LENTA_MS = 1500;

/** Same address for comparing: without #fragment and with or without the final slash. */
const clave = (u: string) => u.replace(/#.*$/, '').replace(/\/$/, '');

export function encontrarProblemas(paginas: PaginaRevisada[], destinos: DestinoRevisado[] = []): Problema[] {
  const out: Problema[] = [];
  const titulos = new Map<string, string[]>();
  const descripciones = new Map<string, string[]>();
  const huellas = new Map<string, string[]>();
  const estados = new Map<string, number>();
  for (const p of paginas) estados.set(clave(p.url), p.estado);
  for (const d of destinos) if (!estados.has(clave(d.url))) estados.set(clave(d.url), d.estado);
  const indexable = new Map<string, boolean>(paginas.map((p) => [clave(p.url), !(p.lectura?.noindex || p.noindexHttp)]));

  for (const p of paginas) {
    if (p.estado === 0) out.push({ tipo: 'no_responde', url: p.url, detalle: 'Sin respuesta' });
    else if (p.estado === 401 || p.estado === 403 || p.estado === 429) out.push({ tipo: 'bloqueada', url: p.url, detalle: `Responde ${p.estado}` });
    else if (p.estado >= 500) out.push({ tipo: 'error_servidor', url: p.url, detalle: `Responde ${p.estado}` });
    else if (p.estado >= 400) out.push({ tipo: 'rota', url: p.url, detalle: `Responde ${p.estado}` });
    else if (p.estado >= 300) {
      const saltos = p.saltos ?? [];
      const final = saltos.at(-1) ?? p.destino;
      const termina = p.estadoFinal && p.estadoFinal >= 400 ? `, termina en ${p.estadoFinal}` : '';
      if (p.bucle) out.push({ tipo: 'bucle_redirecciones', url: p.url, detalle: [p.url, ...saltos].map(ruta).join(' → ') });
      else if (saltos.length >= 2) out.push({ tipo: 'cadena_redirecciones', url: p.url, detalle: `${saltos.length} saltos hasta ${final ? ruta(final) : '?'}${termina}` });
      else out.push({ tipo: 'redirige', url: p.url, detalle: (p.destino ? `→ ${p.destino}` : `Responde ${p.estado}`) + termina });
    }
    if (p.ms !== undefined && p.estado > 0 && p.ms > RESPUESTA_LENTA_MS) out.push({ tipo: 'lenta', url: p.url, detalle: `${(p.ms / 1000).toFixed(1)} s` });

    const l = p.lectura;
    if (!l || p.estado >= 300 || p.estado === 0) continue;
    const noindex = l.noindex || !!p.noindexHttp;
    if (noindex) out.push({ tipo: 'noindex', url: p.url, detalle: l.noindex ? 'meta robots noindex' : 'cabecera X-Robots-Tag noindex' });
    if (!l.titulo) out.push({ tipo: 'sin_titulo', url: p.url, detalle: '' });
    else {
      if (l.titulo.length > LARGO_TITULO) out.push({ tipo: 'titulo_largo', url: p.url, detalle: `${l.titulo.length} caracteres` });
      else if (l.titulo.length < CORTO_TITULO) out.push({ tipo: 'titulo_corto', url: p.url, detalle: `"${l.titulo}"` });
      const k = l.titulo.toLowerCase();
      titulos.set(k, [...(titulos.get(k) ?? []), p.url]);
    }
    if (!l.descripcion) out.push({ tipo: 'sin_descripcion', url: p.url, detalle: '' });
    else {
      if (l.descripcion.length > LARGO_DESCRIPCION) out.push({ tipo: 'descripcion_larga', url: p.url, detalle: `${l.descripcion.length} caracteres` });
      else if (l.descripcion.length < CORTO_DESCRIPCION) out.push({ tipo: 'descripcion_corta', url: p.url, detalle: `${l.descripcion.length} caracteres` });
      const k = l.descripcion.toLowerCase();
      descripciones.set(k, [...(descripciones.get(k) ?? []), p.url]);
    }
    if (l.h1 === 0) out.push({ tipo: 'sin_h1', url: p.url, detalle: '' });
    else if (l.h1 > 1) out.push({ tipo: 'varios_h1', url: p.url, detalle: `${l.h1} encabezados H1` });
    if (l.saltoEncabezado) out.push({ tipo: 'encabezados_saltados', url: p.url, detalle: l.saltoEncabezado });
    if (l.imagenesSinAlt) out.push({ tipo: 'imagenes_sin_alt', url: p.url, detalle: `${l.imagenesSinAlt} de ${l.imagenes}` });

    // Canonical: one clear signal, pointing to a page that answers 200 and can be indexed.
    const canonicales = [...new Set([...l.canonicales, ...(p.canonicalHttp ? [p.canonicalHttp] : [])].map(clave))];
    const propia = clave(p.url);
    const ajena = canonicales.find((c) => c !== propia);
    let conflicto: string | null = null;
    if (canonicales.length > 1) conflicto = `${canonicales.length} canonicales distintos${p.canonicalHttp ? ' (HTML y cabecera)' : ''}`;
    else if (ajena && estados.has(ajena) && estados.get(ajena) !== 200) conflicto = `apunta a una página que responde ${estados.get(ajena)}`;
    else if (ajena && indexable.get(ajena) === false) conflicto = 'apunta a una página con noindex';
    else if (ajena && noindex) conflicto = 'tiene noindex y además canonical a otra página';
    if (conflicto) out.push({ tipo: 'canonical_conflicto', url: p.url, detalle: conflicto });
    else if (ajena) out.push({ tipo: 'canonical_otra', url: p.url, detalle: `→ ${ruta(l.canonical ?? p.canonicalHttp ?? ajena)}` });

    // Thin and duplicate content only matter for pages meant to rank.
    if (!noindex && !ajena) {
      if (l.palabras < POCAS_PALABRAS) out.push({ tipo: 'poco_texto', url: p.url, detalle: `${l.palabras} palabras` });
      if (l.palabras >= PALABRAS_PARA_COMPARAR) huellas.set(l.huella, [...(huellas.get(l.huella) ?? []), p.url]);
    }
    if (l.enlaces === 0) out.push({ tipo: 'sin_enlaces', url: p.url, detalle: '' });

    // Internal links to pages we know are broken (crawled, or checked apart).
    // A 401/403/429 is a door closed to our crawler, not a broken page; unknown targets count as fine.
    const rota = (e: number | undefined) => e !== undefined && e >= 400 && e !== 401 && e !== 403 && e !== 429;
    const rotos = [...new Set(l.internos.map(clave))].filter((u) => rota(estados.get(u)));
    if (rotos.length) out.push({ tipo: 'enlace_roto', url: p.url, detalle: rotos.slice(0, 3).map((u) => `${ruta(u)} (${estados.get(u)})`).join(', ') });
  }
  const repetidos = (grupos: Map<string, string[]>, tipo: TipoProblema) => {
    for (const urls of grupos.values()) if (urls.length > 1) for (const u of urls) out.push({ tipo, url: u, detalle: `Igual en ${urls.length} páginas` });
  };
  repetidos(titulos, 'titulo_repetido');
  repetidos(descripciones, 'descripcion_repetida');
  repetidos(huellas, 'contenido_repetido');
  const orden = Object.keys(PROBLEMAS) as TipoProblema[];
  return out.sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
}

/**
 * Control que debe fallar a propósito (idea de kirillgreen/seo-machine, scripts/audit.mjs, MIT; reescrita).
 * Antes de confiar en el rastreo, los chequeos revisan una página rota inventada: con noindex, sin título,
 * sin H1 y con un enlace interno a una 404. Si alguno no salta, el motor está roto y la corrida se detiene:
 * una auditoría que no puede fallar no prueba nada, y un reporte «sin problemas» sería mentira.
 */
const URL_CONTROL = 'https://control.minilytics.invalid/';
const HTML_CONTROL = '<!doctype html><html><head><meta name="robots" content="noindex"></head><body><p>Página de control que debe fallar.</p><a href="/no-existe/">roto</a></body></html>';
export const DEBE_FALLAR: TipoProblema[] = ['noindex', 'sin_titulo', 'sin_h1', 'enlace_roto'];

export function controlSalud(motor: typeof encontrarProblemas = encontrarProblemas): void {
  const pagina: PaginaRevisada = { url: URL_CONTROL, estado: 200, lectura: leerPagina(HTML_CONTROL, URL_CONTROL) };
  const vistos = new Set(motor([pagina], [{ url: new URL('/no-existe/', URL_CONTROL).toString(), estado: 404 }]).map((p) => p.tipo));
  const faltan = DEBE_FALLAR.filter((t) => !vistos.has(t));
  if (faltan.length) throw new Error(`Control de la auditoría falló: la página rota de prueba no marcó ${faltan.join(', ')}. No se corre la Salud del sitio hasta arreglar los chequeos (src/worker/lib/salud.ts)`);
}

/** Internal links of the crawled pages that weren't crawled, the most linked first: worth checking. */
export function destinosPorRevisar(paginas: PaginaRevisada[], max: number): string[] {
  const vistas = new Set(paginas.flatMap((p) => [p.url, ...(p.saltos ?? [])]).map(clave));
  const cuenta = new Map<string, number>();
  for (const p of paginas) for (const u of new Set(p.lectura?.internos ?? [])) if (!vistas.has(clave(u))) cuenta.set(u, (cuenta.get(u) ?? 0) + 1);
  return [...cuenta.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(0, max))
    .map(([u]) => u);
}

// ---------- DataForSEO

export interface Velocidad {
  url: string;
  /** Lighthouse performance score, 0 to 100, on a phone. */
  puntaje: number | null;
  /** Largest Contentful Paint, seconds. */
  lcp: number | null;
  cls: number | null;
}

/** Reads one Lighthouse result (on_page/lighthouse/live/json). Missing numbers stay null. */
export function leerLighthouse(r: any, url: string): Velocidad {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const score = n(r?.categories?.performance?.score);
  const lcp = n(r?.audits?.['largest-contentful-paint']?.numericValue);
  const cls = n(r?.audits?.['cumulative-layout-shift']?.numericValue);
  return { url, puntaje: score === null ? null : Math.round(score * 100), lcp: lcp === null ? null : Math.round(lcp / 100) / 10, cls: cls === null ? null : Math.round(cls * 1000) / 1000 };
}

export interface Backlinks {
  dominios: number | null;
  enlaces: number | null;
  rotos: number | null;
  /** DataForSEO rank, 0 to 100. */
  rank: number | null;
}

/** Reads backlinks/summary/live. */
export function leerBacklinks(r: any): Backlinks {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return { dominios: n(r?.referring_domains), enlaces: n(r?.backlinks), rotos: n(r?.broken_backlinks), rank: n(r?.rank) };
}

export const tareaBacklinks = (dominio: string) => ({
  target: dominio.replace(/^www\./, ''),
  include_subdomains: true,
  include_indirect_links: true,
  exclude_internal_backlinks: true,
  backlinks_status_type: 'live',
  rank_scale: 'one_hundred',
});

export const tareaLighthouse = (url: string) => ({ url, for_mobile: true, categories: ['performance'] });

// ---------- reporte

export interface DatosSalud {
  hoy: string;
  mesNombre: string;
  dominio: string;
  /** Where the list of pages came from. */
  origen: 'sitemap' | 'portada';
  paginas: PaginaRevisada[];
  /** Internal link targets checked apart (not crawled). */
  destinos?: DestinoRevisado[];
  velocidad: Velocidad[];
  /** Why Lighthouse didn't run (no key, cap, error), or null. */
  velocidadError: string | null;
  backlinks: Backlinks | null;
  backlinksAntes: Backlinks | null;
  backlinksError: string | null;
  costoUsd: number;
}

const fmt = (n: number) => n.toLocaleString('es-MX');
const diferencia = (a: number | null, b: number | null | undefined) => (a === null || b === null || b === undefined ? null : a - b);

export function reporteSalud(d: DatosSalud): ReporteEntrada {
  const problemas = encontrarProblemas(d.paginas, d.destinos ?? []);
  const graves = problemas.filter((p) => PROBLEMAS[p.tipo].grave);
  const sanas = d.paginas.filter((p) => !problemas.some((x) => x.url === p.url)).length;
  const lentas = d.velocidad.filter((v) => v.puntaje !== null && v.puntaje < 50);
  const bloques: Record<string, unknown>[] = [];

  const dd = diferencia(d.backlinks?.dominios ?? null, d.backlinksAntes?.dominios);
  bloques.push({
    tipo: 'cifras',
    titulo: `${d.dominio} en ${d.mesNombre}`,
    items: [
      { etiqueta: 'Páginas revisadas', valor: fmt(d.paginas.length), detalle: d.origen === 'sitemap' ? 'del sitemap' : 'enlazadas desde la portada', tono: 'nota' },
      { etiqueta: 'Problemas graves', valor: fmt(graves.length), detalle: graves.length ? 'rotas, bloqueadas, sin título o fuera de Google' : 'ninguno', tono: graves.length ? 'mal' : 'bien' },
      { etiqueta: 'Páginas sin problemas', valor: fmt(sanas), detalle: `de ${fmt(d.paginas.length)}`, tono: sanas === d.paginas.length ? 'bien' : 'nota' },
      d.backlinks?.dominios != null
        ? { etiqueta: 'Sitios que te enlazan', valor: fmt(d.backlinks.dominios), detalle: dd === null ? 'primera medición' : `${dd >= 0 ? '+' : ''}${fmt(dd)} vs mes anterior`, tono: dd === null || dd === 0 ? 'nota' : dd > 0 ? 'bien' : 'mal' }
        : // Estados honestos (lib/estados.ts): nunca «—» ni 0 cuando no se midió; se dice por qué.
          (() => {
            const c = cifra({ conectado: !!d.backlinksError || !!d.backlinks, que: 'DataForSEO (backlinks)', error: d.backlinksError ? `${d.backlinksError}; se reintenta el mes que entra` : undefined, valor: null });
            return { etiqueta: 'Sitios que te enlazan', valor: c.estado === 'error' ? 'error' : 'sin datos', detalle: c.texto, tono: 'nota' };
          })(),
    ],
  });

  if (problemas.length) {
    // One row per kind, with up to 3 example pages: a list of 25 x 10 would bury what matters.
    const porTipo = new Map<TipoProblema, Problema[]>();
    for (const p of problemas) porTipo.set(p.tipo, [...(porTipo.get(p.tipo) ?? []), p]);
    bloques.push({
      tipo: 'tabla',
      titulo: 'Qué arreglar, de lo más grave a lo menos',
      columnas: ['Problema', 'Páginas', 'Ejemplos', 'Qué hacer'],
      filas: [...porTipo.entries()].map(([t, ps]) => [PROBLEMAS[t].que, ps.length, ps.slice(0, 3).map((p) => ruta(p.url) + (p.detalle ? ` (${p.detalle})` : '')).join(', '), PROBLEMAS[t].arreglo]),
      pie: `${CHEQUEOS} chequeos sobre las páginas revisadas${d.destinos?.length ? ` y ${fmt(d.destinos.length)} enlaces internos más` : ''}. Solo cuenta lo que se vio en el rastreo: lo que no se revisó no se da por bueno ni por malo.`,
    });
  } else {
    bloques.push({ tipo: 'texto', titulo: 'Qué arreglar', texto: `Las ${fmt(d.paginas.length)} páginas revisadas pasan los ${CHEQUEOS} chequeos: responden bien, con título, descripción, un H1, canonical claro y texto propio.`, tono: 'bien' });
  }

  if (d.velocidad.length) {
    bloques.push({
      tipo: 'tabla',
      titulo: 'Velocidad en celular (Lighthouse)',
      columnas: ['Página', 'Puntaje', 'Carga lo principal', 'Se mueve (CLS)'],
      filas: d.velocidad.map((v) => [ruta(v.url), v.puntaje ?? '—', v.lcp === null ? '—' : `${v.lcp} s`, v.cls ?? '—']),
      pie: 'Puntaje de 0 a 100: 90+ es bueno, menos de 50 es lento. Lo principal debería cargar en menos de 2.5 s y moverse menos de 0.1.',
    });
  } else if (d.velocidadError) {
    bloques.push({ tipo: 'texto', titulo: 'Velocidad', texto: `No se midió: ${d.velocidadError}`, tono: 'nota' });
  }

  if (d.backlinks) {
    const de = diferencia(d.backlinks.enlaces, d.backlinksAntes?.enlaces);
    bloques.push({
      tipo: 'texto',
      titulo: 'Quién te enlaza',
      texto:
        `${fmt(d.backlinks.dominios ?? 0)} sitios te enlazan con ${fmt(d.backlinks.enlaces ?? 0)} enlaces` +
        (de === null ? ' (primera medición; el mes que entra se compara).' : ` (${de >= 0 ? '+' : ''}${fmt(de)} enlaces vs el mes anterior).`) +
        (d.backlinks.rotos ? ` ${fmt(d.backlinks.rotos)} apuntan a páginas que ya no existen: redirígelas para no perderlos.` : ''),
      tono: d.backlinks.rotos ? 'alerta' : 'nota',
    });
  } else if (d.backlinksError) {
    bloques.push({ tipo: 'texto', titulo: 'Quién te enlaza', texto: `No se pudo leer: ${d.backlinksError}`, tono: 'nota' });
  }

  const partes = [graves.length ? `${graves.length} problemas graves` : 'sin problemas graves', `${problemas.length - graves.length} por pulir`];
  if (lentas.length) partes.push(`${lentas.length} de ${d.velocidad.length} páginas clave lentas en celular`);
  return {
    tipo: 'salud',
    titulo: `Salud del sitio de ${d.mesNombre}`,
    fecha: d.hoy,
    resumen: `${d.paginas.length} páginas revisadas: ${partes.join(', ')}.`,
    // Never the DataForSEO cost: clients read this report, and the real cost would show our markup.
    fuentes: `Rastreo propio de ${d.paginas.length} páginas (${d.origen === 'sitemap' ? 'del sitemap' : 'enlazadas desde la portada'}), Lighthouse y Backlinks de DataForSEO.`,
    bloques,
  };
}
