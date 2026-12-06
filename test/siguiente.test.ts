import { describe, expect, it } from 'vitest';
import { siguiente, recientes, type Entrada } from '../src/worker/lib/siguiente';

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
});
