import { describe, expect, it } from 'vitest';
import { siguiente, recientes, type Entrada } from '../src/worker/lib/siguiente';
import { listoParaIa, REVISOR_IA } from '../src/worker/lib/listo-ia';

const DIA = 86_400_000;
const hoy = Date.parse('2026-12-06T12:00:00Z');
const base = (o: Partial<Entrada> = {}): Entrada => ({
  hoy,
  contexto: { texto: 'Vendemos CRM a PyMEs de logística en México.', actualizado: hoy - 10 * DIA },
  indexacion: [],
  oportunidades: [],
  cambios: [],
  articulos: [],
  hayPlan: true,
  ...o,
});
const op = (clave: string, pagina: string, clicsExtra: number) => ({ tipo: 'casi_primera', clave, pagina, busqueda: clave, que: `Subir ${pagina}`, clicsExtra });

describe('siguiente paso (Timón)', () => {
  it('asks for the business context first, and again after 90 days', () => {
    expect(siguiente(base({ contexto: null })).paso).toBe('contexto');
    const viejo = siguiente(base({ contexto: { texto: 'x'.repeat(50), actualizado: hoy - 91 * DIA } }));
    expect(viejo.paso).toBe('contexto');
    expect(viejo.titulo).toMatch(/Actualizar/);
    expect(viejo.trabajos.map((t) => t.quien)).toEqual(['timon', 'persona']);
  });

  it('unblocks pages before improving them; a 404 goes to a person', () => {
    const r = siguiente(base({
      indexacion: [
        { url: 'https://x.mx/viejo', etiqueta: 'arreglar', razon: 'Da 404' },
        { url: 'https://x.mx/precios', etiqueta: 'arreglar', razon: 'robots.txt la bloquea' },
        { url: 'https://x.mx/ok', etiqueta: 'indexada', razon: 'Indexada' },
      ],
      oportunidades: [op('crm', '/crm', 30)],
    }));
    expect(r.paso).toBe('desbloquear');
    expect(r.trabajos).toHaveLength(2);
    expect(r.trabajos[0]).toMatchObject({ quien: 'persona', url: 'https://x.mx/viejo' });
    expect(r.trabajos[1].quien).toBe('timon');
  });

  it('improves the best opportunities first, at most 5, and leaves pages changed in 28 days last', () => {
    const r = siguiente(base({
      oportunidades: [op('a', '/a', 5), op('b', '/b', 50), op('c', '/c', 40), op('d', '/d', 30), op('e', '/e', 20), op('f', '/f', 10)],
      cambios: [{ url: 'https://x.mx/b', dia: '2026-11-30' }, { url: '/c', dia: '2026-10-01' }],
    }));
    expect(r.paso).toBe('mejorar');
    expect(r.trabajos.map((t) => t.url)).toEqual(['/c', '/d', '/e', '/f', '/a']);
    const r2 = siguiente(base({ oportunidades: [op('b', '/b', 50), op('a', '/a', 5)], cambios: [{ url: '/b', dia: '2026-11-30' }] }));
    expect(r2.trabajos.map((t) => t.url)).toEqual(['/a', '/b']);
    expect(r2.trabajos[1].nota).toMatch('2026-11-30');
  });

  it('creates when there is nothing to fix: approve drafts, publish approved, or make the plan', () => {
    const r = siguiente(base({ articulos: [{ n: 3, titulo: 'Cómo elegir un CRM', estado: 'borrador' }, { n: 2, titulo: 'CRM gratis', estado: 'aprobado' }] }));
    expect(r.paso).toBe('crear');
    expect(r.trabajos.map((t) => [t.quien, t.id])).toEqual([['persona', 'articulo:3'], ['timon', 'articulo:2']]);
    expect(siguiente(base({ hayPlan: false })).trabajos[0].id).toBe('plan:nuevo');
    expect(siguiente(base()).trabajos[0].id).toBe('plan:siguiente');
  });

  it('only counts changes inside the 28-day window, by path', () => {
    const m = recientes([{ url: 'https://x.mx/a?x=1', dia: '2026-11-20' }, { url: '/a', dia: '2026-11-25' }, { url: '/z', dia: '2026-10-01' }], hoy);
    expect([...m]).toEqual([['/a', '2026-11-25']]);
  });

  it('asks for the AI fixes after unblocking and before improving, below level 4; owner decisions go to a person', () => {
    const falta = (id: string, peldano: number) => ({ id, t: id, no: `Falta ${id}.`, fix: `Arregla ${id}.`, peldano });
    const ia = { nivel: 2, nombre: 'La IA te ve', faltan: [falta('llms', 3), falta('content-signal', 4), falta('accion', 5)] };
    const r = siguiente(base({ ia, oportunidades: [op('crm', 'https://x.mx/crm/', 5)] }));
    expect(r.paso).toBe('ia');
    expect(r.porque).toMatch(/nivel 2 de 5/);
    expect(r.trabajos.map((t) => [t.id, t.quien])).toEqual([['ia:llms', 'timon']]);
    expect(r.trabajos[0].porque).toMatch(/Arregla llms/);
    expect(siguiente(base({ ia: { ...ia, nivel: 1, faltan: [falta('bots-ia', 0)] } })).trabajos[0].quien).toBe('persona');
    // Unblocking still goes first; level 4 or no check at all skips the step
    expect(siguiente(base({ ia, indexacion: [{ url: 'https://x.mx/a', etiqueta: 'arreglar', razon: 'Error 5xx' }] })).paso).toBe('desbloquear');
    expect(siguiente(base({ ia: { ...ia, nivel: 4, faltan: [] } })).paso).toBe('crear');
    expect(siguiente(base({ ia: null })).paso).toBe('crear');
  });

  it('reads the AI level from the free checker and gives null when it fails', async () => {
    const resp = {
      nivel: 3,
      niveles: [{ n: 3, nombre: 'La IA te entiende' }],
      revisiones: [
        { id: 'busqueda', t: 'Búsqueda', ok: false, no: 'No hay.', fix: 'Hazla.', peldano: 4, opcional: false },
        { id: 'robots', t: 'robots.txt', ok: true, no: '', fix: '', peldano: 1, opcional: false },
        { id: 'mcp', t: 'MCP', ok: false, no: 'No hay.', fix: 'x', peldano: null, opcional: true },
        { id: 'llms', t: 'llms.txt', ok: false, no: 'No hay.', fix: 'Créalo.', peldano: 3, opcional: false },
      ],
    };
    let pedida = '';
    const ok = (async (u: string) => {
      pedida = u;
      return new Response(JSON.stringify(resp));
    }) as unknown as typeof fetch;
    const r = await listoParaIa('x.mx', ok);
    expect(pedida).toBe(`${REVISOR_IA}?url=x.mx`);
    expect(r).toEqual({ nivel: 3, nombre: 'La IA te entiende', faltan: [resp.revisiones[3], resp.revisiones[0]].map(({ id, t, no, fix, peldano }) => ({ id, t, no, fix, peldano })) });
    expect(await listoParaIa('x.mx', (async () => new Response('no', { status: 502 })) as unknown as typeof fetch)).toBeNull();
    expect(await listoParaIa('x.mx', (async () => { throw new Error('red'); }) as unknown as typeof fetch)).toBeNull();
    expect(await listoParaIa('x.mx', (async () => new Response('{"error":"x"}')) as unknown as typeof fetch)).toBeNull();
  });
});
