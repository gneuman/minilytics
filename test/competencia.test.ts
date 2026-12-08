import { afterEach, describe, expect, it, vi } from 'vitest';
import { escogerCompetidores, huecos, leerRankeos, reporteCompetencia, ventajas, MAXIMO_COMPETENCIA_USD, type Rankeo } from '../src/worker/lib/competencia';
import { validarReporte } from '../src/worker/reportes';
import { catalogo, correr } from '../src/worker/flujos';
import { moverCreditos, saldoCreditos } from '../src/worker/creditos';
import { d1 } from './d1';

const rk = (keyword: string, posicion: number, volumen: number | null = 100, dificultad: number | null = 20): Rankeo => ({ keyword, posicion, volumen, dificultad, url: '/' + keyword.replace(/ /g, '-') });

describe('competencia: leer DataForSEO', () => {
  it('escoge los 3 competidores con más búsquedas en común, sin plataformas ni el propio sitio', () => {
    const r = {
      items: [
        { domain: 'www.youtube.com', intersections: 900 },
        { domain: 'www.a.com', intersections: 800 },
        { domain: 'B.com', intersections: 50 },
        { domain: 'es.wikipedia.org', intersections: 700 },
        { domain: 'c.com', intersections: 120 },
        { domain: 'd.com', intersections: 0 },
        { domain: 'e.com', intersections: 70 },
        { domain: 'f.com', intersections: 10 },
      ],
    };
    expect(escogerCompetidores(r, 'a.com')).toEqual([
      { dominio: 'c.com', enComun: 120 },
      { dominio: 'e.com', enComun: 70 },
      { dominio: 'b.com', enComun: 50 },
    ]);
    expect(escogerCompetidores(null, 'a.com')).toEqual([]);
  });

  it('lee las búsquedas donde sale un dominio; lo que falta queda en null', () => {
    const r = {
      items: [
        { keyword_data: { keyword: ' Curso SEO ', keyword_info: { search_volume: 1300 }, keyword_properties: { keyword_difficulty: 22 } }, ranked_serp_element: { serp_item: { rank_group: 4, relative_url: '/curso' } } },
        { keyword_data: { keyword: 'sin volumen' }, ranked_serp_element: { serp_item: { rank_group: 12, url: 'https://a.com/x' } } },
        { keyword_data: { keyword: 'sin posición' } },
      ],
    };
    expect(leerRankeos(r)).toEqual([
      { keyword: 'curso seo', posicion: 4, volumen: 1300, dificultad: 22, url: '/curso' },
      { keyword: 'sin volumen', posicion: 12, volumen: null, dificultad: null, url: 'https://a.com/x' },
    ]);
  });
});

describe('competencia: huecos y ventajas', () => {
  const propias = [rk('mia top', 3), rk('mia lejos', 35), rk('mia cerca', 15)];
  const comps = [
    { dominio: 'b.com', rankeos: [rk('compartida', 5, 500), rk('mia lejos', 8, 200), rk('mia cerca', 2), rk('solo b', 30), rk('mia top', 6)] },
    { dominio: 'c.com', rankeos: [rk('compartida', 2, 500), rk('grande', 9, 5000), rk('mia top', 1)] },
  ];

  it('un hueco es top 10 de un competidor y el sitio fuera del top 20; las compartidas van primero', () => {
    const h = huecos(propias, comps);
    expect(h.map((x) => x.keyword)).toEqual(['compartida', 'grande', 'mia lejos']);
    expect(h[0]).toMatchObject({ quien: 'c.com', posicion: 2, cuantos: 2, tuPosicion: null });
    expect(h[2]).toMatchObject({ tuPosicion: 35 });
  });

  it('una ventaja es top 10 del sitio y arriba de todos los competidores', () => {
    expect(ventajas([rk('gano', 2), rk('pierdo', 3), rk('fuera', 15)], [{ dominio: 'b.com', rankeos: [rk('gano', 4), rk('pierdo', 1)] }]).map((r) => r.keyword)).toEqual(['gano']);
  });

  it('arma un reporte válido, con las 3 fáciles para empezar, sin dólares', () => {
    const h = huecos(propias, comps);
    const r = validarReporte(
      reporteCompetencia({
        hoy: '2026-12-02',
        mesNombre: 'diciembre 2026',
        dominio: 'a.com',
        competidores: [
          { dominio: 'b.com', enComun: 40, palabras: 5, top10: 4 },
          { dominio: 'c.com', enComun: 30, palabras: 3, top10: 3 },
        ],
        propias,
        huecos: h,
        ventajas: ventajas(propias, comps),
      }) as unknown as Record<string, unknown>,
    );
    expect(r).toMatchObject({ tipo: 'competencia', titulo: 'Competencia de diciembre 2026' });
    expect(r.resumen).toBe('Contra b.com, c.com: te faltan 3 búsquedas donde ellos salen en el top 10; les ganas en 0.');
    expect(r.bloques.find((b) => b.tipo === 'pasos')?.items).toHaveLength(3);
    expect(JSON.stringify(r)).not.toMatch(/USD|\$|costo/i);
  });

  it('sin huecos lo dice, no inventa', () => {
    const r = reporteCompetencia({ hoy: '2026-12-02', mesNombre: 'diciembre 2026', dominio: 'a.com', competidores: [], propias: [], huecos: [], ventajas: [] });
    expect(r.resumen).toMatch(/no encontró competidores/);
    expect(r.bloques.some((b) => b.tipo === 'texto' && b.tono === 'bien')).toBe(true);
  });
});

describe('competencia contra la base', () => {
  afterEach(() => vi.unstubAllGlobals());

  const site = { id: 's', name: 'S', domain: 'www.s.com', timezone: 'UTC', currency: 'USD', api_key: 'ml_s', dodo_webhook_secret: null, stripe_webhook_secret: null, created_at: 0 };
  async function env(cliente = false) {
    const e = { DB: d1(), SESSION_SECRET: 'secreto-de-prueba', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' } as any;
    await e.DB.prepare(`INSERT INTO sites (id, name, domain, api_key, timezone, currency, created_at${cliente ? ', client_id' : ''}) VALUES ('s', 'S', 'www.s.com', 'ml_s', 'UTC', 'USD', 0${cliente ? ", 'c1'" : ''})`).run();
    if (cliente) await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0)").run();
    return e;
  }
  const item = (keyword: string, rank: number, vol: number) => ({ keyword_data: { keyword, keyword_info: { search_volume: vol }, keyword_properties: { keyword_difficulty: 10 } }, ranked_serp_element: { serp_item: { rank_group: rank, relative_url: '/' } } });
  const ok = (cost: number, result: unknown) => Response.json({ status_code: 20000, cost, tasks: [{ status_code: 20000, cost, result: [result] }] });
  function dataforseoFalso() {
    const cuerpos: any[] = [];
    vi.stubGlobal('fetch', async (u: string | URL | Request, init?: RequestInit) => {
      const url = String(u instanceof Request ? u.url : u);
      const task = JSON.parse(String(init?.body ?? '[{}]'))[0];
      cuerpos.push({ url, task });
      if (url.includes('competitors_domain')) return ok(0.01, { items: [{ domain: 's.com', intersections: 999 }, { domain: 'b.com', intersections: 30 }, { domain: 'youtube.com', intersections: 500 }] });
      if (url.includes('ranked_keywords')) return ok(0.02, { items: task.target === 's.com' ? [item('mia', 3, 100)] : [item('hueco', 4, 900), item('mia', 8, 100)] });
      throw new Error('fetch inesperado: ' + url);
    });
    return cuerpos;
  }

  it('pide competidores y búsquedas en México, guarda uno por mes y aparece en el catálogo', async () => {
    const e = await env();
    const cuerpos = dataforseoFalso();
    const r = await correr(e, site, 'competencia_mes', 'test');
    expect(r).toMatchObject({ tipo: 'competencia', yaExistia: false });
    expect(r.resumen).toMatch(/Contra b\.com: te faltan 1 búsquedas/);
    expect(cuerpos.map((c) => c.task.target)).toEqual(['s.com', 's.com', 'b.com']);
    expect(cuerpos.every((c) => c.task.location_code === 2484 && c.task.language_code === 'es')).toBe(true);
    expect(await correr(e, site, 'competencia_mes', 'test')).toMatchObject({ id: r.id, yaExistia: true });
    expect(cuerpos).toHaveLength(3);
    const c = await catalogo(e, site);
    expect(c.flujos.find((x) => x.id === 'competencia_mes')).toMatchObject({ hecho: true, ultimo: { id: r.id }, costo: 'Usa créditos' });
  });

  it('a un cliente sin créditos se le niega antes de gastar; con créditos se le cobra lo gastado × 5', async () => {
    const e = await env(true);
    const cuerpos = dataforseoFalso();
    const sitioCliente = { ...site, client_id: 'c1' };
    await expect(correr(e, sitioCliente, 'competencia_mes', 'test')).rejects.toThrow(/Faltan créditos/);
    expect(cuerpos).toHaveLength(0);
    await moverCreditos(e, 'c1', 5, 'Recarga');
    await correr(e, sitioCliente, 'competencia_mes', 'test');
    // competidores 0.01 + 2 × búsquedas 0.02 = 0.05 × 5 = 0.25
    expect(await saldoCreditos(e, 'c1')).toBeCloseTo(4.75, 2);
  });

  it('el tope de una corrida cubre el peor caso: 5 tareas y todas las filas', () => {
    expect(MAXIMO_COMPETENCIA_USD).toBeCloseTo(0.158, 3);
  });
});
