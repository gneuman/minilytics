/**
 * El cerebro de marketing en el MCP (GRO-1447). Igual que Timón, cada herramienta llama por dentro a una ruta de
 * /api/v1/cerebro con la misma llave: contesta exactamente lo que contesta la API y solo ve el sitio de la llave.
 * Nada aquí gasta, publica ni envía. Lo que escribe: metas (con quién las aprobó), pruebas, ideas, lo aprendido,
 * la página de la semana y números de fuera.
 */
import type { Api } from './mcp-seo';
import { AUTOMATICOS } from './cerebro';

export class CerebroToolError extends Error {}

const lee = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const escribe = (title: string, idempotent = false) => ({ title, readOnlyHint: false, destructiveHint: false, idempotentHint: idempotent, openWorldHint: false });
const dia = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const numero = { type: 'string', pattern: '^[a-z0-9_:.-]{1,60}$', description: `Name of the number, lowercase, no spaces (e.g. reuniones_diagnostico, contactos_nuevos). Counted by Minilytics itself: ${AUTOMATICOS}.` };

const CLIENTES =
  'Reports for a client go in the client\'s language, without technical words, and never name the tool used to measure. Any change on a recurring client\'s site is approved by them before it is made.';

export const CEREBRO_TOOLS = [
  {
    name: 'cerebro_next',
    title: 'Marketing brain: what to work on',
    description:
      'START HERE for any marketing work on this site (content, offers, campaigns, growth ideas). The marketing brain: the step to do now (verdad → meta → numeros → prueba → semana → trabajar, each with who does it: agente = you, persona = the owner decides), the goals with how far along they are, the test running now, open ideas, what was learned, the last weekly page, which numbers exist and the judge\'s verdicts. Read it before proposing anything: one test at a time, and new ideas go to cerebro_add_idea, never to a second test. ' +
      CLIENTES,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: lee('Marketing brain: what to work on'),
  },
  {
    name: 'cerebro_set_goal',
    title: 'Set the goal',
    description:
      'Replace the site\'s goals (1 to 5; one is best): a number and a date. ONLY the owner sets a goal: ask them, never invent one, and send their name in approved_by. Example: {meta: "Sales meetings", numero: "reuniones_diagnostico", cuenta: 28, inicio: 3, objetivo: 12, fecha: "2027-01-26"} = 12 meetings in the last 28 days by that date, starting from 3.',
    inputSchema: {
      type: 'object',
      properties: {
        goals: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          items: {
            type: 'object',
            properties: {
              meta: { type: 'string', description: 'The goal in the owner\'s words.' },
              numero: numero,
              cuenta: { type: 'integer', minimum: 1, maximum: 365, description: 'Days to add up (e.g. 28). Leave out to use the latest daily value.' },
              inicio: { type: 'number', description: 'Where it starts from.' },
              objetivo: { type: 'number' },
              fecha: dia,
            },
            required: ['meta', 'numero', 'objetivo', 'fecha'],
            additionalProperties: false,
          },
        },
        approved_by: { type: 'string', minLength: 2, description: 'Name of the owner who said yes to this goal.' },
      },
      required: ['goals', 'approved_by'],
      additionalProperties: false,
    },
    annotations: escribe('Set the goal', true),
  },
  {
    name: 'cerebro_log_test',
    title: 'Log a test (before it goes out)',
    description:
      'Write a test in the notebook BEFORE it goes out: what, why, which number should move, up or down (sube/baja), how many days to watch and the day it starts. The notebook is never rewritten. Without a number there is no test. Something that spends, publishes or touches a client\'s site needs the owner\'s (or the client\'s) yes first.',
    inputSchema: {
      type: 'object',
      properties: {
        que: { type: 'string', description: 'What is being tried, one sentence.' },
        por_que: { type: 'string', description: 'Why it should work (what it is based on).' },
        numero: numero,
        espera: { type: 'string', enum: ['sube', 'baja'] },
        dias: { type: 'integer', minimum: 1, maximum: 365, description: 'Days to watch (7, 14 or 28 usually).' },
        fecha: { ...dia, description: 'Day it goes out (YYYY-MM-DD).' },
        meta: { type: 'string', description: 'The goal number it serves.' },
        quien: { type: 'string', description: 'Who runs it.' },
      },
      required: ['que', 'numero', 'espera', 'dias', 'fecha'],
      additionalProperties: false,
    },
    annotations: escribe('Log a test'),
  },
  {
    name: 'cerebro_add_idea',
    title: 'Add an idea',
    description: 'Save an idea for later (or change an existing idea\'s state by sending its id and estado). Ideas wait here; the weekly review picks at most one as the next test.',
    inputSchema: {
      type: 'object',
      properties: {
        idea: { type: 'string' },
        trabajo: { type: 'string', enum: ['poco', 'medio', 'mucho'], description: 'Effort.' },
        por_que: { type: 'string' },
        meta: { type: 'string', description: 'The goal number it serves.' },
        quien: { type: 'string' },
        id: { type: 'string', description: 'Only to change the state of an existing idea.' },
        estado: { type: 'string', enum: ['nueva', 'aprobada', 'probada', 'descartada'] },
      },
      required: ['idea'],
      additionalProperties: false,
    },
    annotations: escribe('Add an idea'),
  },
  {
    name: 'cerebro_verdict',
    title: 'Run the judge',
    description:
      'The judge (code, not AI; nobody argues with it): for each goal, how far along it is; for each test, one of TODAVÍA NO, FALTAN DÍAS, SIN HISTORIA, MUY POCOS, TODAVÍA NO SE SABE, DIO MÁS DE LO NORMAL, DIO MENOS DE LO NORMAL, SIN DATOS, with its reason. Also warns when a source stopped sending numbers. Quote it as it is. spikes: true adds the days that jumped out, to ask the owner what happened. Free.',
    inputSchema: {
      type: 'object',
      properties: { hoy: { ...dia, description: 'Judge as if today were this day.' }, spikes: { type: 'boolean', default: false } },
      additionalProperties: false,
    },
    annotations: lee('Run the judge'),
  },
  {
    name: 'cerebro_save_learned',
    title: 'Save what was learned',
    description:
      'Replace the "what we learned" page (markdown) with these sections: Reglas de la casa (worked twice, on different dates, and the owner said yes), Repetir para confirmar (worked once), Dejó de funcionar, Por saber. Only write what the judge said; send the WHOLE page.',
    inputSchema: { type: 'object', properties: { texto: { type: 'string', minLength: 10, maxLength: 30000 } }, required: ['texto'], additionalProperties: false },
    annotations: escribe('Save what was learned', true),
  },
  {
    name: 'cerebro_week',
    title: 'Read a weekly page',
    description: 'The weekly page of the week that starts on that Monday.',
    inputSchema: { type: 'object', properties: { lunes: dia }, required: ['lunes'], additionalProperties: false },
    annotations: lee('Read a weekly page'),
  },
  {
    name: 'cerebro_save_week',
    title: 'Save the weekly page',
    description:
      'Save the Monday page (markdown), in this order: the one thing this week, goals, the judge, what we don\'t know, what waits for a yes, what broke. ' + CLIENTES,
    inputSchema: { type: 'object', properties: { lunes: { ...dia, description: 'The Monday of the week.' }, texto: { type: 'string', minLength: 10, maxLength: 30000 } }, required: ['lunes', 'texto'], additionalProperties: false },
    annotations: escribe('Save the weekly page', true),
  },
  {
    name: 'cerebro_add_numbers',
    title: 'Add daily numbers',
    description: `Add numbers from outside the site, one row per day (e.g. meetings booked, new email contacts). A day that is not known is left out, never sent as 0. A day that already has another value is refused unless fix: true. Not for ${AUTOMATICOS}: Minilytics counts those itself.`,
    inputSchema: {
      type: 'object',
      properties: {
        rows: {
          type: 'array',
          minItems: 1,
          maxItems: 2000,
          items: { type: 'object', properties: { fecha: dia, numero: numero, valor: { type: 'number' }, fuente: { type: 'string' } }, required: ['fecha', 'numero', 'valor'], additionalProperties: false },
        },
        fix: { type: 'boolean', default: false },
      },
      required: ['rows'],
      additionalProperties: false,
    },
    annotations: escribe('Add daily numbers', true),
  },
  {
    name: 'cerebro_export',
    title: 'Export the brain',
    description: 'The whole brain as the installable JSON (the same format onboarding installs with PUT /api/v1/cerebro/importar).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: lee('Export the brain'),
  },
] as const;

export const CEREBRO_TOOL_NAMES = new Set<string>(CEREBRO_TOOLS.map((t) => t.name));

const lunes = (a: Record<string, unknown>) => {
  const l = String(a.lunes ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(l)) throw new CerebroToolError('"lunes" is the Monday of the week, YYYY-MM-DD.');
  return l;
};

export async function callCerebroTool(api: Api, name: string, a: Record<string, unknown>): Promise<unknown> {
  let r: { status: number; body: unknown };
  switch (name) {
    case 'cerebro_next':
      r = await api('/api/v1/cerebro');
      break;
    case 'cerebro_set_goal':
      r = await api('/api/v1/cerebro/metas', { method: 'PUT', body: { metas: a.goals, aprobada_por: a.approved_by } });
      break;
    case 'cerebro_log_test':
      r = await api('/api/v1/cerebro/pruebas', { method: 'POST', body: a });
      break;
    case 'cerebro_add_idea':
      r = await api('/api/v1/cerebro/ideas', { method: 'POST', body: a });
      break;
    case 'cerebro_verdict': {
      const q = new URLSearchParams();
      if (typeof a.hoy === 'string') q.set('hoy', a.hoy);
      if (a.spikes === true) q.set('picos', '1');
      r = await api(`/api/v1/cerebro/juez${q.size ? `?${q}` : ''}`);
      break;
    }
    case 'cerebro_save_learned':
      r = await api('/api/v1/cerebro/aprendido', { method: 'PUT', body: { texto: a.texto } });
      break;
    case 'cerebro_week':
      r = await api(`/api/v1/cerebro/semanas/${lunes(a)}`);
      break;
    case 'cerebro_save_week':
      r = await api(`/api/v1/cerebro/semanas/${lunes(a)}`, { method: 'PUT', body: { texto: a.texto } });
      break;
    case 'cerebro_add_numbers':
      r = await api('/api/v1/cerebro/numeros', { method: 'POST', body: { filas: a.rows, corregir: a.fix === true } });
      break;
    case 'cerebro_export':
      r = await api('/api/v1/cerebro/exportar');
      break;
    default:
      throw new CerebroToolError(`Unknown tool "${name}".`);
  }
  if (r.status >= 200 && r.status < 300) return r.body;
  throw new CerebroToolError(r.body && typeof r.body === 'object' && 'error' in r.body ? String((r.body as { error: unknown }).error) : `HTTP ${r.status}`);
}
