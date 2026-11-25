/**
 * Change markers ("cambios"): things the team changed (a new posting rule, a merged
 * PR on the site), sent as `POST /api/v1/events` with `name: "cambio"` and
 * `props: { platform: "cambios", titulo, area?, link? }`. Any event named `cambio`
 * counts, whatever visitor it was filed under. The overview chart draws one line
 * per bucket that has changes, so traffic can be read against them.
 */

export interface CambioRow {
  b: string;
  ts: number;
  props: string | null;
}

export interface Cambio {
  ts: number;
  titulo: string;
  area: string | null;
  link: string | null;
}

/** Parses the stored rows and groups them by chart bucket, newest first inside each bucket. */
export function cambiosPorBucket(rows: CambioRow[]): Map<string, Cambio[]> {
  const out = new Map<string, Cambio[]>();
  for (const r of rows) {
    let p: Record<string, unknown> = {};
    try {
      p = r.props ? (JSON.parse(r.props) as Record<string, unknown>) : {};
    } catch {
      p = {};
    }
    const c: Cambio = {
      ts: Number(r.ts),
      titulo: typeof p.titulo === 'string' && p.titulo.trim() ? p.titulo : '(sin título)',
      area: typeof p.area === 'string' ? p.area : null,
      link: typeof p.link === 'string' && /^https?:\/\//.test(p.link) ? p.link : null,
    };
    const list = out.get(r.b) ?? [];
    list.push(c);
    out.set(r.b, list);
  }
  for (const list of out.values()) list.sort((a, b) => b.ts - a.ts);
  return out;
}

/** One change as the changelog shows it: every field it was filed with. */
export interface CambioCompleto extends Cambio {
  id: number;
  /** Day of the change in the site's timezone (YYYY-MM-DD). */
  dia: string;
  /** Where it came from: props.origen, else props.repo, else props.platform. */
  origen: string | null;
  detalle: string | null;
}

export interface CambioDbRow {
  id: number;
  dia: string;
  ts: number;
  props: string | null;
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Parses stored `cambio` events into changelog rows, newest first. */
export function listaCambios(rows: CambioDbRow[]): CambioCompleto[] {
  const out = rows.map((r) => {
    let p: Record<string, unknown> = {};
    try {
      p = r.props ? (JSON.parse(r.props) as Record<string, unknown>) : {};
    } catch {
      p = {};
    }
    const link = texto(p.link);
    return {
      id: Number(r.id),
      ts: Number(r.ts),
      dia: r.dia,
      titulo: texto(p.titulo) ?? '(sin título)',
      area: texto(p.area),
      link: link && /^https?:\/\//.test(link) ? link : null,
      origen: texto(p.origen) ?? texto(p.repo) ?? (texto(p.platform) === 'cambios' ? null : texto(p.platform)),
      detalle: texto(p.detalle),
    };
  });
  return out.sort((a, b) => b.ts - a.ts || b.id - a.id);
}

/** Adds `n` days to a YYYY-MM-DD label. */
export function sumarDias(dia: string, n: number): string {
  const d = new Date(dia + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface Impacto {
  /** Average visitors per day in the 7 days before the change day. */
  antes: number;
  /** Average visitors per day from the day after the change, over the days that already happened (up to 7). */
  despues: number | null;
  /** How many days "después" covers (0-7). Less than 7 means it is still early to read it. */
  diasDespues: number;
}

/**
 * Traffic before vs after a change, from visitors per day. The change day itself is
 * left out (a change at noon would split it). Days with no row count as 0 visitors;
 * days after `hoy` (today, site timezone) do not count at all.
 */
export function impacto(dia: string, porDia: Map<string, number>, hoy: string): Impacto {
  let antes = 0;
  for (let i = 1; i <= 7; i++) antes += porDia.get(sumarDias(dia, -i)) ?? 0;
  let despues = 0;
  let dias = 0;
  for (let i = 1; i <= 7; i++) {
    const d = sumarDias(dia, i);
    if (d >= hoy) break;
    despues += porDia.get(d) ?? 0;
    dias++;
  }
  return { antes: Math.round((antes / 7) * 10) / 10, despues: dias ? Math.round((despues / dias) * 10) / 10 : null, diasDespues: dias };
}
