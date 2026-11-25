/**
 * Change markers ("cambios"): things the team changed (a new posting rule, a merged
 * PR on the site) stored as external events `name = 'cambio'` on the synthetic
 * visitor `ext:cambios` (see POST /api/v1/events). The overview chart draws one
 * line per bucket that has changes, so traffic can be read against them.
 */
export const CAMBIOS_VISITOR = 'ext:cambios';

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
