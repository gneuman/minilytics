/**
 * Guardián de 404 (GRO-1099): la regla de qué 404 merece una pregunta y qué aprende de las respuestas.
 * Lógica pura, sin D1: la usa src/worker/guardian404.ts y la prueban los tests.
 *
 * - Cada ruta se cuenta siempre (la lista). Solo se pregunta cuando cruza el umbral.
 * - Lo decidido no vuelve a preguntarse. «Dejar pasar» (ignorar) se sigue contando, sin aviso.
 * - Tres rutas ignoradas con el mismo patrón proponen el patrón una sola vez; aceptado, cubre las nuevas.
 */

export interface Umbral {
  /** Personas distintas en la ventana. */
  personas: number;
  /** O personas que llegaron desde otro sitio (un enlace roto afuera). */
  externas: number;
  dias: number;
}
export const UMBRAL_DEFAULT: Umbral = { personas: 10, externas: 3, dias: 7 };

export type Estado = 'avisada' | 'ignorar' | 'atendida' | 'propuesta' | 'aceptada' | 'rechazada';
export interface Regla {
  clave: string;
  tipo: 'ruta' | 'patron';
  estado: Estado;
  issue: string | null;
  avisada_con: number | null;
  /** Última vez que el barrido o n8n tocaron la clave (ms). */
  actualizado?: number | null;
}

export interface Conteo {
  ruta: string;
  visitas: number;
  personas: number;
  externas: number;
  referers: string[];
  primera: number;
  ultima: number;
}

export interface Aviso {
  clave: string;
  tipo: 'ruta' | 'patron';
  personas: number;
  externas: number;
  referers: string[];
  /** Rutas que cubre (patrón) o la ruta misma. */
  rutas: string[];
  /** Issue ya abierto: solo se comenta el nuevo conteo. */
  issue: string | null;
}

export const MAX_AVISOS = 10;
/** Una clave avisada que sigue sin issue después de esto se vuelve a avisar: n8n falló al crearlo. */
export const REINTENTO_MS = 20 * 3_600_000;
const sinIssueViejo = (r: Regla, ahora: number) => !r.issue && (r.actualizado ?? 0) < ahora - REINTENTO_MS;

/** Minúsculas, sin query ni hash, decodificada y sin "/" final (igual que normalizePath del colector). */
export function normalizar(ruta: string): string {
  let p = (ruta || '/').split(/[?#]/)[0];
  try {
    p = decodeURI(p);
  } catch {}
  p = p.toLowerCase();
  if (!p.startsWith('/')) p = '/' + p;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p.slice(0, 500);
}

// Escáneres de vulnerabilidades y archivos que ningún humano pide: se cuentan, nunca preguntan.
const RUIDO = [
  /^\/wp-/,
  /^\/wordpress/,
  /\.(php|asp|aspx|jsp|cgi|env|ini|sql|bak|old|log|yml|yaml|git)$/,
  /^\/\.(git|env|aws|ssh|vscode|well-known\/(?!security))/,
  /xmlrpc/,
  /^\/(cgi-bin|phpmyadmin|admin\.php|vendor|boaform|actuator)\b/,
  /\.(map|ico|png|jpe?g|gif|svg|webp|css|js|woff2?|ttf)$/,
];
export const esRuido = (ruta: string) => RUIDO.some((r) => r.test(ruta));

/** Los patrones de una ruta: su extensión y su primer tramo (si tiene más de uno). */
export function patronesDe(ruta: string): string[] {
  const out: string[] = [];
  const ext = /\.([a-z0-9]{1,6})$/.exec(ruta);
  if (ext) out.push(`ext:.${ext[1]}`);
  const tramos = ruta.split('/').filter(Boolean);
  if (tramos.length > 1) out.push(`pre:/${tramos[0]}`);
  return out;
}

export function cubre(patron: string, ruta: string): boolean {
  if (patron.startsWith('ext:')) return ruta.endsWith(patron.slice(4));
  if (patron.startsWith('pre:')) {
    const p = patron.slice(4);
    return ruta === p || ruta.startsWith(p + '/');
  }
  return false;
}

/** Qué regla manda sobre una ruta: la de la ruta exacta y, si no hay, un patrón aceptado. */
export function reglaQueAplica(ruta: string, reglas: Map<string, Regla>): Regla | null {
  const exacta = reglas.get(ruta);
  if (exacta) return exacta;
  for (const r of reglas.values()) if (r.tipo === 'patron' && r.estado === 'aceptada' && cubre(r.clave, ruta)) return r;
  return null;
}

export const cruzaUmbral = (c: { personas: number; externas: number }, u: Umbral) => c.personas >= u.personas || c.externas >= u.externas;

/**
 * Patrones nuevos a proponer: 3 o más rutas «ignorar» que comparten extensión o primer tramo, y que
 * nunca se propusieron (una propuesta rechazada no vuelve).
 */
export function proponerPatrones(reglas: Map<string, Regla>, minimo = 3): { clave: string; rutas: string[] }[] {
  const grupos = new Map<string, string[]>();
  for (const r of reglas.values()) {
    if (r.tipo !== 'ruta' || r.estado !== 'ignorar') continue;
    for (const p of patronesDe(r.clave)) grupos.set(p, [...(grupos.get(p) ?? []), r.clave]);
  }
  return [...grupos]
    .filter(([p, rutas]) => rutas.length >= minimo && !reglas.has(p))
    .map(([clave, rutas]) => ({ clave, rutas: rutas.sort() }))
    .sort((a, b) => b.rutas.length - a.rutas.length || a.clave.localeCompare(b.clave));
}

export type Situacion = 'contando' | 'ruido' | 'avisar' | 'avisada' | 'ignorar' | 'atendida' | 'patron';

/** Qué le toca a una ruta contada, según sus reglas y el umbral. */
export function situacion(c: Conteo, reglas: Map<string, Regla>, u: Umbral, ahora = Date.now()): Situacion {
  const r = reglaQueAplica(c.ruta, reglas);
  if (r?.tipo === 'patron') return 'patron';
  if (r?.estado === 'ignorar' || r?.estado === 'atendida') return r.estado;
  if (r?.estado === 'avisada') {
    if (sinIssueViejo(r, ahora)) return 'avisar';
    return (r.avisada_con ?? 0) > 0 && c.personas >= 2 * (r.avisada_con ?? 0) ? 'avisar' : 'avisada';
  }
  if (esRuido(c.ruta)) return 'ruido';
  return cruzaUmbral(c, u) ? 'avisar' : 'contando';
}

/**
 * El barrido: de las rutas contadas, cuáles se avisan hoy (las de más personas primero, máximo 10,
 * los patrones propuestos antes que las rutas) y los totales para el resumen.
 */
export function elegir(conteos: Conteo[], reglas: Map<string, Regla>, u: Umbral, max = MAX_AVISOS, ahora = Date.now()) {
  const totales: Record<Situacion, number> = { contando: 0, ruido: 0, avisar: 0, avisada: 0, ignorar: 0, atendida: 0, patron: 0 };
  const avisos: Aviso[] = [];
  for (const c of conteos) {
    const s = situacion(c, reglas, u, ahora);
    totales[s]++;
    if (s === 'avisar') {
      avisos.push({ clave: c.ruta, tipo: 'ruta', personas: c.personas, externas: c.externas, referers: c.referers, rutas: [c.ruta], issue: reglas.get(c.ruta)?.issue ?? null });
    }
  }
  avisos.sort((a, b) => b.personas - a.personas || b.externas - a.externas || a.clave.localeCompare(b.clave));
  // Propuestas nuevas, y las que se marcaron pero n8n no alcanzó a abrir su issue.
  const pendientes = [...reglas.values()]
    .filter((r) => r.tipo === 'patron' && r.estado === 'propuesta' && sinIssueViejo(r, ahora))
    .map((r) => ({ clave: r.clave, rutas: [...reglas.values()].filter((x) => x.tipo === 'ruta' && x.estado === 'ignorar' && cubre(r.clave, x.clave)).map((x) => x.clave).sort() }));
  const patrones: Aviso[] = [...proponerPatrones(reglas), ...pendientes].map((p) => ({ clave: p.clave, tipo: 'patron', personas: 0, externas: 0, referers: [], rutas: p.rutas, issue: null }));
  return { avisos: [...patrones, ...avisos].slice(0, max), totales };
}

/** Un referer cuenta como externo si viene de otro dominio (no del sitio ni de sus subdominios). */
export function esExterno(referer: string | null | undefined, dominio: string): boolean {
  if (!referer) return false;
  let host: string;
  try {
    host = new URL(referer).hostname;
  } catch {
    return false;
  }
  const h = host.replace(/^www\./, '').toLowerCase();
  const d = dominio.replace(/^www\./, '').toLowerCase();
  return !!h && h !== d && !h.endsWith('.' + d);
}

/** Una línea en palabras para el título del issue. */
export function titulo(a: Aviso, dominio: string): string {
  if (a.tipo === 'patron') {
    const que = a.clave.startsWith('ext:') ? `que terminan en ${a.clave.slice(4)}` : `que empiezan con ${a.clave.slice(4)}`;
    return `Decidir si el guardián deja pasar todas las páginas 404 ${que} en ${dominio} (ya dejaste pasar ${a.rutas.length})`;
  }
  return `Decidir si ${a.clave} se crea, se redirige o se deja pasar en ${dominio} (${a.personas} ${a.personas === 1 ? 'persona' : 'personas'})`;
}

/**
 * Lo que dice Linear se vuelve regla. Ruta: cancelada o duplicada = «dejar pasar»; en curso o
 * terminada = la tomaron (crear o redirigir). Patrón: cancelado = no; en curso o terminado = sí.
 * Triage, Backlog y Todo todavía no son decisión: moverlo de cola no dice qué se quiere.
 */
export function decisionDeLinear(tipo: 'ruta' | 'patron', estadoTipo: string): Estado | null {
  const t = estadoTipo.toLowerCase();
  const cancelado = t === 'canceled' || t === 'cancelled' || t === 'duplicate';
  const tomada = t === 'started' || t === 'completed';
  if (!cancelado && !tomada) return null;
  if (tipo === 'ruta') return cancelado ? 'ignorar' : 'atendida';
  return cancelado ? 'rechazada' : 'aceptada';
}
