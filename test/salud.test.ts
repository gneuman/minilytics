import { afterEach, describe, expect, it, vi } from 'vitest';
import { encontrarProblemas, enlacesInternos, escogerPaginas, leerBacklinks, leerLighthouse, leerPagina, leerSitemap, reporteSalud } from '../src/worker/lib/salud';
import { validarReporte } from '../src/worker/reportes';
import { catalogo, correr } from '../src/worker/flujos';
import { moverCreditos, saldoCreditos } from '../src/worker/creditos';
import { d1 } from './d1';

describe('salud: leer el sitio', () => {
  it('lee las URLs de un sitemap y reconoce un índice', () => {
    const xml = '<urlset><url><loc>https://a.com/</loc></url><url><loc> https://a.com/b?x=1&amp;y=2 </loc></url><url><loc>https://a.com/</loc></url></urlset>';
    expect(leerSitemap(xml)).toEqual({ indice: false, urls: ['https://a.com/', 'https://a.com/b?x=1&y=2'] });
    expect(leerSitemap('<sitemapindex><sitemap><loc><![CDATA[https://a.com/s1.xml]]></loc></sitemap></sitemapindex>')).toEqual({ indice: true, urls: ['https://a.com/s1.xml'] });
  });

  it('se queda con las páginas del propio dominio, la portada primero y sin pasar del máximo', () => {
    const urls = ['https://www.a.com/blog/largo/', 'https://otro.com/x', 'https://a.com/', 'https://a.com/b#ancla', 'no es url'];
    expect(escogerPaginas(urls, 'a.com')).toEqual(['https://a.com/', 'https://a.com/b', 'https://www.a.com/blog/largo/']);
    expect(escogerPaginas(urls, 'a.com', 2)).toHaveLength(2);
  });

  it('saca los enlaces de la portada cuando no hay sitemap', () => {
    expect(enlacesInternos('<a href="/x">x</a><a class="b" href=\'https://a.com/y#z\'>y</a><a href="mailto:x@a.com">m</a>', 'https://a.com/')).toEqual(['https://a.com/x', 'https://a.com/y']);
  });

  it('lee título, descripción, H1, noindex y canonical', () => {
    const html = '<title> Hola &amp; adiós </title><meta content="Desc" name="description"><meta name="robots" content="noindex,follow"><link rel="canonical" href="https://a.com/"><h1>a</h1><h1 class="x">b</h1>';
    expect(leerPagina(html)).toEqual({ titulo: 'Hola & adiós', descripcion: 'Desc', h1: 2, noindex: true, canonical: 'https://a.com/' });
    expect(leerPagina('<p>nada</p>')).toEqual({ titulo: null, descripcion: null, h1: 0, noindex: false, canonical: null });
  });
});

describe('salud: problemas', () => {
  const ok = (titulo: string | null, extra: Partial<ReturnType<typeof leerPagina>> = {}) => ({ titulo, descripcion: 'd', h1: 1, noindex: false, canonical: null, ...extra });

  it('encuentra rotas, redirecciones, títulos repetidos o largos, sin H1 y noindex, de lo más grave a lo menos', () => {
    const p = encontrarProblemas([
      { url: 'https://a.com/', estado: 200, lectura: ok('Inicio') },
      { url: 'https://a.com/x', estado: 404 },
      { url: 'https://a.com/y', estado: 301, destino: 'https://a.com/z' },
      { url: 'https://a.com/1', estado: 200, lectura: ok('Repetido', { h1: 0 }) },
      { url: 'https://a.com/2', estado: 200, lectura: ok('Repetido', { noindex: true }) },
      { url: 'https://a.com/3', estado: 200, lectura: ok('x'.repeat(70), { descripcion: null }) },
      { url: 'https://a.com/4', estado: 0 },
    ]);
    expect(p.map((x) => x.tipo)).toEqual(['rota', 'no_responde', 'noindex', 'titulo_repetido', 'titulo_repetido', 'sin_h1', 'sin_descripcion', 'titulo_largo', 'redirige']);
    expect(p.find((x) => x.tipo === 'redirige')?.detalle).toBe('→ https://a.com/z');
  });

  it('una página sana no tiene problemas', () => {
    expect(encontrarProblemas([{ url: 'https://a.com/', estado: 200, lectura: ok('Inicio') }])).toEqual([]);
  });
});

describe('salud: DataForSEO', () => {
  it('lee Lighthouse en puntaje 0-100, LCP en segundos y CLS; lo que falta queda en null', () => {
    const r = { categories: { performance: { score: 0.734 } }, audits: { 'largest-contentful-paint': { numericValue: 3150 }, 'cumulative-layout-shift': { numericValue: 0.04567 } } };
    expect(leerLighthouse(r, 'https://a.com/')).toEqual({ url: 'https://a.com/', puntaje: 73, lcp: 3.2, cls: 0.046 });
    expect(leerLighthouse({}, 'u')).toEqual({ url: 'u', puntaje: null, lcp: null, cls: null });
  });

  it('lee el resumen de backlinks', () => {
    expect(leerBacklinks({ referring_domains: 40, backlinks: 900, broken_backlinks: 3, rank: 21 })).toEqual({ dominios: 40, enlaces: 900, rotos: 3, rank: 21 });
  });
});

describe('salud: reporte', () => {
  const base = {
    hoy: '2026-12-02',
    mesNombre: 'diciembre 2026',
    dominio: 'a.com',
    origen: 'sitemap' as const,
    velocidad: [{ url: 'https://a.com/', puntaje: 40, lcp: 4.1, cls: 0.2 }],
    velocidadError: null,
    backlinks: { dominios: 42, enlaces: 910, rotos: 3, rank: 20 },
    backlinksAntes: { dominios: 40, enlaces: 900, rotos: 1, rank: 19 },
    backlinksError: null,
    costoUsd: 0.035,
  };

  it('arma un reporte válido que compara backlinks con el mes anterior y agrupa los problemas por tipo', () => {
    const r = validarReporte(
      reporteSalud({
        ...base,
        paginas: [
          { url: 'https://a.com/', estado: 200, lectura: { titulo: 'Inicio', descripcion: 'd', h1: 1, noindex: false, canonical: null } },
          { url: 'https://a.com/x', estado: 404 },
          { url: 'https://a.com/y', estado: 500 },
        ],
      }) as unknown as Record<string, unknown>,
    );
    expect(r).toMatchObject({ tipo: 'salud', titulo: 'Salud del sitio de diciembre 2026' });
    expect(r.resumen).toMatch(/3 páginas revisadas: 2 problemas graves/);
    expect(r.resumen).toMatch(/1 de 1 páginas clave lentas/);
    const cifras = r.bloques.find((b) => b.tipo === 'cifras')!;
    expect(cifras.items.find((i: any) => i.etiqueta === 'Sitios que te enlazan')).toMatchObject({ valor: '42', detalle: '+2 vs mes anterior', tono: 'bien' });
    const tabla = r.bloques.find((b) => b.titulo?.startsWith('Qué arreglar'))!;
    expect(tabla.filas).toEqual([['Página rota', 2, '/x (Responde 404), /y (Responde 500)', 'Arréglala o redirígela a la página que la reemplaza']]);
  });

  it('sin velocidad ni backlinks dice por qué, no inventa números', () => {
    const r = validarReporte(
      reporteSalud({ ...base, paginas: [], velocidad: [], velocidadError: 'DataForSEO no está configurado', backlinks: null, backlinksAntes: null, backlinksError: 'Access denied' }) as unknown as Record<string, unknown>,
    );
    const textos = r.bloques.filter((b) => b.tipo === 'texto').map((b) => b.texto);
    expect(textos).toContain('No se midió: DataForSEO no está configurado');
    expect(textos).toContain('No se pudo leer: Access denied');
    expect(r.bloques[0].items[3]).toMatchObject({ valor: '—' });
  });
});

describe('salud contra la base', () => {
  afterEach(() => vi.unstubAllGlobals());

  const site = { id: 's', name: 'S', domain: 's.com', timezone: 'UTC', currency: 'USD', api_key: 'ml_s', dodo_webhook_secret: null, stripe_webhook_secret: null, created_at: 0 };
  async function env(cliente = false) {
    const e = { DB: d1(), SESSION_SECRET: 'secreto-de-prueba', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' } as any;
    await e.DB.prepare(`INSERT INTO sites (id, name, domain, api_key, timezone, currency, created_at${cliente ? ', client_id' : ''}) VALUES ('s', 'S', 's.com', 'ml_s', 'UTC', 'USD', 0${cliente ? ", 'c1'" : ''})`).run();
    if (cliente) await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0)").run();
    return e;
  }
  const html = (t: string) => new Response(`<title>${t}</title><meta name="description" content="d"><h1>x</h1>`, { headers: { 'content-type': 'text/html' } });
  function sitioFalso() {
    const llamadas: string[] = [];
    vi.stubGlobal('fetch', async (u: string | URL | Request) => {
      const url = String(u instanceof Request ? u.url : u);
      llamadas.push(url);
      if (url.endsWith('/sitemap.xml')) return new Response('<urlset><url><loc>https://s.com/</loc></url><url><loc>https://s.com/a</loc></url><url><loc>https://s.com/rota</loc></url></urlset>', { headers: { 'content-type': 'application/xml' } });
      if (url === 'https://s.com/rota') return new Response('no', { status: 404 });
      if (url.startsWith('https://s.com/')) return html(url.endsWith('/a') ? 'A' : 'Inicio');
      if (url.includes('lighthouse')) return Response.json({ status_code: 20000, cost: 0.005, tasks: [{ status_code: 20000, cost: 0.005, result: [{ categories: { performance: { score: 0.9 } }, audits: {} }] }] });
      if (url.includes('backlinks/summary')) return Response.json({ status_code: 20000, cost: 0.02, tasks: [{ status_code: 20000, cost: 0.02, result: [{ referring_domains: 5, backlinks: 50, broken_backlinks: 0, rank: 10 }] }] });
      throw new Error('fetch inesperado: ' + url);
    });
    return llamadas;
  }

  it('rastrea, mide, guarda uno por mes y aparece en el catálogo', async () => {
    const e = await env();
    const llamadas = sitioFalso();
    const r = await correr(e, site, 'salud_mes', 'test');
    expect(r).toMatchObject({ tipo: 'salud', yaExistia: false });
    expect(r.resumen).toMatch(/3 páginas revisadas: 1 problemas graves/);
    expect(llamadas.filter((u) => u.includes('lighthouse'))).toHaveLength(2); // solo las páginas que respondieron 200
    expect(await correr(e, site, 'salud_mes', 'test')).toMatchObject({ id: r.id, yaExistia: true });
    const c = await catalogo(e, site);
    expect(c.flujos.find((x) => x.id === 'salud_mes')).toMatchObject({ hecho: true, ultimo: { id: r.id } });
  });

  it('a un cliente sin créditos se le niega antes de gastar; con créditos se le cobra el costo × 5', async () => {
    const e = await env(true);
    const llamadas = sitioFalso();
    const sitioCliente = { ...site, client_id: 'c1' };
    await expect(correr(e, sitioCliente, 'salud_mes', 'test')).rejects.toThrow(/Faltan créditos/);
    expect(llamadas).toHaveLength(0);
    await moverCreditos(e, 'c1', 5, 'Recarga');
    await correr(e, sitioCliente, 'salud_mes', 'test');
    // 2 Lighthouse (0.005) + backlinks (0.02) = 0.03 × 5 = 0.15
    expect(await saldoCreditos(e, 'c1')).toBeCloseTo(4.85, 2);
  });
});
