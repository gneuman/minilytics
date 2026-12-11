import { describe, expect, it } from 'vitest';
import { AI_TOOLS, callAiTool, cotizar, sumarPreguntas } from '../src/worker/mcp-ia';
import { paisDe } from '../src/worker/lib/visibilidad-ia';

/** Visibilidad en IA en el MCP (GRO-1166): nada gasta sin confirmar y ninguna pregunta se borra. */

describe('herramientas de visibilidad en IA', () => {
  it('solo ai_check sale a la red (gasta) y nada borra', () => {
    for (const t of AI_TOOLS) expect(t.annotations.destructiveHint).toBe(false);
    expect(AI_TOOLS.filter((t) => t.annotations.openWorldHint).map((t) => t.name)).toEqual(['ai_check']);
  });

  it('ai_check se niega sin confirm y no llama a la API', async () => {
    let llamadas = 0;
    const api = async () => {
      llamadas++;
      return { status: 200, body: {} };
    };
    await expect(callAiTool(api, 'ai_check', { question: 'q1', engine: 'claude' })).rejects.toThrow(/ai_quote/);
    await expect(callAiTool(api, 'ai_check', { question: 'q1', engine: 'claude', confirm: 'yes' })).rejects.toThrow(/confirm/);
    expect(llamadas).toBe(0);
    await callAiTool(api, 'ai_check', { question: 'q1', engine: 'claude', confirm: true });
    expect(llamadas).toBe(1);
  });

  it('ai_add_questions conserva las que había y no repite', async () => {
    const vistas: any[] = [];
    const api = async (path: string, init?: any) => {
      vistas.push({ path, init });
      return path === '/api/v1/ia' && !init ? { status: 200, body: { preguntas: [{ id: 'a', pregunta: 'Who receives furniture for designers in Bozeman?' }] } } : { status: 200, body: { ok: true } };
    };
    const r: any = await callAiTool(api, 'ai_add_questions', { questions: ['Who receives furniture for designers in Bozeman?', 'Receiving warehouse in Whitefish MT'] });
    expect(r).toEqual({ ok: true, total: 2, agregadas: 1 });
    expect(vistas[1].init.body.texto.split('\n')).toEqual(['Who receives furniture for designers in Bozeman?', 'Receiving warehouse in Whitefish MT']);
  });

  it('topa en 50 preguntas', () => {
    const muchas = Array.from({ length: 50 }, (_, i) => `Pregunta de comprador número ${i}`);
    expect(() => sumarPreguntas(muchas, ['Una más de las que caben'])).toThrow(/Max 50/);
  });

  it('cotiza respuestas × precio antes de gastar', () => {
    expect(cotizar(34, [])).toMatchObject({ respuestas: 136, estimadoUsd: 2.72, maximoUsd: 13.6 });
    expect(cotizar(34, ['chat_gpt', 'claude', 'perplexity', 'nada'])).toMatchObject({ asistentes: ['chat_gpt', 'claude', 'perplexity'], respuestas: 102 });
  });

  it('pregunta desde EE. UU. para sitios que no son de México', () => {
    expect(paisDe({ currency: 'USD', timezone: 'America/Denver' })).toBe('US');
    expect(paisDe({ currency: 'MXN', timezone: 'UTC' })).toBe('MX');
    expect(paisDe({ currency: 'USD', timezone: 'America/Mexico_City' })).toBe('MX');
  });
});
