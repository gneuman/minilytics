/**
 * Agents per site: the same monthly work (SEO plan, backlinks…) for any site, Gabriel's or a client's.
 *
 * Nothing runs by itself (Gabriel, 2026-11-28: «yo tengo que decir cuál sí y cuál no»):
 *  1. `proponer` creates this month's jobs, «propuesto», one per site × active agent, with the estimate;
 *  2. Gabriel approves or discards each one in Minilytics (Agentes);
 *  3. the worker (an agent with the agents key) only takes «aprobado» jobs, marks them «corriendo» and
 *     then «listo» with what they really cost and the report they left.
 * Costs per site and per agent come from the jobs, so each site's margin is visible.
 */
import type { Env } from './env';
import { randomId } from './lib/crypto';
import { ajuste, guardarAjuste } from './lib/dataforseo';

export interface Agente {
  id: string;
  nombre: string;
  /** Skill in gnb-meta that the worker runs. */
  skill: string;
  que: string;
  /** Default cap per run, USD in DataForSEO. */
  tope: number;
}

export const AGENTES: Agente[] = [
  { id: 'estrategia-seo', nombre: 'Plan SEO del mes', skill: 'estrategia-seo', que: 'Investiga qué busca el cliente ideal y deja el plan de 4 herramientas y 30 contenidos.', tope: 0.7 },
  { id: 'backlinks', nombre: 'Backlinks del mes', skill: 'backlinks-mensual', que: 'Enlaces nuevos y perdidos, y los que tienen los competidores y el sitio no.', tope: 0.3 },
];
export const agente = (id: string) => AGENTES.find((a) => a.id === id) ?? null;

export const ESTADOS = ['propuesto', 'aprobado', 'descartado', 'corriendo', 'listo', 'error'] as const;
export type Estado = (typeof ESTADOS)[number];

export const mesDe = (ts = Date.now()) => new Date(ts).toISOString().slice(0, 7);
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
const usd = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n * 10000) / 10000 : null);

// ---------- the agents key (one for all sites; the site goes in x-sitio)

const PREFIJO = 'mla_';
async function sha(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** A new agents key: returned once, only its hash is stored. Replaces the previous one. */
export async function nuevaLlaveAgentes(env: Env) {
  const llave = PREFIJO + randomId(24);
  await guardarAjuste(env, 'agentes_llave', await sha(llave));
  return llave;
}
export async function esLlaveAgentes(env: Env, llave: string | undefined) {
  if (!llave?.startsWith(PREFIJO)) return false;
  const guardada = await ajuste(env, 'agentes_llave');
  return !!guardada && guardada === (await sha(llave));
}

// ---------- the site's file and its agents

export interface Ficha {
  icp: string | null;
  oferta: string | null;
  temas: string | null;
  competidores: string[];
}

export async function ficha(env: Env, siteId: string): Promise<Ficha> {
  const r = await env.DB.prepare('SELECT icp, oferta, temas, competidores FROM sitio_ficha WHERE site_id = ?').bind(siteId).first<any>();
  return { icp: r?.icp ?? null, oferta: r?.oferta ?? null, temas: r?.temas ?? null, competidores: String(r?.competidores ?? '').split('\n').filter(Boolean) };
}

export async function guardarFicha(env: Env, siteId: string, b: any) {
  const competidores = (Array.isArray(b?.competidores) ? b.competidores : String(b?.competidores ?? '').split(/[\n,]/))
    .map((d: unknown) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''))
    .filter((d: string) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
    .slice(0, 5);
  await env.DB.prepare(
    `INSERT INTO sitio_ficha (site_id, icp, oferta, temas, competidores, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(site_id) DO UPDATE SET icp = excluded.icp, oferta = excluded.oferta, temas = excluded.temas, competidores = excluded.competidores, updated_at = excluded.updated_at`,
  )
    .bind(siteId, txt(b?.icp, 2000), txt(b?.oferta, 1000), txt(b?.temas, 3000), competidores.join('\n'), Date.now())
    .run();
  return ficha(env, siteId);
}

export async function agentesDelSitio(env: Env, siteId: string) {
  const r = await env.DB.prepare('SELECT agente, activo, tope_usd FROM sitio_agentes WHERE site_id = ?').bind(siteId).all<{ agente: string; activo: number; tope_usd: number }>();
  const por = new Map(r.results.map((x) => [x.agente, x]));
  return AGENTES.map((a) => ({ ...a, activo: !!por.get(a.id)?.activo, tope: por.get(a.id)?.tope_usd ?? a.tope }));
}

export async function configurarAgente(env: Env, siteId: string, agenteId: string, activo: boolean, tope?: number) {
  const a = agente(agenteId);
  if (!a) throw new Error(`No existe el agente «${agenteId}»`);
  const t = usd(tope) ?? a.tope;
  if (t > 5) throw new Error('El tope por corrida es de máximo 5 USD');
  await env.DB.prepare(
    `INSERT INTO sitio_agentes (site_id, agente, activo, tope_usd) VALUES (?, ?, ?, ?)
     ON CONFLICT(site_id, agente) DO UPDATE SET activo = excluded.activo, tope_usd = excluded.tope_usd`,
  )
    .bind(siteId, agenteId, activo ? 1 : 0, t)
    .run();
}

// ---------- jobs

export interface Trabajo {
  id: string;
  site_id: string;
  agente: string;
  mes: string;
  estado: Estado;
  costo_estimado: number | null;
  costo_real: number | null;
  costo_agente: number | null;
  reporte_id: string | null;
  nota: string | null;
  creado: number;
  decidido: number | null;
  terminado: number | null;
}

/**
 * This month's proposals: one per site × active agent that doesn't have one yet. Never approves
 * anything. Returns how many it created.
 */
export async function proponer(env: Env, mes = mesDe()) {
  const activos = await env.DB.prepare('SELECT sa.site_id, sa.agente, sa.tope_usd FROM sitio_agentes sa JOIN sites s ON s.id = sa.site_id WHERE sa.activo = 1').all<{
    site_id: string;
    agente: string;
    tope_usd: number;
  }>();
  let creados = 0;
  for (const a of activos.results) {
    if (!agente(a.agente)) continue;
    const r = await env.DB.prepare('INSERT OR IGNORE INTO trabajos (id, site_id, agente, mes, estado, costo_estimado, creado) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(8), a.site_id, a.agente, mes, 'propuesto', a.tope_usd, Date.now())
      .run();
    creados += r.meta?.changes ?? 0;
  }
  return { mes, creados };
}

export async function trabajos(env: Env, f: { estado?: string; mes?: string; siteId?: string } = {}) {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (f.estado) (where.push('t.estado = ?'), binds.push(f.estado));
  if (f.mes) (where.push('t.mes = ?'), binds.push(f.mes));
  if (f.siteId) (where.push('t.site_id = ?'), binds.push(f.siteId));
  const r = await env.DB.prepare(
    `SELECT t.*, s.name AS sitio, s.domain AS dominio, s.client_id FROM trabajos t JOIN sites s ON s.id = t.site_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.mes DESC, s.name, t.agente LIMIT 300`,
  )
    .bind(...binds)
    .all<Trabajo & { sitio: string; dominio: string; client_id: string | null }>();
  return r.results.map((t) => ({ ...t, agenteNombre: agente(t.agente)?.nombre ?? t.agente, skill: agente(t.agente)?.skill ?? null }));
}

/** Gabriel approves or discards a proposal. Only «propuesto» jobs can be decided. */
export async function decidir(env: Env, id: string, aprobar: boolean) {
  const r = await env.DB.prepare("UPDATE trabajos SET estado = ?, decidido = ? WHERE id = ? AND estado = 'propuesto'")
    .bind(aprobar ? 'aprobado' : 'descartado', Date.now(), id)
    .run();
  if (!r.meta?.changes) throw new Error('Ese trabajo ya no está por aprobar');
}

const SIGUIENTE: Record<string, Estado[]> = { aprobado: ['corriendo'], corriendo: ['listo', 'error'] };

/** The worker reports progress: aprobado → corriendo → listo | error, with what it really cost. */
export async function avanzar(env: Env, id: string, b: any) {
  const t = await env.DB.prepare('SELECT * FROM trabajos WHERE id = ?').bind(id).first<Trabajo>();
  if (!t) throw new Error('No existe ese trabajo');
  const a = b?.estado as Estado;
  if (!(SIGUIENTE[t.estado] ?? []).includes(a)) throw new Error(`Un trabajo «${t.estado}» no puede pasar a «${a}»`);
  await env.DB.prepare(
    'UPDATE trabajos SET estado = ?, costo_real = COALESCE(?, costo_real), costo_agente = COALESCE(?, costo_agente), reporte_id = COALESCE(?, reporte_id), nota = COALESCE(?, nota), terminado = ? WHERE id = ?',
  )
    .bind(a, usd(b?.costo_real), usd(b?.costo_agente), txt(b?.reporte_id, 40), txt(b?.nota, 1000), a === 'corriendo' ? null : Date.now(), id)
    .run();
}

/** Spend per site and agent, by month: DataForSEO + the agent's run, from the finished jobs. */
export async function costos(env: Env, meses = 6) {
  const r = await env.DB.prepare(
    `SELECT t.mes, t.site_id, s.name AS sitio, t.agente, COUNT(*) AS corridas,
            COALESCE(SUM(t.costo_real), 0) AS dataforseo, COALESCE(SUM(t.costo_agente), 0) AS claude,
            SUM(CASE WHEN t.costo_agente IS NULL THEN 1 ELSE 0 END) AS sin_costo_agente
     FROM trabajos t JOIN sites s ON s.id = t.site_id
     WHERE t.estado = 'listo' AND t.mes >= ? GROUP BY t.mes, t.site_id, t.agente ORDER BY t.mes DESC, s.name`,
  )
    .bind(mesDe(Date.now() - meses * 31 * 86_400_000))
    .all<{ mes: string; site_id: string; sitio: string; agente: string; corridas: number; dataforseo: number; claude: number; sin_costo_agente: number }>();
  return r.results.map((x) => ({ ...x, agenteNombre: agente(x.agente)?.nombre ?? x.agente, total: Math.round((x.dataforseo + x.claude) * 10000) / 10000 }));
}
