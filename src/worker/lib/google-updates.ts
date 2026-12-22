/**
 * Google's ranking updates (core, spam), to answer «¿fue la actualización de Google?» with dates
 * and the site's own numbers. The live feed (status.search.google.com/incidents.json) only keeps
 * the latest incidents, so a saved history fills the rest. History copied from iannuttall/seo
 * (Apache-2.0), which reads Google's Search Status Dashboard; checked 2026-12-19.
 */

export interface Actualizacion {
  id: string;
  nombre: string;
  inicio: string; // YYYY-MM-DD
  fin: string | null;
  tipo: 'core' | 'spam' | 'otra';
  fuente: string;
}

const H: [string, string, string, string][] = [
  ['heo3hA3QQ3rnMjqxFW5z', '2026-12-08', '2026-12-09', 'December 2026 spam update'],
  ['AXrqxXXdtSjj3672ux7X', '2026-12-02', '2026-12-18', 'December 2026 core update'],
  ['WLxcJyC6jMWMfryxsKMc', '2026-11-10', '2026-11-24', 'November 2026 core update'],
  ['XhUDXP7A67iHCD2kmbVu', '2026-09-24', '2026-10-08', 'September 2026 spam update'],
  ['LEubPCm2octf2uMqCFKE', '2026-08-18', '2026-08-21', 'August 2026 spam update'],
  ['YUX1peHev5a4fkxLDiUQ', '2026-06-24', '2026-06-26', 'June 2026 spam update'],
  ['wdAXJk6LRRihEjpzEeWE', '2026-05-21', '2026-06-02', 'May 2026 core update'],
  ['7eTbAa2jWdToLkraZj5y', '2026-03-27', '2026-04-08', 'March 2026 core update'],
  ['VbnSXAH4SmEcxPtx4YSD', '2026-03-24', '2026-03-25', 'March 2026 spam update'],
  ['DsirqJ1gpPRgVQeccPRv', '2025-12-11', '2025-12-29', 'December 2025 core update'],
  ['', '2025-08-26', '2025-09-22', 'August 2025 spam update'],
  ['', '2025-06-30', '2025-07-17', 'June 2025 core update'],
  ['', '2025-03-13', '2025-03-27', 'March 2025 core update'],
  ['', '2024-12-19', '2024-12-26', 'December 2024 spam update'],
  ['', '2024-12-12', '2024-12-18', 'December 2024 core update'],
  ['', '2024-11-11', '2024-12-05', 'November 2024 core update'],
  ['', '2024-08-15', '2024-09-03', 'August 2024 core update'],
  ['', '2024-06-20', '2024-06-27', 'June 2024 spam update'],
  ['', '2024-03-05', '2024-03-20', 'March 2024 spam update'],
  ['', '2024-03-05', '2024-04-19', 'March 2024 core update'],
];

const tipoDe = (n: string): Actualizacion['tipo'] => (/core/i.test(n) ? 'core' : /spam/i.test(n) ? 'spam' : 'otra');

export const HISTORIAL: Actualizacion[] = H.map(([id, inicio, fin, nombre]) => ({
  id: id || `${inicio}-${tipoDe(nombre)}`,
  nombre,
  inicio,
  fin,
  tipo: tipoDe(nombre),
  fuente: 'https://status.search.google.com/products/rGHU1u87FJnkP6W2GwMi/history',
}));

export interface Incidente {
  id: string;
  begin: string;
  end?: string | null;
  external_desc: string;
  service_name?: string;
  uri?: string;
}

/** Live ranking incidents win over the saved copy (a rollout that ended shows its end). Newest first. */
export function juntar(vivos: Incidente[]): Actualizacion[] {
  const m = new Map(HISTORIAL.map((a) => [a.id, a]));
  for (const i of vivos) {
    if (i.service_name && i.service_name !== 'Ranking') continue;
    const tipo = tipoDe(i.external_desc);
    if (tipo === 'otra') continue;
    const a: Actualizacion = {
      id: i.id,
      nombre: i.external_desc,
      inicio: i.begin.slice(0, 10),
      fin: i.end ? i.end.slice(0, 10) : null,
      tipo,
      fuente: i.uri ? `https://status.search.google.com/${i.uri}` : HISTORIAL[0].fuente,
    };
    // The saved copy may have a generated id: match by name too.
    for (const [k, v] of m) if (v.nombre === a.nombre) m.delete(k);
    m.set(a.id, a);
  }
  return [...m.values()].sort((a, b) => (a.inicio < b.inicio ? 1 : a.inicio > b.inicio ? -1 : 0));
}

/** Updates that overlap [desde, hasta] (YYYY-MM-DD). */
export const enVentana = (lista: Actualizacion[], desde: string, hasta: string) =>
  lista.filter((a) => a.inicio <= hasta && (a.fin ?? '9999-12-31') >= desde);

export interface Dia {
  date: string;
  clicks: number;
  impressions: number;
}

const suma = (d: Dia[]) => d.reduce((s, x) => ({ clics: s.clics + x.clicks, impresiones: s.impresiones + x.impressions }), { clics: 0, impresiones: 0 });
const cambio = (a: number, b: number) => (a ? Math.round(((b - a) / a) * 1000) / 10 : null);

/**
 * The `dias` before `fecha` against the `dias` after it, and whether that change is outside the
 * site's normal movement: the same comparison at every earlier day with enough history gives the
 * range (5th to 95th percentile) of what is normal. Timing, never the cause.
 */
export function comparar(serie: Dia[], fecha: string, dias: number) {
  const orden = [...serie].sort((a, b) => (a.date < b.date ? -1 : 1));
  const i = orden.findIndex((d) => d.date >= fecha);
  if (i < 0) return null;
  const antes = orden.slice(Math.max(0, i - dias), i);
  const despues = orden.slice(i, i + dias);
  const a = suma(antes);
  const d = suma(despues);
  const cambios: number[] = [];
  for (let j = dias; j + dias <= i - dias; j += 7) {
    const x = suma(orden.slice(j - dias, j)).clics;
    const y = suma(orden.slice(j, j + dias)).clics;
    if (x >= 10) cambios.push((y - x) / x);
  }
  cambios.sort((x, y) => x - y);
  const pct = (p: number) => (cambios.length ? Math.round(cambios[Math.min(cambios.length - 1, Math.floor(p * cambios.length))] * 1000) / 10 : null);
  const normal = cambios.length >= 6 ? { desde: pct(0.05), hasta: pct(0.95), muestras: cambios.length } : null;
  const cClics = cambio(a.clics, d.clics);
  return {
    antes: { desde: antes[0]?.date ?? null, hasta: antes[antes.length - 1]?.date ?? null, ...a },
    despues: { desde: despues[0]?.date ?? null, hasta: despues[despues.length - 1]?.date ?? null, dias: despues.length, ...d },
    cambio: { clics: cClics, impresiones: cambio(a.impresiones, d.impresiones) },
    normal,
    fueraDeLoNormal: normal && cClics != null && normal.desde != null && normal.hasta != null ? cClics < normal.desde || cClics > normal.hasta : null,
  };
}
