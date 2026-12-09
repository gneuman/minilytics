/**
 * Redirects 301 sin pagar otra herramienta: la URL vieja y la nueva suman juntas bajo la página
 * a la que llega la cadena (A → B → C cuenta todo en C). Cada fila de Search Console se asigna a
 * un solo destino, así que el padre incluye a sus hijos sin contar nada dos veces.
 *
 * Todo aquí es puro (sin D1 ni Google) para poder probarlo.
 */

export interface Redirect {
  desde: string;
  hacia: string;
  dia: string;
  fuente?: string | null;
}

/** Lo mínimo que necesita agrupar: una fila de páginas de Search Console con su periodo anterior. */
export interface FilaPagina {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  prevClicks: number;
  prevImpressions: number;
  prevPosition: number | null;
}

/** Una URL vieja dentro de su página destino: lo que aportó y desde cuándo redirige. */
export interface Hijo {
  key: string;
  dia: string | null;
  /** Las URLs intermedias de la cadena, de la vieja hacia el destino (vacío si redirige directo). */
  via: string[];
  clicks: number;
  impressions: number;
  position: number;
  prevClicks: number;
  prevImpressions: number;
}

export type FilaAgrupada<T extends FilaPagina = FilaPagina> = T & {
  /** Las URLs viejas que suman en esta fila. Solo existe si hay al menos una. */
  hijos?: Hijo[];
  /** Lo de la URL destino sola, sin los hijos. Solo existe si hay hijos. */
  propia?: { clicks: number; impressions: number; prevClicks: number; prevImpressions: number };
};

const MAX_SALTOS = 20;

/**
 * La ruta de una URL tal como la guarda Search Console en las tablas (`pathname + search`).
 * Una URL de otro dominio se queda completa; `dominio` es el del sitio (con o sin www).
 */
export function normalizar(u: string, dominio?: string): string {
  const s = String(u ?? '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    try {
      const x = new URL(s);
      const host = x.hostname.toLowerCase().replace(/^www\./, '');
      const propio = dominio ? dominio.toLowerCase().replace(/^www\./, '') : null;
      if (propio && host !== propio) return x.origin + x.pathname + x.search;
      return x.pathname + x.search;
    } catch {
      return s;
    }
  }
  const sinHash = s.split('#')[0];
  return sinHash.startsWith('/') ? sinHash : `/${sinHash}`;
}

/** Sigue la cadena desde `url` hasta su destino final. Un ciclo se corta antes de repetir. */
export function resolver(mapa: Map<string, string>, url: string): { destino: string; via: string[] } {
  const visto = new Set([url]);
  const camino: string[] = [];
  let actual = url;
  for (let i = 0; i < MAX_SALTOS; i++) {
    const sig = mapa.get(actual);
    if (sig === undefined || visto.has(sig)) break;
    camino.push(sig);
    visto.add(sig);
    actual = sig;
  }
  return { destino: actual, via: camino.slice(0, -1) };
}

/** ¿Guardar desde → hacia cerraría un ciclo con los que ya hay? */
export function haceCiclo(mapa: Map<string, string>, desde: string, hacia: string): boolean {
  if (desde === hacia) return true;
  const m = new Map(mapa);
  m.set(desde, hacia);
  let actual = hacia;
  for (let i = 0; i <= m.size; i++) {
    if (actual === desde) return true;
    const sig = m.get(actual);
    if (sig === undefined) return false;
    actual = sig;
  }
  return true;
}

/**
 * Junta las filas de páginas: cada URL vieja suma en su destino final y aparece como hijo.
 * Clics e impresiones se suman; CTR y posición se recalculan (posición ponderada por impresiones).
 * Devuelve las filas ordenadas por clics y luego impresiones.
 */
export function agrupar<T extends FilaPagina>(filas: T[], redirects: Redirect[]): FilaAgrupada<T>[] {
  if (!redirects.length) return filas;
  const mapa = new Map(redirects.map((r) => [r.desde, r.hacia]));
  const dia = new Map(redirects.map((r) => [r.desde, r.dia]));
  const grupos = new Map<string, { propia: T | null; hijos: { fila: T; via: string[] }[] }>();
  for (const f of filas) {
    const { destino, via } = resolver(mapa, f.key);
    const g = grupos.get(destino) ?? { propia: null, hijos: [] };
    if (destino === f.key) {
      // La misma ruta puede llegar dos veces (dos hosts): se suma como propia.
      g.propia = g.propia ? (sumar([g.propia, f], f.key) as T) : f;
    } else g.hijos.push({ fila: f, via });
    grupos.set(destino, g);
  }
  const out: FilaAgrupada<T>[] = [];
  for (const [destino, g] of grupos) {
    if (!g.hijos.length) {
      out.push(g.propia!);
      continue;
    }
    const todas = [...(g.propia ? [g.propia] : []), ...g.hijos.map((h) => h.fila)];
    const base = sumar(todas, destino);
    const p = g.propia;
    out.push({
      ...(p ?? {}),
      ...base,
      propia: { clicks: p?.clicks ?? 0, impressions: p?.impressions ?? 0, prevClicks: p?.prevClicks ?? 0, prevImpressions: p?.prevImpressions ?? 0 },
      hijos: g.hijos
        .map(({ fila, via }) => ({
          key: fila.key,
          dia: dia.get(fila.key) ?? null,
          via,
          clicks: fila.clicks,
          impressions: fila.impressions,
          position: fila.position,
          prevClicks: fila.prevClicks,
          prevImpressions: fila.prevImpressions,
        }))
        .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions),
    } as FilaAgrupada<T>);
  }
  return out.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

function sumar(filas: FilaPagina[], key: string): FilaPagina {
  let clicks = 0, impressions = 0, pos = 0, prevClicks = 0, prevImpressions = 0, prevPos = 0;
  for (const f of filas) {
    clicks += f.clicks;
    impressions += f.impressions;
    pos += f.position * f.impressions;
    prevClicks += f.prevClicks;
    prevImpressions += f.prevImpressions;
    if (f.prevPosition !== null) prevPos += f.prevPosition * f.prevImpressions;
  }
  return {
    key,
    clicks,
    impressions,
    ctr: impressions ? clicks / impressions : 0,
    position: impressions ? pos / impressions : 0,
    prevClicks,
    prevImpressions,
    prevPosition: prevImpressions ? prevPos / prevImpressions : null,
  };
}

/**
 * Lee un archivo `_redirects` (Cloudflare Pages / Netlify): `desde hacia [código]`.
 * Solo entran los permanentes (301 y 308); sin código, Cloudflare manda 302, así que no entra.
 * Los comodines (`*`, `:splat`, `:param`) no se pueden sumar URL por URL y se dejan fuera.
 */
export function leerArchivoRedirects(texto: string, dominio?: string): { redirects: { desde: string; hacia: string }[]; ignorados: { linea: string; razon: string }[] } {
  const redirects: { desde: string; hacia: string }[] = [];
  const ignorados: { linea: string; razon: string }[] = [];
  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.trim();
    if (!linea || linea.startsWith('#')) continue;
    const [a, b, codigo] = linea.split(/\s+/);
    if (!a || !b) {
      ignorados.push({ linea, razon: 'falta el destino' });
      continue;
    }
    const cod = (codigo ?? '').replace(/!$/, '');
    if (cod !== '301' && cod !== '308') {
      ignorados.push({ linea, razon: cod ? `es ${cod}, no 301` : 'sin código es 302, no 301' });
      continue;
    }
    if (/[*]|\/:[a-z]/i.test(a)) {
      ignorados.push({ linea, razon: 'comodín' });
      continue;
    }
    redirects.push({ desde: normalizar(a, dominio), hacia: normalizar(b, dominio) });
  }
  return { redirects, ignorados };
}
