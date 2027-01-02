import { HTTPException } from 'hono/http-exception';
import { Hono, type Context, type Next } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { handleEvent } from './collect';
import { forgetSite, getSite, requireApiKey, type AppEnv, type Site, type Who } from './env';
import { AGENTES, agentesDelSitio, avanzar, configurarAgente, costos, decidir, esLlaveAgentes, ficha, guardarFicha, marcarHecho, mesDe, nuevaLlaveAgentes, proponer, trabajos } from './agentes';
import { handleEventApi } from './events';
import { hashPassword, passwordsMatch, randomId, signToken, verifyPassword, verifyToken } from './lib/crypto';
import { cambioDeSitioPorAgente } from './lib/cambio-sitio';
import { handleDodoWebhook, handleGoalApi, handlePaymentApi, handleStripeWebhook, rematchPayments } from './payments';
import { rememberOwnerDevice } from './owner';
import { limpiarIntentos, registrarIntento } from './lib/login-limite';
import { breakdown, cambios, cleanFunnel, customers, funnel, makeCtx, overview, realtime, visitorProfile, visitors, type FunnelStep } from './stats';
import { handleSummaryApi } from './summary';
import { handleAiApi } from './ai';
import { collectBot, botStats, MAX_BODY as BOTS_MAX_BODY } from './bots';
import { newShareToken, shareRoutes } from './share';
import { apiInterna, mcpOther, mcpPost } from './mcp';
import { parseServiceAccount } from './lib/google';
import { gscProperties, gscTop, seoSummary, syncAll, syncDr, syncGsc } from './seo';
import { portfolio } from './portfolio';
import { crearReferidor, paginaReferidor, ranking, slug } from './referidores';
import { revisarIndexacionDelDia, seoCambios, seoComprador, seoGuardarComprador, seoComparar, seoDescartar, seoDescartes, seoIndexacion, seoNuevoCambio, seoOportunidades, seoRevisarIndexacion } from './seo-control';
import { seoBlitz, seoDr, seoGasto, seoInvestigar, seoPosiciones, seoRecoger, seoReporteTodos, seoResumen, seoSerp, seoVolumen } from './seo-api';
import { posiciones, recogerTodo, syncRankingsAll } from './rankings';
import { borrarLlave, gastoDelMes, guardarAjuste, guardarLlave, multiplicadores, saldo, saldoVisible, ajuste, DfsError } from './lib/dataforseo';
import { moverCreditos, movimientos, saldoCreditos, seoDelSitio } from './creditos';
import { borrarReporte, guardarReporte, leerReporte, listarReportes, validarReporte } from './reportes';
import { registrarRevision } from './calidad';
import { EJES_TEXTO, FRASE_INYECCION, MINIMO_RUBRICA, NIVELES, PROMPT_REVISION } from './lib/calidad';
import { articulosDelPlan, comentar, guardarImagen, leerArticulo, leerImagen, marcarArticulo, porActualizar, porAprobar, publicaSinAprobar, editarRevision, revisar, siguienteArticulo } from './articulos';
import { requireRevisor } from './revision';
import { borrarAtribucion, guardarAtribucion, ventas, listaAtribucion, piezasAntes, preguntar, reporteAtribucion } from './atribucion';
import { resolveRange } from './lib/time';
import { iaCitadas, iaRevisarCitadas, iaSeguirCitada } from './citadas';
import { iaEstado, iaGoogle, iaGoogleImportar, iaGuardarPreguntas, iaRespuesta, iaRevisar, iaSemanal, iaTrafico, revisarSemana } from './visibilidad';
import { catalogo, correr } from './flujos';
import { seoContexto, seoGuardarContexto, seoSiguiente } from './siguiente';
import { CerebroError, cerebroAprendido, cerebroExportar, cerebroIdea, cerebroImportar, cerebroJuez, cerebroMetas, cerebroNumeros, cerebroPrueba, cerebroResumen, cerebroSemana, importar } from './cerebro';
import { seoPaginas, seoPrioridades } from './paginas';
import { anotacionesDe, seoSemanas } from './semanas';
import { guardarDesdeCuerpo, listaRedirects, borrarRedirect, seoBorrarRedirect, seoGuardarRedirects, seoRedirects } from './redirects';
import { g404Barrido, g404Decisiones, g404GuardarUmbral, g404Issue, g404Lista, g404Umbral } from './guardian404';
import { TABLAS_DEL_SITIO } from './borrar-sitio';
import { sinBotsSql } from './lib/bots-probables';

const app = new Hono<AppEnv>();
const AUTH_COOKIE = 'ml_auth';
const AUTH_DAYS = 30;

// Blindaje básico para todo lo que responde el Worker (API y páginas de la app). Los archivos
// estáticos reciben los mismos encabezados desde public/_headers. El script de rastreo y su
// endpoint siguen embebibles en los sitios de los clientes.
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (c.req.path.startsWith('/api/')) {
    // Estadísticas, ajustes y secretos nunca deben quedar en una caché compartida o del navegador.
    if (c.req.path !== '/api/event' && !c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  } else {
    // El dashboard no puede ser enmarcado por otro sitio (clickjacking).
    c.header('X-Frame-Options', 'DENY');
    c.header('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
  }
});

// ---------- public: tracking, webhooks, server-side API

app.use('/api/event', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], maxAge: 86400 }));
app.post('/api/event', handleEvent);
app.post('/api/webhooks/dodo/:siteId', handleDodoWebhook);
app.post('/api/webhooks/stripe/:siteId', handleStripeWebhook);
app.post('/api/v1/payments', handlePaymentApi);
app.post('/api/v1/goals', handleGoalApi);
app.post('/api/v1/events', handleEventApi);

// ---------- read API (API key per site; for scripts and AI agents)
/** The agents key (one for every site) acts on the site named in `x-sitio` (or ?sitio=). */
const requireAgentKey = async (c: Context<AppEnv>, next: Next) => {
  const llave = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
  if (!(await esLlaveAgentes(c.env, llave))) return c.json({ error: 'invalid agents key' }, 401);
  await next();
};
/** A site's own key, or the master key (mla_) plus the site in `x-sitio`: requireApiKey handles both. */
const keyOAgente = requireApiKey;

// Same Bearer key as ingestion. requireApiKey loads the site into c.set('site'),
// so makeCtx(c) and the stats functions work exactly as in the dashboard API.
app.use('/api/v1/read/*', keyOAgente);
app.use('/api/v1/summary', keyOAgente);
app.get('/api/v1/summary', handleSummaryApi);
app.get('/api/v1/read/overview', async (c) => c.json(await overview(makeCtx(c))));
app.get('/api/v1/read/breakdown', async (c) => {
  try {
    return c.json(await breakdown(makeCtx(c), c.req.query('dim') ?? 'source', Number(c.req.query('limit')) || 100));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.get('/api/v1/read/ai', handleAiApi);

// MCP de solo lectura para asistentes de IA (ver mcp.ts): un sitio por llave, como /api/v1/read.
app.use('/mcp', keyOAgente);
app.post('/mcp', (c) => mcpPost(c, apiInterna(c, (req) => app.fetch(req, c.env, c.executionCtx))));
app.on(['GET', 'DELETE'], '/mcp', mcpOther);
// AI visibility for agents and the timon_visibilidad prompt (GRO-1166): same handlers as the dashboard.
// Spending (revisar) is prepaid from the site's credits and capped per answer; the MCP refuses it without confirm.
app.use('/api/v1/ia', keyOAgente);
app.use('/api/v1/ia/*', keyOAgente);
app.get('/api/v1/ia', iaEstado);
app.get('/api/v1/ia/respuesta', iaRespuesta);
app.put('/api/v1/ia/preguntas', iaGuardarPreguntas);
app.post('/api/v1/ia/revisar', iaRevisar);
app.get('/api/v1/ia/citadas', iaCitadas);
app.put('/api/v1/ia/citadas', iaSeguirCitada);
app.post('/api/v1/ia/citadas/revisar', iaRevisarCitadas);
// SEO: the single source for agents (Simón, Grok, n8n, the prospect file). See docs/API.md.
app.use('/api/v1/seo/*', keyOAgente);
app.get('/api/v1/seo/resumen', seoResumen);
app.get('/api/v1/seo/serp', seoSerp);
app.post('/api/v1/seo/volumen', seoVolumen);
app.get('/api/v1/seo/volumen', seoVolumen);
app.get('/api/v1/seo/dr', seoDr);
app.get('/api/v1/seo/posiciones', seoPosiciones);
app.get('/api/v1/seo/blitz', seoBlitz);
app.get('/api/v1/seo/gasto', seoGasto);
app.post('/api/v1/seo/recoger', seoRecoger);
app.post('/api/v1/seo/investigar', seoInvestigar);
// SEO reports (baseline, plan, measurement): the agent posts them, the dashboard shows them.
app.post('/api/v1/seo/reportes', async (c) => {
  const site = c.get('site');
  try {
    const r = validarReporte(await c.req.json().catch(() => ({})));
    const id = await guardarReporte(c.env, site.id, r, (c.req.header('x-quien') || 'api').slice(0, 40));
    return c.json({ id, url: `${new URL(c.req.url).origin}/site/${site.id}/seo/reportes/${id}` }, 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.get('/api/v1/seo/reportes', async (c) => c.json(await listarReportes(c.env, c.get('site').id)));
app.get('/api/v1/seo/reportes/:rid', async (c) => {
  const r = await leerReporte(c.env, c.get('site').id, c.req.param('rid') ?? '');
  return r ? c.json(r) : c.json({ error: 'No existe ese reporte' }, 404);
});
// The plan's articles and their state. The agent leaves a «borrador» with its doc link and may only
// mark «publicado» what Gabriel approved here, or any draft on a site with publica_sin_aprobar (src/worker/articulos.ts).
app.get('/api/v1/seo/plan', async (c) => {
  const site = c.get('site');
  const plan = (await listarReportes(c.env, site.id)).find((r) => r.tipo === 'plan');
  if (!plan) return c.json({ error: 'Este sitio todavía no tiene plan' }, 404);
  const articulos = (await articulosDelPlan(c.env, site.id, plan.id)) ?? [];
  const siguiente = await siguienteArticulo(c.env, site.id, plan.id);
  const [publica_sin_aprobar, por_actualizar] = await Promise.all([publicaSinAprobar(c.env, site.id), porActualizar(c.env, site.id)]);
  return c.json({ reporte_id: plan.id, titulo: plan.titulo, fecha: plan.fecha, publica_sin_aprobar, por_actualizar, siguiente, articulos });
});
app.get('/api/v1/seo/reportes/:rid/articulos', async (c) => {
  try {
    const a = await articulosDelPlan(c.env, c.get('site').id, c.req.param('rid') ?? '');
    return a ? c.json(a) : c.json({ error: 'No existe ese reporte' }, 404);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.get('/api/v1/seo/reportes/:rid/articulos/:n', async (c) => {
  const a = await leerArticulo(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n'))).catch(() => null);
  return a ? c.json(a) : c.json({ error: 'No existe ese artículo' }, 404);
});
app.post('/api/v1/seo/reportes/:rid/articulos/:n/comentarios', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const site = c.get('site');
    const rid = c.req.param('rid') ?? '';
    const n = Number(c.req.param('n'));
    await comentar(c.env, site.id, rid, n, body.texto, (c.req.header('x-quien') || 'agente').slice(0, 40));
    return c.json(await leerArticulo(c.env, site.id, rid, n), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
// Draft images: the agent uploads them with the draft (raw bytes, Content-Type image/*) and downloads them to publish.
app.put('/api/v1/seo/reportes/:rid/articulos/:n/imagenes/:nombre', async (c) => {
  try {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await guardarImagen(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), c.req.param('nombre') ?? '', bytes), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.get('/api/v1/seo/reportes/:rid/articulos/:n/imagenes/:nombre', async (c) => {
  const img = await leerImagen(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), c.req.param('nombre') ?? '');
  return img ? new Response(img.bytes, { headers: { 'Content-Type': img.tipo } }) : c.json({ error: 'No existe esa imagen' }, 404);
});
app.post('/api/v1/seo/reportes/:rid/articulos/:n', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const quien = (c.req.header('x-quien') || 'agente').slice(0, 40);
    return c.json(await marcarArticulo(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), body, 'agente', quien));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
});
// Calidad del borrador (src/worker/lib/calidad.ts, ideas de seo-machine): la revisión con otro modelo se
// registra aquí, ronda por ronda, y el triage de la ronda 1 con { triage: [...] }. El prompt del revisor sale de aquí.
app.post('/api/v1/seo/reportes/:rid/articulos/:n/revision', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const site = c.get('site');
    const rid = c.req.param('rid') ?? '';
    const n = Number(c.req.param('n'));
    await registrarRevision(c.env, site.id, rid, n, body);
    return c.json(await leerArticulo(c.env, site.id, rid, n), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
});
app.get('/api/v1/seo/calidad/prompt', (c) => c.json({ prompt: PROMPT_REVISION, frase_inyeccion: FRASE_INYECCION, ejes: EJES_TEXTO, minimo: MINIMO_RUBRICA, niveles: NIVELES }));
app.get('/api/v1/seo/reporte-todos', seoReporteTodos);
// Review from the Dream 100 (Publicaciones → Artículos): read the drafts, approve or send back. See revision.ts.
app.use('/api/v1/revision/*', requireRevisor);
app.get('/api/v1/revision/por-aprobar', async (c) => c.json(await porAprobar(c.env, c.get('site').id)));
app.get('/api/v1/revision/articulos/:rid/:n', async (c) => {
  const a = await leerArticulo(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n'))).catch(() => null);
  return a ? c.json(a) : c.json({ error: 'No existe ese artículo' }, 404);
});
app.get('/api/v1/revision/articulos/:rid/:n/imagenes/:nombre', async (c) => {
  const img = await leerImagen(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), c.req.param('nombre') ?? '');
  return img ? new Response(img.bytes, { headers: { 'Content-Type': img.tipo, 'Cache-Control': 'private, max-age=300' } }) : c.json({ error: 'No existe esa imagen' }, 404);
});
app.put('/api/v1/revision/articulos/:rid/:n', async (c) => {
  try {
    const b = await c.req.json().catch(() => ({}));
    const quien = (typeof b.quien === 'string' && b.quien.trim() ? b.quien.trim() : 'D100').slice(0, 40);
    return c.json(await editarRevision(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), { contenido: b.contenido, distribucion: b.distribucion }, quien));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
});
app.post('/api/v1/revision/articulos/:rid/:n', async (c) => {
  try {
    const b = await c.req.json().catch(() => ({}));
    const quien = (typeof b.quien === 'string' && b.quien.trim() ? b.quien.trim() : 'D100').slice(0, 40);
    return c.json(await revisar(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), b.accion, b.comentario, quien));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
});
// Flujos de análisis (INT-2284): n8n («SEO BOT», llave mla_ + x-sitio) corre el semanal los lunes y el plan y el calendario el día 1.
app.use('/api/v1/flujos', keyOAgente);
app.use('/api/v1/flujos/*', keyOAgente);
app.get('/api/v1/flujos', async (c) => c.json(await catalogo(c.env, c.get('site'))));
app.post('/api/v1/flujos/:fid/correr', async (c) => {
  try {
    const r = await correr(c.env, c.get('site'), c.req.param('fid'), (c.req.header('x-quien') || 'api').slice(0, 40));
    return c.json({ ...r, url: `${new URL(c.req.url).origin}/site/${c.get('site').id}/seo/reportes/${r.id}` }, 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
// SEO con control (GRO-1093): oportunidades, cambios medidos a 28 días, antes/después y indexación.
app.get('/api/v1/seo/oportunidades', seoOportunidades);
app.post('/api/v1/seo/oportunidades/descartar', seoDescartar);
app.get('/api/v1/seo/oportunidades/descartes', seoDescartes);
app.get('/api/v1/seo/comprador', seoComprador);
app.put('/api/v1/seo/comprador', seoGuardarComprador);
app.get('/api/v1/seo/cambios', seoCambios);
app.post('/api/v1/seo/cambios', seoNuevoCambio);
app.get('/api/v1/seo/comparar', seoComparar);
app.get('/api/v1/seo/semanas', seoSemanas);
app.get('/api/v1/seo/paginas', seoPaginas);
app.get('/api/v1/seo/prioridades', seoPrioridades);
app.get('/api/v1/seo/indexacion', seoIndexacion);
app.post('/api/v1/seo/indexacion/revisar', seoRevisarIndexacion);
// Timón (INT-2310): el siguiente paso del sitio y su contexto del negocio. See src/worker/siguiente.ts.
app.get('/api/v1/seo/siguiente', seoSiguiente);
app.get('/api/v1/seo/contexto', seoContexto);
app.put('/api/v1/seo/contexto', seoGuardarContexto);
// Cerebro de marketing por sitio (GRO-1447): meta, cuaderno de pruebas, ideas, juez y página del lunes. See src/worker/cerebro.ts.
app.use('/api/v1/cerebro', keyOAgente);
app.use('/api/v1/cerebro/*', keyOAgente);
app.get('/api/v1/cerebro', cerebroResumen);
app.get('/api/v1/cerebro/juez', cerebroJuez);
app.put('/api/v1/cerebro/metas', cerebroMetas);
app.post('/api/v1/cerebro/pruebas', cerebroPrueba);
app.post('/api/v1/cerebro/ideas', cerebroIdea);
app.put('/api/v1/cerebro/aprendido', cerebroAprendido);
app.get('/api/v1/cerebro/semanas/:lunes', cerebroSemana);
app.put('/api/v1/cerebro/semanas/:lunes', cerebroSemana);
app.post('/api/v1/cerebro/numeros', cerebroNumeros);
app.get('/api/v1/cerebro/exportar', cerebroExportar);
app.put('/api/v1/cerebro/importar', cerebroImportar);
// 301s: the old URL adds up inside the new one (pages, resumen, oportunidades). See src/worker/redirects.ts.
app.get('/api/v1/seo/redirects', seoRedirects);
app.post('/api/v1/seo/redirects', seoGuardarRedirects);
app.delete('/api/v1/seo/redirects', seoBorrarRedirect);
// Guardián de 404 (GRO-1099): n8n barre una vez al día y solo avisa lo que cruza el umbral. See src/worker/guardian404.ts.
app.use('/api/v1/guardian404/*', keyOAgente);
app.get('/api/v1/guardian404/lista', g404Lista);
app.post('/api/v1/guardian404/barrido', g404Barrido);
app.post('/api/v1/guardian404/issue', g404Issue);
app.post('/api/v1/guardian404/decisiones', g404Decisiones);
app.get('/api/v1/guardian404/umbral', g404Umbral);
app.put('/api/v1/guardian404/umbral', g404GuardarUmbral);
// Agents (the worker and n8n): one key for every site. Nothing runs without Gabriel's approval:
// the worker only takes «aprobado» jobs. See src/worker/agentes.ts.
app.use('/api/v1/agentes/*', requireAgentKey);
app.post('/api/v1/agentes/proponer', async (c) => c.json(await proponer(c.env)));
app.get('/api/v1/agentes/trabajos', async (c) => c.json(await trabajos(c.env, { estado: c.req.query('estado') || 'aprobado', mes: c.req.query('mes') })));
// Every site, so n8n can loop them one call each (the flujos are heavy: one site per call).
app.get('/api/v1/agentes/sitios', async (c) => {
  const r = await c.env.DB.prepare(
    'SELECT s.id, s.name, s.domain, s.client_id, s.seo_activo, c.seo_incluido FROM sites s LEFT JOIN clients c ON c.id = s.client_id ORDER BY s.client_id IS NOT NULL, s.name',
  ).all<{ id: string; name: string; domain: string; client_id: string | null; seo_activo: number | null; seo_incluido: number | null }>();
  // seo: what can run on the site that costs (INT-2288). n8n skips «apagado» before calling the paid flujos.
  return c.json(r.results.map((s) => ({ id: s.id, nombre: s.name, dominio: s.domain, cliente: !!s.client_id, seo: seoDelSitio(s) })));
});
app.get('/api/v1/agentes/sitios/:sid', async (c) => {
  const site = await getSite(c.env.DB, c.req.param('sid') ?? '');
  if (!site) return c.json({ error: 'No existe ese sitio' }, 404);
  return c.json({ sitio: { id: site.id, nombre: site.name, dominio: site.domain, cliente: !!site.client_id }, ficha: await ficha(c.env, site.id), agentes: await agentesDelSitio(c.env, site.id) });
});
// Switch a site's SEO on or off (INT-2288), and connect its Stripe webhook (INT-2448): the agent that
// creates the endpoint in Stripe saves its signing secret here, so the secret never goes through a person.
// The secret is write-only: no route returns it.
app.patch('/api/v1/agentes/sitios/:sid', async (c) => {
  const cambio = cambioDeSitioPorAgente(await c.req.json().catch(() => null));
  if ('error' in cambio) return c.json({ error: cambio.error }, 400);
  const sets = Object.keys(cambio).map((k) => `${k} = ?`).join(', ');
  const r = await c.env.DB.prepare(`UPDATE sites SET ${sets} WHERE id = ?`)
    .bind(...Object.values(cambio), c.req.param('sid') ?? '')
    .run();
  if (!r.meta?.changes) return c.json({ error: 'No existe ese sitio' }, 404);
  forgetSite(c.req.param('sid') ?? '');
  return c.json({
    ok: true,
    ...('seo_activo' in cambio ? { seo_activo: cambio.seo_activo === 1 } : {}),
    ...('stripe_webhook_secret' in cambio ? { stripe_webhook: cambio.stripe_webhook_secret ? 'conectado' : 'desconectado' } : {}),
  });
});
app.post('/api/v1/agentes/trabajos/:id', async (c) => {
  try {
    await avanzar(c.env, c.req.param('id') ?? '', await c.req.json().catch(() => ({})));
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
// For the daily money flow: new payments with no source, to ask about in Slack (marks them as asked).
app.use('/api/v1/atribucion/*', requireApiKey);
app.post('/api/v1/atribucion/preguntar', async (c) => c.json(await preguntar(c.env.DB, c.get('site'), Number(c.req.query('dias')) || 14)));
// For the Radar desktop app (through n8n): the same pending list and save as the Por atribuir page, with the site key.
app.get('/api/v1/atribucion/pendientes', async (c) =>
  c.json(await listaAtribucion(c.env.DB, c.get('site'), 'pendientes', Math.max(1, Number(c.req.query('limit')) || 20))),
);
app.put('/api/v1/atribucion/:pid', async (c) => {
  const r = await guardarAtribucion(c.env.DB, c.get('site'), c.req.param('pid'), await c.req.json().catch(() => ({})));
  return 'error' in r ? c.json({ error: r.error }, r.status) : c.json(r);
});
app.get('/api/v1/read/cambios', async (c) => c.json(await cambios(makeCtx(c))));
app.get('/api/v1/read/customers', async (c) => c.json(await customers(makeCtx(c))));
app.get('/api/v1/read/visitors', async (c) => c.json(await visitors(makeCtx(c))));
app.get('/api/v1/read/visitors/:vid', async (c) =>
  c.json(await visitorProfile(c.env.DB, c.get('site'), c.req.param('vid'))),
);
app.post('/api/v1/bots', bodyLimit({ maxSize: BOTS_MAX_BODY, onError: c => c.json({ error: 'Payload too large' }, 413) }), collectBot);

// The referrer's own page (/r/<token>): their link and their results. Public by its token.
// Paneles públicos de solo lectura, sin login (ver share.ts).
app.route('/api/share', shareRoutes);

app.get('/api/public/referidor/:token', async (c) => {
  const r = await paginaReferidor(c.env.DB, c.req.param('token'));
  return r ? c.json(r) : c.json({ error: 'not found' }, 404);
});

// ---------- login

/** The cookie holds "admin.<expires>" or "c_<clientId>.<expires>", signed. */
async function whoIsLoggedIn(c: Context<AppEnv>): Promise<Who | null> {
  if (!c.env.SESSION_SECRET) return null;
  const value = await verifyToken(c.env.SESSION_SECRET, getCookie(c, AUTH_COOKIE));
  if (!value) return null;
  const [who, exp] = value.split('.');
  if (!(Number(exp) > Date.now())) return null;
  if (who === 'admin') return { role: 'admin' };
  if (who?.startsWith('c_')) {
    const cl = await c.env.DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(who.slice(2)).first<{ id: string; name: string }>();
    return cl ? { role: 'client', clientId: cl.id, name: cl.name } : null; // a deleted client is logged out
  }
  return null;
}

app.post('/api/auth/login', async (c) => {
  if (!c.env.ADMIN_PASSWORD || !c.env.SESSION_SECRET) {
    return c.json({ error: 'Set ADMIN_PASSWORD and SESSION_SECRET (see README).' }, 500);
  }
  // Lock an IP out after too many wrong passwords, so a public dashboard can't be brute-forced.
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  const now = Date.now();
  const limite = await registrarIntento(c.env.DB, ip, now);
  if (limite.bloqueado) {
    return c.json({ error: `Demasiados intentos. Espera ${limite.minutos} min sin intentar y vuelve a probar.` }, 429);
  }
  const { password, email } = await c.req.json<{ password?: string; email?: string }>().catch(() => ({ password: undefined, email: undefined }));
  // With an email it's a client; without one, the admin password.
  let who: string | null = null;
  const correo = String(email ?? '').trim().toLowerCase();
  if (password && correo) {
    const cl = await c.env.DB.prepare('SELECT id, password_hash FROM clients WHERE email = ?').bind(correo).first<{ id: string; password_hash: string }>();
    if (cl && (await verifyPassword(password, cl.password_hash))) {
      who = 'c_' + cl.id;
      await c.env.DB.prepare('UPDATE clients SET last_login_at = ? WHERE id = ?').bind(now, cl.id).run();
    }
  }
  // Sin correo, o con un correo que el navegador llenó solo: la contraseña de admin también entra.
  if (!who && password && passwordsMatch(password, c.env.ADMIN_PASSWORD)) {
    who = 'admin';
  }
  if (!who) {
    // El intento ya quedó contado arriba (batch atómico); aquí solo frenamos y respondemos.
    await new Promise((r) => setTimeout(r, 500));
    return c.json({ error: correo ? 'Correo o contraseña incorrectos' : 'Wrong password' }, 401);
  }
  await limpiarIntentos(c.env.DB, ip);
  const expires = Date.now() + AUTH_DAYS * 86_400_000;
  setCookie(c, AUTH_COOKIE, await signToken(c.env.SESSION_SECRET, `${who}.${expires}`), {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: AUTH_DAYS * 86_400,
  });
  return c.json({ ok: true });
});

app.post('/api/auth/logout', (c) => {
  deleteCookie(c, AUTH_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.get('/api/auth/me', async (c) => {
  const who = await whoIsLoggedIn(c);
  // Recuerda este navegador como del dueño, para no contar sus propias visitas.
  if (who) c.executionCtx.waitUntil(rememberOwnerDevice(c, who).catch(() => {}));
  return c.json({ loggedIn: !!who, role: who?.role ?? null, name: who?.role === 'client' ? who.name : null });
});

// ---------- dashboard API (login required)

const requireAuth = async (c: Context<AppEnv>, next: Next) => {
  const who = await whoIsLoggedIn(c);
  if (!who) return c.json({ error: 'unauthorized' }, 401);
  // Clients only read: no settings, keys, funnels, attribution or syncing.
  if (who.role === 'client' && c.req.method !== 'GET') return c.json({ error: 'Solo lectura' }, 403);
  c.set('who', who);
  await next();
};
const requireAdmin = async (c: Context<AppEnv>, next: Next) => {
  if (c.get('who')?.role !== 'admin') return c.json({ error: 'Solo el administrador' }, 403);
  await next();
};
/** Site ids a client may see (null = admin, sees everything). */
const soloDeCliente = (c: Context<AppEnv>) => {
  const who = c.get('who');
  return who?.role === 'client' ? who.clientId : null;
};
app.use('/api/sites', requireAuth);
app.use('/api/sites/*', requireAuth);

const loadSite = async (c: Context<AppEnv>, next: Next) => {
  if (c.req.param('id') === 'order') return next(); // PUT /api/sites/order is about all sites
  const site = await c.env.DB.prepare('SELECT * FROM sites WHERE id = ?').bind(c.req.param('id')).first<Site>();
  // A client only reaches their own sites; any other looks like it doesn't exist.
  const cliente = soloDeCliente(c);
  if (!site || (cliente && site.client_id !== cliente)) return c.json({ error: 'site not found' }, 404);
  c.set('site', site);
  await next();
};
app.use('/api/sites/:id', loadSite);
app.use('/api/sites/:id/*', loadSite);

function cleanDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
}

function validTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const publicSite = (s: Site, who?: Who) => ({
  ...s,
  // A client never sees the site's API key or webhook secrets.
  api_key: who?.role === 'client' ? '' : s.api_key,
  share_token: who?.role === 'client' ? null : (s.share_token ?? null),
  dodo_webhook_secret: s.dodo_webhook_secret ? '••••••••' : null,
  stripe_webhook_secret: s.stripe_webhook_secret ? '••••••••' : null,
});

app.get('/api/sites', async (c) => {
  const now = Date.now();
  const [sites, stats] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM sites WHERE ?1 IS NULL OR client_id = ?1 ORDER BY created_at').bind(soloDeCliente(c)),
    c.env.DB.prepare(
      `SELECT site_id, COUNT(DISTINCT visitor_id) AS visitors,
              COUNT(DISTINCT CASE WHEN last_seen_at > ? THEN visitor_id END) AS online
       FROM sessions WHERE started_at > ? AND ${sinBotsSql('')} GROUP BY site_id`,
    ).bind(now - 5 * 60_000, now - 86_400_000),
  ]);
  const by = new Map((stats.results as any[]).map((r) => [r.site_id, r]));
  return c.json(
    (sites.results as unknown as Site[]).map((s) => ({
      ...publicSite(s, c.get('who')),
      visitors24h: by.get(s.id)?.visitors ?? 0,
      online: by.get(s.id)?.online ?? 0,
    })),
  );
});

// All websites at a glance (period: 7d | 28d | 90d | 12m), each against its previous period.
// Admin: grupo=mios (default, only the admin's own sites add up), clientes, or a client's id. A client: only theirs.
app.get('/api/portfolio', requireAuth, async (c) => {
  const cliente = soloDeCliente(c);
  return c.json(await portfolio(c.env, c.req.query('period') ?? '28d', cliente ?? c.req.query('grupo') ?? 'mios'));
});

// ---------- client accounts (admin only)

app.use('/api/clients', requireAuth, requireAdmin);
app.use('/api/clients/*', requireAuth, requireAdmin);
const limpiaCorreo = (e: unknown) => String(e ?? '').trim().toLowerCase();
app.get('/api/clients', async (c) => {
  const res = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.email, c.created_at, c.last_login_at, c.seo_incluido,
            (SELECT COUNT(*) FROM sites s WHERE s.client_id = c.id) AS sitios,
            (SELECT COALESCE(SUM(monto_usd), 0) FROM creditos k WHERE k.client_id = c.id) AS creditos,
            EXISTS (SELECT 1 FROM dfs_llaves l WHERE l.owner = 'client:' || c.id) AS llave_propia
     FROM clients c ORDER BY c.name`,
  ).all();
  return c.json(res.results);
});
app.post('/api/clients', async (c) => {
  const b = await c.req.json<{ name?: string; email?: string; password?: string }>().catch(() => ({}) as Record<string, string>);
  const email = limpiaCorreo(b.email);
  if (!b.name?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return c.json({ error: 'Pon nombre y un correo válido' }, 400);
  if (!b.password || b.password.length < 10) return c.json({ error: 'La contraseña necesita al menos 10 caracteres' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM clients WHERE email = ?').bind(email).first();
  if (dup) return c.json({ error: 'Ya hay un cliente con ese correo' }, 409);
  const id = randomId(8);
  await c.env.DB.prepare('INSERT INTO clients (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, b.name.trim().slice(0, 100), email, await hashPassword(b.password), Date.now())
    .run();
  return c.json({ id, name: b.name.trim(), email });
});
app.patch('/api/clients/:cid', async (c) => {
  const b = await c.req.json<{ name?: string; email?: string; password?: string }>().catch(() => ({}) as Record<string, string>);
  const cur = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(c.req.param('cid')).first<{ id: string; name: string; email: string }>();
  if (!cur) return c.json({ error: 'client not found' }, 404);
  const email = b.email !== undefined ? limpiaCorreo(b.email) : cur.email;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return c.json({ error: 'Correo no válido' }, 400);
  if (b.password !== undefined && b.password.length < 10) return c.json({ error: 'La contraseña necesita al menos 10 caracteres' }, 400);
  await c.env.DB.prepare('UPDATE clients SET name = ?, email = ? WHERE id = ?').bind(b.name?.trim() || cur.name, email, cur.id).run();
  if (typeof (b as { seo_incluido?: unknown }).seo_incluido === 'boolean')
    await c.env.DB.prepare('UPDATE clients SET seo_incluido = ? WHERE id = ?').bind((b as { seo_incluido: boolean }).seo_incluido ? 1 : 0, cur.id).run();
  if (b.password) await c.env.DB.prepare('UPDATE clients SET password_hash = ? WHERE id = ?').bind(await hashPassword(b.password), cur.id).run();
  return c.json({ ok: true });
});
// The client's own DataForSEO key (BYOK): saved encrypted, never shown back.
app.put('/api/clients/:cid/dataforseo', async (c) => {
  const b = await c.req.json<{ login?: string; password?: string }>().catch(() => ({}) as Record<string, string>);
  try {
    await guardarLlave(c.env, `client:${c.req.param('cid')}`, b.login ?? '', b.password ?? '');
  } catch (e) {
    return c.json({ error: (e as Error).message }, e instanceof DfsError ? (e.status as 400) : 500);
  }
  const s = await saldo(c.env, fetch, `client:${c.req.param('cid')}`);
  return c.json({ ok: true, cuenta: s });
});
app.delete('/api/clients/:cid/dataforseo', async (c) => {
  await borrarLlave(c.env, `client:${c.req.param('cid')}`);
  return c.json({ ok: true });
});
// Credits in USD: + top-ups (by hand for now), − charges of paid runs.
app.get('/api/clients/:cid/creditos', async (c) =>
  c.json({ saldo: await saldoCreditos(c.env, c.req.param('cid')), movimientos: await movimientos(c.env, c.req.param('cid')) }),
);
app.post('/api/clients/:cid/creditos', async (c) => {
  const b = await c.req.json<{ monto_usd?: number; concepto?: string }>().catch(() => ({}) as Record<string, unknown>);
  try {
    const s = await moverCreditos(c.env, c.req.param('cid'), Number(b.monto_usd), String(b.concepto || 'Recarga manual'));
    return c.json({ ok: true, saldo: s });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.delete('/api/clients/:cid', async (c) => {
  // Their sites go back to the admin; the account and its login stop working.
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE sites SET client_id = NULL WHERE client_id = ?').bind(c.req.param('cid')),
    c.env.DB.prepare('DELETE FROM clients WHERE id = ?').bind(c.req.param('cid')),
  ]);
  return c.json({ ok: true });
});

// ---------- DataForSEO (admin): the key, the monthly cap, the price multipliers, balance and spend.
// Agents page (admin): each site's file and agents, the jobs to approve, and what each one cost.
app.use('/api/agentes', requireAuth, requireAdmin);
app.use('/api/agentes/*', requireAuth, requireAdmin);
app.get('/api/agentes', async (c) => {
  const sitios = await c.env.DB.prepare('SELECT id, name, domain, client_id FROM sites ORDER BY client_id IS NOT NULL, name').all<{ id: string; name: string; domain: string; client_id: string | null }>();
  const out = [];
  for (const s of sitios.results) out.push({ ...s, ficha: await ficha(c.env, s.id), agentes: await agentesDelSitio(c.env, s.id) });
  return c.json({
    catalogo: AGENTES,
    sitios: out,
    trabajos: await trabajos(c.env, { mes: c.req.query('mes') || undefined }),
    costos: await costos(c.env),
    llave: !!(await c.env.DB.prepare("SELECT 1 FROM ajustes WHERE k = 'agentes_llave'").first()),
    mes: mesDe(),
  });
});
app.put('/api/agentes/sitios/:sid', async (c) => {
  const sid = c.req.param('sid') ?? '';
  if (!(await getSite(c.env.DB, sid))) return c.json({ error: 'No existe ese sitio' }, 404);
  const b = await c.req.json<any>().catch(() => ({}));
  try {
    if (b.ficha) await guardarFicha(c.env, sid, b.ficha);
    for (const a of Array.isArray(b.agentes) ? b.agentes : []) await configurarAgente(c.env, sid, String(a.id), !!a.activo, a.tope, a.precio);
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.post('/api/agentes/proponer', async (c) => c.json(await proponer(c.env)));
app.post('/api/agentes/trabajos/:id/decidir', async (c) => {
  const b = await c.req.json<{ aprobar?: boolean }>().catch(() => ({}) as { aprobar?: boolean });
  try {
    await decidir(c.env, c.req.param('id') ?? '', b.aprobar === true);
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.post('/api/agentes/trabajos/:id/hecho', async (c) => {
  try {
    await marcarHecho(c.env, c.req.param('id') ?? '', await c.req.json().catch(() => ({})));
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.post('/api/agentes/llave', async (c) => c.json({ llave: await nuevaLlaveAgentes(c.env) }));

app.get('/api/dataforseo', requireAuth, async (c) => {
  const m = await multiplicadores(c.env);
  // A client only sees the balance (already divided): not the spend, the cap, the key or the multipliers.
  if (c.get('who')?.role !== 'admin') return c.json({ cuenta: saldoVisible(await saldo(c.env), m.propio) });
  return c.json({
    ...(await gastoDelMes(c.env)),
    cuenta: saldoVisible(await saldo(c.env), m.propio),
    topeEnCloudflare: !!c.env.DATAFORSEO_MONTHLY_BUDGET,
    llaveEnCloudflare: !!(c.env.DATAFORSEO_LOGIN && c.env.DATAFORSEO_PASSWORD),
    llaveEnMinilytics: !!(await c.env.DB.prepare("SELECT 1 FROM dfs_llaves WHERE owner = 'admin'").first()),
    tope: Number(await ajuste(c.env, 'dfs_tope')) || null,
    multiplicador: m.propio,
    multiplicadorByok: m.byok,
  });
});
app.put('/api/dataforseo', requireAuth, requireAdmin, async (c) => {
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  try {
    if (b.borrarLlave === true) await borrarLlave(c.env, 'admin');
    if (typeof b.login === 'string' || typeof b.password === 'string') await guardarLlave(c.env, 'admin', String(b.login ?? ''), String(b.password ?? ''));
    const num = (v: unknown, min: number, max: number) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) throw new DfsError(`Pon un número entre ${min} y ${max}`, 400);
      return String(n);
    };
    if (b.tope !== undefined) await guardarAjuste(c.env, 'dfs_tope', b.tope === null || b.tope === '' ? null : num(b.tope, 0, 10000));
    if (b.multiplicador !== undefined) await guardarAjuste(c.env, 'dfs_multiplicador', num(b.multiplicador, 1, 100));
    if (b.multiplicadorByok !== undefined) await guardarAjuste(c.env, 'dfs_multiplicador_byok', num(b.multiplicadorByok, 0, 100));
  } catch (e) {
    return c.json({ error: (e as Error).message }, e instanceof DfsError ? (e.status as 400) : 500);
  }
  return c.json({ ok: true, cuenta: saldoVisible(await saldo(c.env), (await multiplicadores(c.env)).propio) });
});

// Search Console properties the service account can read (for the Settings dropdown).
/** The service account's email: each site owner adds it as a user in their own Search Console. */
const cuentaServicio = (c: Context<AppEnv>) => parseServiceAccount(c.env.GSC_SERVICE_ACCOUNT)?.client_email ?? null;
app.get('/api/gsc/properties', requireAuth, requireAdmin, async (c) => {
  try {
    return c.json({ configured: !!c.env.GSC_SERVICE_ACCOUNT, email: cuentaServicio(c), properties: await gscProperties(c.env, c.req.query('refresh') === '1') });
  } catch (e) {
    return c.json({ configured: true, email: cuentaServicio(c), properties: [], error: (e as Error).message });
  }
});

// Custom order of the websites list: the ids in the order to show them.
app.put('/api/sites/order', async (c) => {
  const { ids } = await c.req.json<{ ids?: unknown }>().catch(() => ({ ids: undefined }));
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string') || ids.length > 500) return c.json({ error: 'ids must be a list of site ids' }, 400);
  if (ids.length) {
    await c.env.DB.batch(ids.map((id, i) => c.env.DB.prepare('UPDATE sites SET position = ? WHERE id = ?').bind(i, id)));
  }
  return c.json({ ok: true });
});

app.post('/api/sites', async (c) => {
  const b = await c.req.json<Partial<Site>>().catch(() => ({}) as Partial<Site>);
  const domain = cleanDomain(b.domain ?? '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return c.json({ error: 'Enter a domain like example.com' }, 400);
  if (b.timezone && !validTimezone(b.timezone)) return c.json({ error: 'Unknown timezone' }, 400);
  const tz = b.timezone || 'UTC';
  const site: Site = {
    id: randomId(8),
    name: (b.name || domain).slice(0, 100),
    domain,
    timezone: tz,
    currency: (b.currency || 'USD').toUpperCase().slice(0, 3),
    api_key: 'ml_' + randomId(16),
    dodo_webhook_secret: null,
    stripe_webhook_secret: null,
    created_at: Date.now(),
  };
  await c.env.DB.prepare(
    'INSERT INTO sites (id, name, domain, timezone, currency, api_key, dodo_webhook_secret, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(site.id, site.name, site.domain, site.timezone, site.currency, site.api_key, null, site.created_at)
    .run();
  // Día 0: el cerebro de marketing nace con el sitio (vacío, su primer paso es la meta) o con el JSON del onboarding.
  const cerebro = (b as { cerebro?: unknown }).cerebro;
  if (cerebro && typeof cerebro === 'object') {
    try {
      await importar(c.env, site, cerebro, 'alta');
    } catch (e) {
      if (!(e instanceof CerebroError)) throw e;
      return c.json({ ...publicSite(site), cerebro_error: e.message });
    }
  }
  return c.json(publicSite(site));
});

app.get('/api/sites/:id', (c) => c.json(publicSite(c.get('site'), c.get('who'))));

app.patch('/api/sites/:id', async (c) => {
  const site = c.get('site');
  const b = await c.req.json<Partial<Site>>().catch(() => ({}) as Partial<Site>);
  const next = { ...site };
  if (typeof b.name === 'string' && b.name.trim()) next.name = b.name.trim().slice(0, 100);
  if (typeof b.domain === 'string') {
    const d = cleanDomain(b.domain);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return c.json({ error: 'Enter a domain like example.com' }, 400);
    next.domain = d;
  }
  if (typeof b.timezone === 'string') {
    if (!validTimezone(b.timezone)) return c.json({ error: 'Unknown timezone' }, 400);
    next.timezone = b.timezone;
  }
  if (typeof b.currency === 'string' && /^[A-Za-z]{3}$/.test(b.currency)) next.currency = b.currency.toUpperCase();
  if (typeof b.dodo_webhook_secret === 'string' && !b.dodo_webhook_secret.includes('•')) {
    next.dodo_webhook_secret = b.dodo_webhook_secret.trim() || null;
  }
  if (typeof b.stripe_webhook_secret === 'string' && !b.stripe_webhook_secret.includes('•')) {
    next.stripe_webhook_secret = b.stripe_webhook_secret.trim() || null;
  }
  if (typeof b.pinned === 'boolean' || typeof b.pinned === 'number') next.pinned = b.pinned ? 1 : 0;
  if (b.client_id === null || typeof b.client_id === 'string') {
    const cid = b.client_id || null;
    if (cid && !(await c.env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first())) return c.json({ error: 'client not found' }, 400);
    next.client_id = cid;
  }
  const gscChanged = typeof b.gsc_property === 'string' || b.gsc_property === null;
  if (gscChanged) next.gsc_property = (b.gsc_property ?? '').trim().slice(0, 300) || null;
  await c.env.DB.prepare(
    'UPDATE sites SET name = ?, domain = ?, timezone = ?, currency = ?, dodo_webhook_secret = ?, stripe_webhook_secret = ?, gsc_property = ?, pinned = ?, client_id = ? WHERE id = ?',
  )
    .bind(next.name, next.domain, next.timezone, next.currency, next.dodo_webhook_secret, next.stripe_webhook_secret, next.gsc_property ?? null, next.pinned ?? 0, next.client_id ?? null, site.id)
    .run();
  if (typeof b.seo_activo === 'boolean' || typeof b.seo_activo === 'number')
    await c.env.DB.prepare('UPDATE sites SET seo_activo = ? WHERE id = ?').bind(b.seo_activo ? 1 : 0, site.id).run();
  // AutoridadPro Starter (GRO-1199): its prompts and the post analysis in this site's connector.
  if (typeof b.starter_activo === 'boolean' || typeof b.starter_activo === 'number')
    await c.env.DB.prepare('UPDATE sites SET starter_activo = ? WHERE id = ?').bind(b.starter_activo ? 1 : 0, site.id).run();
  forgetSite(site.id);
  if (gscChanged && next.gsc_property !== site.gsc_property) {
    // New property: drop the old data so the next sync backfills from the right one.
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM gsc_daily WHERE site_id = ?').bind(site.id),
      c.env.DB.prepare('DELETE FROM seo_cache WHERE key LIKE ?').bind(`gsc:%:${site.id}%`),
    ]);
  }
  return c.json(publicSite(next));
});

app.post('/api/sites/:id/rotate-key', async (c) => {
  const key = 'ml_' + randomId(16);
  await c.env.DB.prepare('UPDATE sites SET api_key = ? WHERE id = ?').bind(key, c.get('site').id).run();
  return c.json({ api_key: key });
});

// Enciende o apaga el enlace público del panel. Apagar olvida el token: un enlace compartido antes deja de servir.
app.post('/api/sites/:id/share', requireAdmin, async (c) => {
  const b = await c.req.json<{ enabled?: boolean }>().catch(() => ({}) as { enabled?: boolean });
  const site = c.get('site');
  const token = b.enabled ? (site.share_token ?? newShareToken()) : null;
  await c.env.DB.prepare('UPDATE sites SET share_token = ? WHERE id = ?').bind(token, site.id).run();
  return c.json({ share_token: token });
});

// Solo el admin borra un sitio: un cliente no puede tirar sus datos por error.
app.delete('/api/sites/:id', requireAdmin, async (c) => {
  const id = c.get('site').id;
  await c.env.DB.batch(
    // Todo lo guardado del sitio, para que borrarlo elimine de verdad los datos de sus visitantes.
    TABLAS_DEL_SITIO.map((t) => c.env.DB.prepare(`DELETE FROM ${t} WHERE site_id = ?`).bind(id)).concat(
      c.env.DB.prepare('DELETE FROM seo_cache WHERE key LIKE ?').bind(`%:${id}%`),
      c.env.DB.prepare('DELETE FROM sites WHERE id = ?').bind(id),
    ),
  );
  forgetSite(id);
  return c.json({ ok: true });
});

app.get('/api/sites/:id/bots', botStats);

// ---------- Visibilidad en IA: ¿ChatGPT, Claude, Gemini y Perplexity te nombran? (GRO-1101)

app.get('/api/sites/:id/ia', iaEstado);
app.get('/api/sites/:id/ia/trafico', iaTrafico);
app.get('/api/sites/:id/ia/respuesta', iaRespuesta);
app.get('/api/sites/:id/ia/google', iaGoogle);
app.post('/api/sites/:id/ia/google', requireAdmin, bodyLimit({ maxSize: 5_000_000, onError: (c) => c.json({ error: 'El export pesa más de 5 MB' }, 413) }), iaGoogleImportar);
app.put('/api/sites/:id/ia/preguntas', requireAdmin, iaGuardarPreguntas);
app.post('/api/sites/:id/ia/revisar', requireAdmin, iaRevisar);
app.put('/api/sites/:id/ia/semanal', requireAdmin, iaSemanal);
app.get('/api/sites/:id/ia/citadas', iaCitadas);
app.put('/api/sites/:id/ia/citadas', requireAdmin, iaSeguirCitada);
app.post('/api/sites/:id/ia/citadas/revisar', requireAdmin, iaRevisarCitadas);

// ---------- manual attribution of payments with no visitor

app.get('/api/sites/:id/atribucion', async (c) =>
  c.json(await listaAtribucion(c.env.DB, c.get('site'), c.req.query('estado') ?? 'pendientes', Number(c.req.query('limit')) || 100)),
);
app.get('/api/sites/:id/atribucion/piezas', async (c) =>
  c.json(await piezasAntes(c.env.DB, c.get('site'), Number(c.req.query('antes')) || Date.now(), Number(c.req.query('dias')) || 120)),
);
// Sales of a chart bucket (?bucket=2026-11-17 with the dashboard's period) or of the whole period, with client LTV and source.
app.get('/api/sites/:id/ventas', async (c) => c.json(await ventas(makeCtx(c), c.req.query('bucket') || null)));
// Referrers: who brings business (all time), each with their code/link and private page.
app.get('/api/sites/:id/referidores', requireAdmin, async (c) => c.json({ dominio: c.get('site').domain, ranking: await ranking(c.env.DB, c.get('site')) }));
app.post('/api/sites/:id/referidores', requireAdmin, async (c) => {
  const b = await c.req.json<{ name?: string; code?: string }>().catch(() => ({}) as { name?: string; code?: string });
  const r = await crearReferidor(c.env.DB, c.get('site'), String(b.name ?? ''), b.code);
  return 'error' in r ? c.json({ error: r.error }, 400) : c.json(r.referidor);
});
app.patch('/api/sites/:id/referidores/:rid', requireAdmin, async (c) => {
  const b = await c.req.json<{ name?: string; code?: string }>().catch(() => ({}) as { name?: string; code?: string });
  const code = b.code !== undefined ? slug(b.code) : undefined;
  if (code === '') return c.json({ error: 'Clave vacía' }, 400);
  await c.env.DB.prepare('UPDATE referrers SET name = COALESCE(?, name), code = COALESCE(?, code) WHERE id = ? AND site_id = ?')
    .bind(b.name?.trim() || null, code ?? null, c.req.param('rid'), c.get('site').id)
    .run()
    .catch(() => null);
  return c.json({ ok: true });
});
app.delete('/api/sites/:id/referidores/:rid', requireAdmin, async (c) => {
  await c.env.DB.prepare('DELETE FROM referrers WHERE id = ? AND site_id = ?').bind(c.req.param('rid'), c.get('site').id).run();
  return c.json({ ok: true });
});
app.get('/api/sites/:id/atribucion/reporte', async (c) => c.json(await reporteAtribucion(makeCtx(c))));
app.put('/api/sites/:id/atribucion/:pid', async (c) => {
  const r = await guardarAtribucion(c.env.DB, c.get('site'), c.req.param('pid'), await c.req.json().catch(() => ({})));
  return 'error' in r ? c.json({ error: r.error }, r.status) : c.json(r);
});
app.delete('/api/sites/:id/atribucion/:pid', async (c) =>
  c.json(await borrarAtribucion(c.env.DB, c.get('site'), c.req.param('pid'), c.req.query('cliente'))),
);

// ---------- SEO: Search Console + Ahrefs Domain Rating

app.get('/api/sites/:id/seo', async (c) => {
  const site = c.get('site');
  const range = resolveRange(c.req.query(), site.timezone, site.created_at);
  const has = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM gsc_daily WHERE site_id = ?').bind(site.id).first<{ n: number }>();
  const drToday = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM domain_ratings WHERE site_id = ?').bind(site.id).first<{ n: number }>();
  // First visit: fetch now so the panel isn't empty. Afterwards refresh in the background.
  const sync = Promise.all([syncGsc(c.env, site), syncDr(c.env, site)]).catch(() => {});
  if (!has?.n || !drToday?.n) await sync;
  else c.executionCtx.waitUntil(sync);
  const r = await seoSummary(c.env, site, range);
  const dias = r.gsc.series;
  // Lo que se cambió y las actualizaciones de Google, como líneas sobre la gráfica.
  const anotaciones = dias.length ? await anotacionesDe(c.env, site, dias[0].date, dias[dias.length - 1].date).catch(() => []) : [];
  return c.json({ ...r, anotaciones });
});

app.get('/api/sites/:id/seo/semanas', seoSemanas);
app.get('/api/sites/:id/seo/paginas', seoPaginas);

app.get('/api/sites/:id/seo/top', async (c) => {
  const site = c.get('site');
  const dim = c.req.query('dim') === 'page' ? 'page' : 'query';
  return c.json(await gscTop(c.env, site, resolveRange(c.req.query(), site.timezone, site.created_at), dim, { agrupar: c.req.query('agrupar') !== '0' }));
});

app.get('/api/sites/:id/seo/redirects', async (c) => c.json(await listaRedirects(c.env.DB, c.get('site').id)));
app.post('/api/sites/:id/seo/redirects', requireAdmin, async (c) => {
  try {
    return c.json(await guardarDesdeCuerpo(c.env, c.get('site'), await c.req.json().catch(() => ({})), 'Gabriel'), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.delete('/api/sites/:id/seo/redirects', requireAdmin, async (c) => {
  const site = c.get('site');
  return (await borrarRedirect(c.env.DB, site.id, c.req.query('desde') ?? '', site.domain)) ? c.json({ ok: true }) : c.json({ error: 'No existe ese redirect' }, 404);
});

app.get('/api/sites/:id/seo/posiciones', async (c) => c.json({ ...(await posiciones(c.env, c.get('site'))), gasto: await gastoDelMes(c.env) }));

app.get('/api/sites/:id/seo/reportes', async (c) => c.json(await listarReportes(c.env, c.get('site').id)));
app.get('/api/sites/:id/seo/reportes/:rid', async (c) => {
  const r = await leerReporte(c.env, c.get('site').id, c.req.param('rid') ?? '');
  return r ? c.json(r) : c.json({ error: 'No existe ese reporte' }, 404);
});
app.get('/api/sites/:id/seo/reportes/:rid/articulos', async (c) => {
  try {
    const a = await articulosDelPlan(c.env, c.get('site').id, c.req.param('rid') ?? '');
    return a ? c.json(a) : c.json({ error: 'No existe ese reporte' }, 404);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.get('/api/sites/:id/flujos', async (c) => c.json(await catalogo(c.env, c.get('site'))));
app.post('/api/sites/:id/flujos/:fid/correr', requireAdmin, async (c) => {
  try {
    return c.json(await correr(c.env, c.get('site'), c.req.param('fid') ?? '', 'dashboard'), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});
app.get('/api/sites/:id/seo/por-aprobar', async (c) => c.json(await porAprobar(c.env, c.get('site').id, true)));
app.get('/api/sites/:id/seo/reportes/:rid/articulos/:n/imagenes/:nombre', async (c) => {
  const img = await leerImagen(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), c.req.param('nombre') ?? '');
  return img ? new Response(img.bytes, { headers: { 'Content-Type': img.tipo, 'Cache-Control': 'private, max-age=300' } }) : c.json({ error: 'No existe esa imagen' }, 404);
});
app.get('/api/sites/:id/seo/reportes/:rid/articulos/:n', async (c) => {
  const a = await leerArticulo(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n'))).catch(() => null);
  return a ? c.json(a) : c.json({ error: 'No existe ese artículo' }, 404);
});
// Gabriel comments a draft; with "estado" the same call asks for changes or approves.
app.post('/api/sites/:id/seo/reportes/:rid/articulos/:n/comentarios', requireAdmin, async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const site = c.get('site');
    const rid = c.req.param('rid') ?? '';
    const n = Number(c.req.param('n'));
    if (body.estado && body.estado !== 'cambios' && body.estado !== 'aprobado') throw new Error('Con un comentario solo se puede pedir cambios o aprobar');
    if (body.estado === 'cambios' && !(typeof body.texto === 'string' && body.texto.trim())) throw new Error('Di qué cambiar');
    if (body.estado) await marcarArticulo(c.env, site.id, rid, n, { estado: body.estado }, 'admin', 'Gabriel');
    if (typeof body.texto === 'string' && body.texto.trim()) await comentar(c.env, site.id, rid, n, body.texto, 'Gabriel');
    return c.json(await leerArticulo(c.env, site.id, rid, n));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
});
app.post('/api/sites/:id/seo/reportes/:rid/articulos/:n', requireAdmin, async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    return c.json(await marcarArticulo(c.env, c.get('site').id, c.req.param('rid') ?? '', Number(c.req.param('n')), body, 'admin', 'Gabriel'));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409);
  }
});
app.delete('/api/sites/:id/seo/reportes/:rid', requireAdmin, async (c) =>
  (await borrarReporte(c.env, c.get('site').id, c.req.param('rid') ?? '')) ? c.json({ ok: true }) : c.json({ error: 'No existe ese reporte' }, 404),
);

app.post('/api/sites/:id/seo/sync', async (c) => {
  const site = c.get('site');
  const [gsc] = await Promise.all([syncGsc(c.env, site, true), syncDr(c.env, site, true).catch(() => {})]);
  return c.json({ ok: !gsc.error, gsc });
});

// ---------- stats

app.get('/api/sites/:id/guardian404', g404Lista);
app.get('/api/sites/:id/cerebro', cerebroResumen);
app.put('/api/sites/:id/guardian404/umbral', requireAdmin, g404GuardarUmbral);
app.get('/api/sites/:id/overview', async (c) => c.json(await overview(makeCtx(c))));

app.get('/api/sites/:id/breakdown', async (c) => {
  try {
    return c.json(await breakdown(makeCtx(c), c.req.query('dim') ?? 'source', Number(c.req.query('limit')) || 100));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

app.post('/api/sites/:id/rematch', async (c) => c.json(await rematchPayments(c.env.DB, c.get('site'))));
app.get('/api/sites/:id/cambios', async (c) => c.json(await cambios(makeCtx(c))));
app.get('/api/sites/:id/realtime', async (c) => c.json(await realtime(c.env.DB, c.get('site'))));
app.get('/api/sites/:id/customers', async (c) => c.json(await customers(makeCtx(c))));
app.get('/api/sites/:id/visitors', async (c) => c.json(await visitors(makeCtx(c))));
app.get('/api/sites/:id/visitors/:vid', async (c) =>
  c.json(await visitorProfile(c.env.DB, c.get('site'), c.req.param('vid'))),
);

app.get('/api/sites/:id/funnels', async (c) => {
  const res = await c.env.DB.prepare('SELECT * FROM funnels WHERE site_id = ? ORDER BY created_at').bind(c.get('site').id).all();
  return c.json(res.results.map((f: any) => ({ ...f, steps: JSON.parse(f.steps) })));
});

app.post('/api/sites/:id/funnels', async (c) => {
  const f = cleanFunnel(await c.req.json().catch(() => ({})));
  if (!f) return c.json({ error: 'A funnel needs a name and at least 2 steps' }, 400);
  const id = randomId(8);
  await c.env.DB.prepare('INSERT INTO funnels (id, site_id, name, steps, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, c.get('site').id, f.name, JSON.stringify(f.steps), Date.now())
    .run();
  return c.json({ id, ...f });
});

// Edit in place: same id, same created_at, so the funnel keeps its spot and its link.
app.put('/api/sites/:id/funnels/:fid', async (c) => {
  const f = cleanFunnel(await c.req.json().catch(() => ({})));
  if (!f) return c.json({ error: 'A funnel needs a name and at least 2 steps' }, 400);
  const id = c.req.param('fid');
  const res = await c.env.DB.prepare('UPDATE funnels SET name = ?, steps = ? WHERE id = ? AND site_id = ?')
    .bind(f.name, JSON.stringify(f.steps), id, c.get('site').id)
    .run();
  if (!res.meta.changes) return c.json({ error: 'funnel not found' }, 404);
  return c.json({ id, ...f });
});

app.delete('/api/sites/:id/funnels/:fid', async (c) => {
  await c.env.DB.prepare('DELETE FROM funnels WHERE id = ? AND site_id = ?').bind(c.req.param('fid'), c.get('site').id).run();
  return c.json({ ok: true });
});

app.get('/api/sites/:id/funnels/:fid/stats', async (c) => {
  const f = await c.env.DB.prepare('SELECT * FROM funnels WHERE id = ? AND site_id = ?')
    .bind(c.req.param('fid'), c.get('site').id)
    .first<{ steps: string }>();
  if (!f) return c.json({ error: 'funnel not found' }, 404);
  return c.json(await funnel(makeCtx(c), JSON.parse(f.steps)));
});

app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

// La home: el dashboard si ya entraste; si no, la página pública de Timón (public/inicio/).
// El login vive en /entrar/ (cualquier ruta del dashboard sin sesión muestra el login).
app.get('/', async (c) => {
  const res = (await whoIsLoggedIn(c))
    ? await c.env.ASSETS.fetch(c.req.raw)
    : await c.env.ASSETS.fetch(new Request(new URL('/inicio/', c.req.url), { headers: c.req.raw.headers }));
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'private, no-cache');
  out.headers.set('Vary', 'Cookie');
  return out;
});

// Everything else is the dashboard (static files).
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

// Los errores inesperados responden en JSON para que el panel diga qué pasó. El común en el plan gratis es el
// límite diario de lecturas de D1: toda consulta falla hasta que se reinicia a las 00:00 UTC (18:00 en CDMX).
// Idea portada de surendrapandar/minilytics (MIT), commit 47de5fb.
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  if (/daily row (read|write) limit/i.test(err.message)) {
    return c.json({ error: 'La base de datos llegó al límite diario gratis de Cloudflare. Se reinicia a las 00:00 UTC (18:00 en CDMX) o con el plan Workers Paid.' }, 503);
  }
  return c.json({ error: 'Algo salió mal. Intenta de nuevo en un momento.' }, 500);
});

export default {
  fetch: app.fetch,
  // Daily (see "triggers" in wrangler.jsonc): Search Console + Domain Rating for every site.
  async scheduled(_controller: ScheduledController, env: AppEnv['Bindings'], ctx: ExecutionContext) {
    ctx.waitUntil(syncAll(env));
    // Every day: collect what DataForSEO finished in its standard queue (free).
    ctx.waitUntil(recogerTodo(env));
    // Mondays: weekly Google positions (DataForSEO, cached 7 days so each search is paid once a week).
    if (new Date().getUTCDay() === 1) ctx.waitUntil(syncRankingsAll(env));
    // Mondays: weekly AI-visibility run, only for sites an admin gave a weekly cap (off by default, spends nothing).
    if (new Date().getUTCDay() === 1) ctx.waitUntil(revisarSemana(env).catch(() => null));
    // Every day: Google's URL inspection for one site's batch (top pages + pages changed), so each site is checked weekly.
    ctx.waitUntil(revisarIndexacionDelDia(env).catch(() => null));
  },
} satisfies ExportedHandler<AppEnv['Bindings']>;
