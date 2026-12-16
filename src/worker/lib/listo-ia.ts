/**
 * Qué tan listo está un sitio para la IA (0 a 5), del revisor gratis de gabrielneuman.com. Lo usa Timón (paso «ia»).
 */
import type { ListoIa } from './siguiente';

/** El revisor gratis de gabrielneuman.com (artefacto «Lee tu sitio como la IA»): mismo nivel 0-5 que ve el dueño. */
export const REVISOR_IA = 'https://www.gabrielneuman.com/api/agentes/';

/** Nivel del sitio para la IA. Si el revisor falla, null: el paso se salta y nada se inventa. */
export async function listoParaIa(dominio: string, traer: typeof fetch = fetch): Promise<ListoIa | null> {
  try {
    const r = await traer(`${REVISOR_IA}?url=${encodeURIComponent(dominio)}`, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    const d = await r.json<{
      nivel?: number;
      niveles?: { n: number; nombre: string }[];
      revisiones?: { id: string; t: string; ok: boolean; no: string; fix: string; peldano: number | null; opcional: boolean }[];
    }>();
    if (typeof d.nivel !== 'number' || !Array.isArray(d.revisiones)) return null;
    const faltan = d.revisiones
      .filter((x) => !x.ok && !x.opcional && typeof x.peldano === 'number')
      .sort((a, b) => (a.peldano as number) - (b.peldano as number))
      .map((x) => ({ id: x.id, t: x.t, no: x.no, fix: x.fix, peldano: x.peldano as number }));
    return { nivel: d.nivel, nombre: d.niveles?.find((n) => n.n === d.nivel)?.nombre ?? '', faltan };
  } catch {
    return null;
  }
}
