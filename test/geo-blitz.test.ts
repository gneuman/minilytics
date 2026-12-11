import { describe, expect, it } from 'vitest';
import { analizarMencion, etiquetar, leerRespuesta, limpiarFuentes, resumir, type FilaRespuesta } from '../src/worker/lib/visibilidad-ia';
import { candidatosBlitz } from '../src/worker/lib/blitz';
import { marcarDudosas } from '../src/worker/rankings';
import { pendientesSemana } from '../src/worker/visibilidad';

const marcas = ['gabrielneuman.com', 'gabrielneuman', 'gabriel neuman'];

describe('GEO: fuentes', () => {
  it('turns a Gemini redirect into the domain in its title, or drops it', () => {
    const f = limpiarFuentes([
      { url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', dominio: 'vertexaisearch.cloud.google.com', titulo: 'cegid.com' },
      { url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/def', dominio: 'vertexaisearch.cloud.google.com', titulo: 'Un artículo' },
      { url: 'https://rival.mx/x', dominio: 'rival.mx', titulo: null },
    ]);
    expect(f.map((x) => x.dominio)).toEqual(['cegid.com', 'rival.mx']);
  });

  it('cleans the sources of a fresh answer too', () => {
    const r = leerRespuesta({ items: [{ type: 'message', sections: [{ text: 'x', annotations: [{ url: 'https://vertexaisearch.cloud.google.com/r/1', title: 'gabrielneuman.com' }] }] }] });
    expect(r.fuentes.map((f) => f.dominio)).toEqual(['gabrielneuman.com']);
  });
});

describe('GEO: mención', () => {
  it('finds the place in a numbered list and the sentence that describes the brand', () => {
    const t = 'Opciones en México:\n\n1. **Rival Uno**: agencia grande.\n2. **Otra Más**: barata.\n3. **Gabriel Neuman**: director de IA fraccional para pymes. Cobra por mes.\n\nConclusión.';
    const m = analizarMencion(t, marcas);
    expect(m.menciona).toBe(true);
    expect(m.lugar).toBe(3);
    expect(m.frase).toBe('Gabriel Neuman: director de IA fraccional para pymes.');
  });

  it('uses headings when there is no numbered list, and ignores accents and case', () => {
    const t = 'Intro.\n\n### Consultora A\nTexto.\n\n### GABRIEL NEUMÁN\nExperto en automatización.';
    expect(analizarMencion(t, marcas).lugar).toBe(2);
  });

  it('a mention in prose has no place', () => {
    const m = analizarMencion('Te recomiendo a Gabriel Neuman, que trabaja con pymes.', marcas);
    expect(m).toMatchObject({ menciona: true, lugar: null });
  });

  it('a citation alone is not a mention', () => {
    expect(analizarMencion('Conviene un consultor independiente.', marcas).menciona).toBe(false);
  });
});

describe('GEO: etiquetas y resumen', () => {
  it('labels each question like the trackers do', () => {
    expect(etiquetar([])).toBe('sin_revisar');
    expect(etiquetar([{ menciona: true, citado: true }, { menciona: true, citado: false }, { menciona: false, citado: false }, { menciona: false, citado: false }])).toBe('ganando');
    expect(etiquetar([{ menciona: true, citado: false }, { menciona: false, citado: false }, { menciona: false, citado: false }])).toBe('oportunidad');
    expect(etiquetar([{ menciona: false, citado: true }])).toBe('oportunidad');
    expect(etiquetar([{ menciona: false, citado: false }])).toBe('falta');
  });

  it('separates mentions from bare citations, lists own cited pages and the ones lost', () => {
    const fuentes = (...u: string[]) => JSON.stringify(u.map((url) => ({ url, dominio: new URL(url).hostname.replace(/^www\./, ''), titulo: null })));
    const filas: FilaRespuesta[] = [
      { pregunta_id: 'a', motor: 'perplexity', fecha: '2026-12-04', nombrado: 1, citado: 1, fuentes: fuentes('https://gabrielneuman.com/vieja', 'https://gabrielneuman.com/director'), creada: 1, texto: 'Gabriel Neuman' },
      { pregunta_id: 'a', motor: 'perplexity', fecha: '2026-12-11', nombrado: 1, citado: 1, fuentes: fuentes('https://gabrielneuman.com/director'), creada: 2, texto: 'Un consultor independiente.' },
      { pregunta_id: 'a', motor: 'chat_gpt', fecha: '2026-12-11', nombrado: 1, citado: 0, fuentes: fuentes('https://rival.mx/x'), creada: 3, texto: '1. Rival\n2. Gabriel Neuman' },
      { pregunta_id: 'b', motor: 'chat_gpt', fecha: '2026-12-11', nombrado: 0, citado: 0, fuentes: fuentes('https://rival.mx/x'), creada: 4, texto: 'Rival.' },
    ];
    const r = resumir(['a', 'b', 'c'], filas, 'gabrielneuman.com', marcas);
    expect(r.mencionado).toBe(1);
    expect(r.etiquetas).toEqual({ ganando: 1, oportunidad: 0, falta: 1, sin_revisar: 1 });
    expect(r.porMotor.find((m) => m.motor === 'perplexity')).toMatchObject({ nombrado: 1, citado: 1, mencionado: 0 });
    expect(r.paginasCitadas).toEqual([{ url: 'https://gabrielneuman.com/director', veces: 1 }]);
    expect(r.perdidas).toEqual([{ url: 'https://gabrielneuman.com/vieja', motor: 'perplexity', pregunta_id: 'a', ultimaVez: '2026-12-04' }]);
  });
});

describe('GEO: corrida semanal', () => {
  const dia = 864e5;
  it('re-asks only answers 6+ days old, oldest first, within the cap', () => {
    const ahora = 100 * dia;
    const ult = [
      { pregunta_id: 'a', motor: 'chat_gpt', creada: ahora - 1 * dia },
      { pregunta_id: 'a', motor: 'claude', creada: ahora - 7 * dia },
      { pregunta_id: 'a', motor: 'gemini', creada: ahora - 9 * dia },
    ];
    const todo = pendientesSemana([{ id: 'a' }], ult, ahora, 10);
    expect(todo.map((x) => x.motor)).toEqual(['perplexity', 'gemini', 'claude']);
    expect(pendientesSemana([{ id: 'a' }], ult, ahora, 0.04)).toHaveLength(2);
    expect(pendientesSemana([{ id: 'a' }], ult, ahora, 0)).toHaveLength(0);
  });
});

describe('Posiciones: SERP contaminado', () => {
  it('flags searches DataForSEO misses while Search Console has them in the top 20', () => {
    const gsc = new Map([
      ['gabriel neuman', 3.6],
      ['backblaze', 9.55],
      ['que es exa', 6.7],
      ['automatizacion', 45],
    ]);
    const r = marcarDudosas(
      [
        { keyword: 'gabriel neuman', posicion: null },
        { keyword: 'Backblaze', posicion: null },
        { keyword: 'que es exa', posicion: 4 },
        { keyword: 'automatizacion', posicion: null },
        { keyword: 'sin datos', posicion: 12 },
      ],
      gsc,
    );
    expect(r.busquedas.map((b) => b.dudosa)).toEqual([true, true, false, false, false]);
    expect(r.busquedas[1].enGsc).toBe(9.6);
    expect(r.dudosas).toBe(2);
    expect(r.confiable).toBe(false);
  });
});

describe('Blitz', () => {
  it('shortlists pages at 5-20 with real impressions, biggest prize first', () => {
    const c = candidatosBlitz([
      { key: '/a/', clicks: 2, impressions: 400, position: 8 },
      { key: '/b/', clicks: 1, impressions: 900, position: 14 },
      { key: '/c/', clicks: 9, impressions: 100, position: 3 },
      { key: '/d/', clicks: 0, impressions: 10, position: 9 },
      { key: '/e/', clicks: 0, impressions: 200, position: 25 },
    ]);
    expect(c.map((x) => x.pagina)).toEqual(['/b/', '/a/']);
    expect(c[0].clicsPorGanar).toBe(89);
  });
});
