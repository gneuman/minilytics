/**
 * Cinco estados honestos para cualquier número que lea una persona (idea de kirillgreen/seo-machine,
 * references/states.md, MIT; reescrita en español). Mismas palabras en todas partes, para aprenderlas una vez:
 *
 * - no_conectado: «sin datos: no está conectado». La fuente no existe o no se puede leer. Nunca 0, «—» ni vacío.
 * - temprano:     «muy pronto: N de M». La muestra no llega al mínimo: no se concluye ni se recomienda nada.
 * - enviado:      «enviado el <fecha>, aún no indexado». Se mandó a Google o IndexNow y Search Console no lo ve.
 * - retenido:     «retenido: <razón>». No se actúa a propósito (falta una fuente, un tope, un [TK]).
 * - error:        «error: qué falló y cómo arreglarlo». Nunca se esconde detrás de «sin datos».
 * - ok:           el número, con su unidad.
 */
export type EstadoCifra = 'ok' | 'no_conectado' | 'temprano' | 'enviado' | 'retenido' | 'error';

export interface Cifra {
  estado: EstadoCifra;
  /** null en todo estado menos `ok` y `temprano`: nadie debe leer un 0 que no se midió. */
  valor: number | null;
  /** La frase lista para mostrar. */
  texto: string;
}

export interface EntradaCifra {
  /** ¿La fuente está conectada? false = no_conectado, gane lo que gane lo demás. */
  conectado: boolean;
  /** Qué es, para el texto de no_conectado («Search Console», «libro de afirmaciones»). */
  que?: string;
  valor?: number | null;
  unidad?: string;
  /** Muestra mínima: con menos, `temprano`. */
  minimo?: number;
  /** Qué tanto se lleva de la muestra (por omisión, `valor`). */
  muestra?: number;
  /** Fecha (AAAA-MM-DD) en que se envió a indexar, si aún no está indexado. */
  enviado?: string;
  /** Razón para retener, si se retiene a propósito. */
  retenido?: string;
  /** Qué falló y cómo arreglarlo. */
  error?: string;
}

const fmt = (n: number) => n.toLocaleString('es-MX');

/** El orden importa: un error o una fuente sin conectar ganan a cualquier número. */
export function cifra(e: EntradaCifra): Cifra {
  if (e.error) return { estado: 'error', valor: null, texto: `error: ${e.error}` };
  if (!e.conectado) return { estado: 'no_conectado', valor: null, texto: `sin datos: ${e.que ? `${e.que} no está conectado` : 'no está conectado'}` };
  if (e.retenido) return { estado: 'retenido', valor: e.valor ?? null, texto: `retenido: ${e.retenido}` };
  if (e.enviado) return { estado: 'enviado', valor: null, texto: `enviado el ${e.enviado}, aún no indexado` };
  const v = e.valor ?? null;
  if (v === null) return { estado: 'error', valor: null, texto: 'error: la fuente está conectada pero no dio número; revisa la conexión' };
  const muestra = e.muestra ?? v;
  if (e.minimo !== undefined && muestra < e.minimo) return { estado: 'temprano', valor: v, texto: `muy pronto: ${fmt(muestra)} de ${fmt(e.minimo)}` };
  return { estado: 'ok', valor: v, texto: e.unidad ? `${fmt(v)} ${e.unidad}` : fmt(v) };
}
