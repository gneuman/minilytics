/**
 * Visibilidad en IA en el MCP (producto «AI visibility», GRO-1166): lo que el prompt timon_visibilidad necesita
 * para correr el método dentro de Minilytics. Cada herramienta llama por dentro a una ruta de /api/v1 que ya
 * existe, con la misma llave, como mcp-seo.ts.
 *
 * Reglas que viven aquí y no en el prompt:
 * - Nada gasta sin cotizar: ai_quote es gratis y ai_check se niega sin `confirm: true`.
 * - Las preguntas solo se agregan: ai_add_questions nunca borra una pregunta (borrar una pregunta borra su historial).
 */
import type { Api } from './mcp-seo';
import { ESTIMADO_POR_RESPUESTA, MAXIMO_POR_RESPUESTA, MAX_PREGUNTAS, MOTORES, esMotor, limpiarPreguntas } from './lib/visibilidad-ia';

export class AiToolError extends Error {}

const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const escribe = (title: string, openWorld = false) => ({ title, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: openWorld });
const motores = { type: 'array', items: { type: 'string', enum: MOTORES.map((m) => m.id) }, description: 'Assistants. Default: all four (chat_gpt, claude, gemini, perplexity).' };

export const AI_TOOLS = [
  {
    name: 'ai_visibility',
    title: 'AI visibility: questions and latest answers',
    description:
      'The buyer questions saved for this site and, for each one, the latest answer of ChatGPT, Claude, Gemini and Perplexity: whether the brand was named, whether the site was cited, and which domains were cited instead. Includes the summary (share of answers that name the brand, top cited competitors). Free. Read it before proposing anything.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly('AI visibility'),
  },
  {
    name: 'ai_answer',
    title: 'AI visibility: one full answer',
    description: 'The full text and sources of the latest answer of one assistant to one question (ids from ai_visibility). Free. Use it to quote what the assistant said, never to guess.',
    inputSchema: {
      type: 'object',
      properties: { question: { type: 'string', description: 'Question id.' }, engine: { type: 'string', enum: MOTORES.map((m) => m.id) } },
      required: ['question', 'engine'],
      additionalProperties: false,
    },
    annotations: readOnly('AI answer'),
  },
  {
    name: 'ai_cited_pages',
    title: 'Pages the assistants cite',
    description:
      'The external pages ChatGPT, Claude, Gemini and Perplexity cite for the buyer questions, the most to win first: kind of page, questions, how many answers cite it without naming the site (sinTi), whether the page names the site (menciona: si, no, no_se = could not be read, null = not checked) and the follow-up (contactada, ganada, descartada). Free. Getting named on these pages is how assistants start naming the site. Never contact anyone without the owner\'s yes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly('Pages the assistants cite'),
  },
  {
    name: 'ai_traffic',
    title: 'Visits sent by AI assistants',
    description: 'Visits that arrived from ChatGPT, Claude, Perplexity, Gemini, Copilot and others, against the previous period, with their entry pages. The "hidden traffic" of the monthly report. Free.',
    inputSchema: { type: 'object', properties: { range: { type: 'string', enum: ['30d', '90d'], default: '30d' } }, additionalProperties: false },
    annotations: readOnly('AI traffic'),
  },
  {
    name: 'ai_add_questions',
    title: 'Add buyer questions',
    description: `Add buyer questions (the way a customer types them into ChatGPT, in the customer's language). Only adds: existing questions and their history stay. Max ${MAX_PREGUNTAS} per site. Free, but show the list to the person before saving.`,
    inputSchema: {
      type: 'object',
      properties: { questions: { type: 'array', items: { type: 'string', minLength: 8, maxLength: 500 }, minItems: 1, maxItems: MAX_PREGUNTAS } },
      required: ['questions'],
      additionalProperties: false,
    },
    annotations: escribe('Add buyer questions'),
  },
  {
    name: 'ai_quote',
    title: 'Quote an AI visibility run',
    description:
      'What asking the saved questions would cost, before spending anything: answers × estimated and maximum price. Free. Show this to the person and wait for an explicit yes before calling ai_check.',
    inputSchema: {
      type: 'object',
      properties: { questions: { type: 'array', items: { type: 'string' }, description: 'Question ids. Default: all saved questions.' }, engines: motores },
      additionalProperties: false,
    },
    annotations: readOnly('Quote AI visibility run'),
  },
  {
    name: 'ai_check',
    title: 'Ask one assistant one question (spends credits)',
    description: `Asks one assistant one saved question through DataForSEO and stores the answer (named? cited? who instead?). SPENDS the site's prepaid credits: about $${ESTIMADO_POR_RESPUESTA} per answer, never more than $${MAXIMO_POR_RESPUESTA}. Refused unless confirm is true, and confirm only after the person approved the ai_quote total in this conversation.`,
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Question id.' },
        engine: { type: 'string', enum: MOTORES.map((m) => m.id) },
        confirm: { type: 'boolean', description: 'true only after the person said yes to the quote.' },
      },
      required: ['question', 'engine', 'confirm'],
      additionalProperties: false,
    },
    annotations: escribe('Ask an assistant', true),
  },
  {
    name: 'report_save',
    title: 'Save a report to the dashboard',
    description:
      'Saves a report the client sees in SEO → Reports (format in docs/API.md: tipo, titulo, fecha, resumen, bloques of texto, cifras, barras, tabla, pasos). Use tipo "medicion" for the monthly AI visibility report and "linea_base" for the first test. Write it in the client\'s language. Show the draft to the person before saving: the client can see it at once.',
    inputSchema: {
      type: 'object',
      properties: { report: { type: 'object', description: 'The report: {tipo, titulo, fecha?, resumen?, fuentes?, bloques: [...]}.' } },
      required: ['report'],
      additionalProperties: false,
    },
    annotations: escribe('Save report'),
  },
] as const;

export const AI_TOOL_NAMES = new Set<string>(AI_TOOLS.map((t) => t.name));

/** Preguntas guardadas + nuevas, sin repetir y sin borrar ninguna. Exportada para probarla sin red. */
export function sumarPreguntas(actuales: string[], nuevas: string[]): string[] {
  const todas = limpiarPreguntas([...actuales, ...nuevas].join('\n'));
  if (todas.length > MAX_PREGUNTAS) throw new AiToolError(`Max ${MAX_PREGUNTAS} questions per site: there are ${actuales.length} and you are adding ${todas.length - actuales.length}.`);
  return todas;
}

/** Cuánto costaría preguntar: respuestas × estimado y × máximo, en USD. Exportada para probarla. */
export function cotizar(preguntas: number, engines: string[]) {
  const usar = engines.length ? engines.filter(esMotor) : MOTORES.map((m) => m.id);
  const respuestas = preguntas * usar.length;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    preguntas,
    asistentes: usar,
    respuestas,
    estimadoUsd: r2(respuestas * ESTIMADO_POR_RESPUESTA),
    maximoUsd: r2(respuestas * MAXIMO_POR_RESPUESTA),
    nota: 'Prepaid from the site credits: the maximum is held before each answer and what is not used comes back.',
  };
}

const error = (r: { status: number; body: unknown }) =>
  new AiToolError(r.body && typeof r.body === 'object' && 'error' in r.body ? String((r.body as { error: unknown }).error) : `HTTP ${r.status}`);

async function ok(api: Api, path: string, init?: Parameters<Api>[1]) {
  const r = await api(path, init);
  if (r.status >= 200 && r.status < 300) return r.body;
  throw error(r);
}

export async function callAiTool(api: Api, name: string, a: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'ai_visibility':
      return ok(api, '/api/v1/ia');
    case 'ai_answer': {
      const q = new URLSearchParams({ pregunta: String(a.question ?? ''), motor: String(a.engine ?? '') });
      return ok(api, `/api/v1/ia/respuesta?${q}`);
    }
    case 'ai_cited_pages':
      return ok(api, '/api/v1/ia/citadas');
    case 'ai_traffic':
      return ok(api, `/api/v1/read/ai?range=${a.range === '90d' ? '90d' : '30d'}`);
    case 'ai_add_questions': {
      const nuevas = Array.isArray(a.questions) ? a.questions.filter((q): q is string => typeof q === 'string') : [];
      if (!nuevas.length) throw new AiToolError('"questions" is required: at least one buyer question.');
      const estado = (await ok(api, '/api/v1/ia')) as { preguntas?: { pregunta: string }[] };
      const actuales = (estado.preguntas ?? []).map((p) => p.pregunta);
      const todas = sumarPreguntas(actuales, nuevas);
      await ok(api, '/api/v1/ia/preguntas', { method: 'PUT', body: { texto: todas.join('\n') } });
      return { ok: true, total: todas.length, agregadas: todas.length - actuales.length };
    }
    case 'ai_quote': {
      const estado = (await ok(api, '/api/v1/ia')) as { preguntas?: { id: string }[] };
      const ids = new Set((estado.preguntas ?? []).map((p) => p.id));
      const pedidas = Array.isArray(a.questions) ? a.questions.filter((q): q is string => typeof q === 'string' && ids.has(q)) : [];
      const engines = Array.isArray(a.engines) ? a.engines.filter((e): e is string => typeof e === 'string') : [];
      return cotizar(pedidas.length || ids.size, engines);
    }
    case 'ai_check': {
      if (a.confirm !== true) throw new AiToolError('Refused: this spends credits. Call ai_quote, show the total to the person, and only call again with confirm: true after they say yes.');
      return ok(api, '/api/v1/ia/revisar', { method: 'POST', body: { pregunta: String(a.question ?? ''), motor: String(a.engine ?? '') } });
    }
    case 'report_save': {
      if (!a.report || typeof a.report !== 'object') throw new AiToolError('"report" is required.');
      return ok(api, '/api/v1/seo/reportes', { method: 'POST', body: a.report });
    }
  }
  throw new AiToolError(`Unknown tool "${name}".`);
}
