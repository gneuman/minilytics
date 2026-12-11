import { describe, expect, it } from 'vitest';
import { elegirModelo, evaluar, leerRespuesta, limpiarPreguntas, marcasDe, nombra, resumir, tarea, type FilaRespuesta } from '../src/worker/lib/visibilidad-ia';

describe('visibilidad en IA', () => {
  it('reads text and cited sources from a DataForSEO LLM response', () => {
    const r = leerRespuesta({
      model_name: 'gpt-5-mini',
      money_spent: 0.004,
      items: [
        { type: 'reasoning', sections: [{ type: 'summary_text', text: 'pienso' }] },
        {
          type: 'message',
          sections: [
            {
              type: 'text',
              text: 'Te recomiendo Gabriel Neuman y también https://otra.mx/precios.',
              annotations: [
                { title: 'GNB', url: 'https://www.gabrielneuman.com/consultor/?utm_source=chatgpt.com' },
                { title: 'Rival', url: 'https://vertexaisearch.cloud.google.com/redirect/x', direct_url: 'https://rival.com/ia' },
              ],
            },
          ],
        },
      ],
      search_results: [{ url: 'https://no-citado.com' }],
    });
    expect(r.modelo).toBe('gpt-5-mini');
    expect(r.texto).toContain('Gabriel Neuman');
    expect(r.fuentes.map((f) => f.dominio)).toEqual(['gabrielneuman.com', 'rival.com', 'otra.mx']);
  });

  it('falls back to search results only when nothing is cited', () => {
    const r = leerRespuesta({ items: [{ type: 'message', sections: [{ text: 'Sin ligas' }] }], search_results: [{ url: 'https://leido.com/a' }] });
    expect(r.fuentes.map((f) => f.dominio)).toEqual(['leido.com']);
  });

  it('names the brand as a whole word, without accents or case', () => {
    const m = marcasDe('www.gabrielneuman.com', 'Gabriel Neuman');
    expect(m).toEqual(['gabrielneuman.com', 'gabrielneuman', 'gabriel neuman']);
    expect(nombra('Una buena opción es GABRIEL NEUMÁN, en CDMX.', m)).toBe(true);
    expect(nombra('Visita gabrielneuman.com', m)).toBe(true);
    expect(nombra('acmetools es otra', marcasDe('acme.mx', null))).toBe(false);
  });

  it('a citation of the site counts as named', () => {
    const fuentes = [{ url: 'https://blog.acme.mx/x', dominio: 'blog.acme.mx', titulo: null }];
    expect(evaluar('nada', fuentes, 'acme.mx', ['acme.mx'])).toEqual({ nombrado: true, citado: true });
    expect(evaluar('nada', [], 'acme.mx', ['acme.mx'])).toEqual({ nombrado: false, citado: false });
  });

  it('summarizes: latest answer per pair, competitors, monthly trend, removed questions ignored', () => {
    const f = (pregunta_id: string, motor: string, fecha: string, nombrado: number, fuentes: string[], creada: number): FilaRespuesta => ({
      pregunta_id,
      motor,
      fecha,
      nombrado,
      citado: fuentes.includes('acme.mx') ? 1 : 0,
      fuentes: JSON.stringify(fuentes.map((d) => ({ url: `https://${d}`, dominio: d, titulo: null }))),
      creada,
    });
    const filas = [
      f('p1', 'chat_gpt', '2026-11-03', 0, ['rival.com'], 1),
      f('p1', 'chat_gpt', '2026-12-01', 1, ['acme.mx', 'rival.com'], 5),
      f('p1', 'claude', '2026-12-01', 0, ['rival.com', 'otro.com'], 6),
      f('p2', 'gemini', '2026-12-01', 0, ['rival.com'], 7),
      f('borrada', 'gemini', '2026-12-01', 1, ['x.com'], 8),
    ];
    const r = resumir(['p1', 'p2', 'p3'], filas, 'acme.mx');
    expect(r).toMatchObject({ preguntas: 3, revisadas: 2, nombrado: 1, citado: 1, ultima: '2026-12-01' });
    expect(r.porMotor.find((m) => m.motor === 'chat_gpt')).toMatchObject({ revisadas: 1, nombrado: 1, citado: 1 });
    expect(r.competidores[0]).toEqual({ dominio: 'rival.com', veces: 3, preguntas: 2 });
    expect(r.competidores.map((c) => c.dominio)).not.toContain('x.com');
    expect(r.tendencia).toEqual([
      { mes: '2026-11', revisadas: 1, nombrado: 0 },
      { mes: '2026-12', revisadas: 2, nombrado: 1 },
    ]);
  });

  it('cleans the typed questions', () => {
    expect(limpiarPreguntas('1. ¿Qué consultor de IA me recomiendas?\n- ¿que consultor de ia me recomiendas?\ncorta\n\n• ¿Quién automatiza procesos en México?')).toEqual([
      '¿Qué consultor de IA me recomiendas?',
      '¿Quién automatiza procesos en México?',
    ]);
  });

  it('builds each engine task with web search', () => {
    expect(tarea('chat_gpt', 'x')).toMatchObject({ model_name: 'gpt-5-mini', web_search: true, force_web_search: true, web_search_country_iso_code: 'MX' });
    expect(tarea('gemini', 'x')).toMatchObject({ web_search: true });
    expect(tarea('perplexity', 'x')).not.toHaveProperty('web_search');
  });

  // 2026-12-11: gpt-5-mini reasons, and DataForSEO answered "Invalid Field: 'model_name'" to force_web_search.
  it('never sends force_web_search to a reasoning model', () => {
    const t = tarea('chat_gpt', 'x', 'MX', { model_name: 'gpt-5-mini', reasoning: true });
    expect(t).toMatchObject({ model_name: 'gpt-5-mini', web_search: true });
    expect(t).not.toHaveProperty('force_web_search');
  });

  it('picks a web-search model from the live list', () => {
    const m = (model_name: string, reasoning: boolean, web_search_supported = true) => ({ model_name, reasoning, web_search_supported });
    expect(elegirModelo('chat_gpt', [m('gpt-4o', false), m('gpt-5-mini', true)])?.model_name).toBe('gpt-5-mini');
    expect(elegirModelo('chat_gpt', [m('gpt-5-mini', true, false), m('gpt-5-nano', true), m('gpt-5', false)])?.model_name).toBe('gpt-5');
    expect(elegirModelo('gemini', [m('gemini-2.5-flash', true, false), m('gemini-2.0-flash', false)])?.model_name).toBe('gemini-2.0-flash');
    expect(elegirModelo('gemini', [m('gemini-2.5-flash', false, false)])).toBeNull();
  });
});
