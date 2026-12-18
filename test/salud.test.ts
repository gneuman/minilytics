import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHEQUEOS, PROBLEMAS, canonicalDeCabecera, destinosPorRevisar, encontrarProblemas, enlacesInternos, escogerPaginas, leerBacklinks, leerLighthouse, leerPagina, leerSitemap, reporteSalud, textoVisible, type Lectura } from '../src/worker/lib/salud';
import { leerReporte, validarReporte } from '../src/worker/reportes';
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
    expect(leerPagina(html)).toMatchObject({ titulo: 'Hola & adiós', descripcion: 'Desc', h1: 2, noindex: true, canonical: 'https://a.com/', canonicales: ['https://a.com/'] });
    expect(leerPagina('<p>nada</p>')).toMatchObject({ titulo: null, descripcion: null, h1: 0, noindex: false, canonical: null, canonicales: [], palabras: 1 });
  });

  it('cuenta palabras sin menús ni scripts, imágenes sin alt, enlaces y saltos de encabezado', () => {
    const html = `<head><title>T</title></head><nav>Menú uno dos tres</nav><h1>Hola</h1><h2>Sub</h2><h4>Salto</h4><p>uno dos, tres.</p>
      <script>var x = "no cuenta";</script><img src="a.png"><img src="b.png" alt=""><img alt="c" src="c.png">
      <a href="/x">x</a><a href="https://otro.com/">o</a><a href="mailto:a@a.com">m</a><link rel="canonical" href="/x"><link rel="canonical" href="/y">`;
    const l = leerPagina(html, 'https://a.com/p');
    expect(l).toMatchObject({ palabras: 9, imagenes: 3, imagenesSinAlt: 1, enlaces: 2, internos: ['https://a.com/x'], saltoEncabezado: 'H2 → H4', canonicales: ['https://a.com/x', 'https://a.com/y'] });
    expect(textoVisible(html)).not.toMatch(/Menú|no cuenta/);
    expect(leerPagina('<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2>').saltoEncabezado).toBeNull();
    // Same text, same fingerprint; another text, another.
    expect(leerPagina('<p>Hola   mundo</p>').huella).toBe(leerPagina('<div>hola mundo</div>').huella);
    expect(leerPagina('<p>Hola</p>').huella).not.toBe(leerPagina('<p>Adiós</p>').huella);
  });

  it('lee el canonical de la cabecera Link', () => {
    expect(canonicalDeCabecera('<https://a.com/x.pdf>; rel="alternate", </x/>; rel="canonical"', 'https://a.com/x.pdf')).toBe('https://a.com/x/');
    expect(canonicalDeCabecera('<https://a.com/>; rel=preload', 'https://a.com/')).toBeNull();
    expect(canonicalDeCabecera(null, 'https://a.com/')).toBeNull();
  });
});

describe('salud: problemas', () => {
  const DESC = 'Una descripción de ejemplo con el largo justo para que Google la muestre completa debajo del título.';
  const ok = (titulo: string | null, extra: Partial<Lectura> = {}): Lectura => ({
    titulo,
    descripcion: DESC + ' ' + titulo,
    h1: 1,
    noindex: false,
    canonical: null,
    canonicales: [],
    palabras: 400,
    huella: 'h-' + titulo,
    imagenes: 2,
    imagenesSinAlt: 0,
    enlaces: 10,
    internos: [],
    saltoEncabezado: null,
    ...extra,
  });
  const tipos = (p: { tipo: string }[]) => p.map((x) => x.tipo);

  it('encuentra rotas, redirecciones, títulos repetidos o largos, sin H1 y noindex, de lo más grave a lo menos', () => {
    const p = encontrarProblemas([
      { url: 'https://a.com/', estado: 200, lectura: ok('Inicio de la tienda') },
      { url: 'https://a.com/x', estado: 404 },
      { url: 'https://a.com/y', estado: 301, destino: 'https://a.com/z' },
      { url: 'https://a.com/1', estado: 200, lectura: ok('Título repetido aquí', { h1: 0 }) },
      { url: 'https://a.com/2', estado: 200, lectura: ok('Título repetido aquí', { noindex: true, huella: 'otra', descripcion: DESC + ' otra' }) },
      { url: 'https://a.com/3', estado: 200, lectura: ok('x'.repeat(70), { descripcion: null }) },
      { url: 'https://a.com/4', estado: 0 },
    ]);
    expect(tipos(p)).toEqual(['rota', 'no_responde', 'noindex', 'titulo_repetido', 'titulo_repetido', 'sin_h1', 'sin_descripcion', 'titulo_largo', 'redirige']);
    expect(p.find((x) => x.tipo === 'redirige')?.detalle).toBe('→ https://a.com/z');
  });

  it('una página sana no tiene problemas', () => {
    expect(encontrarProblemas([{ url: 'https://a.com/', estado: 200, ms: 300, lectura: ok('Inicio de la tienda') }])).toEqual([]);
  });

  it('separa error del servidor, bloqueo y 404', () => {
    const p = encontrarProblemas([
      { url: 'https://a.com/a', estado: 503 },
      { url: 'https://a.com/b', estado: 403 },
      { url: 'https://a.com/c', estado: 410 },
    ]);
    expect(tipos(p)).toEqual(['rota', 'error_servidor', 'bloqueada']);
  });

  it('cadenas y círculos de redirecciones, y adónde terminan', () => {
    const p = encontrarProblemas([
      { url: 'https://a.com/c', estado: 301, destino: 'https://a.com/d', saltos: ['https://a.com/d', 'https://a.com/e', 'https://a.com/f'], estadoFinal: 404 },
      { url: 'https://a.com/l', estado: 302, destino: 'https://a.com/m', saltos: ['https://a.com/m', 'https://a.com/l'], bucle: true },
      { url: 'https://a.com/r', estado: 301, destino: 'https://a.com/s', saltos: ['https://a.com/s'], estadoFinal: 200 },
    ]);
    expect(p).toEqual([
      { tipo: 'bucle_redirecciones', url: 'https://a.com/l', detalle: '/l → /m → /l' },
      { tipo: 'cadena_redirecciones', url: 'https://a.com/c', detalle: '3 saltos hasta /f, termina en 404' },
      { tipo: 'redirige', url: 'https://a.com/r', detalle: '→ https://a.com/s' },
    ]);
  });

  it('enlaces internos a páginas rotas, rastreadas o revisadas aparte; un 403 o lo no revisado no cuenta', () => {
    const p = encontrarProblemas(
      [
        { url: 'https://a.com/', estado: 200, lectura: ok('Inicio de la tienda', { internos: ['https://a.com/x', 'https://a.com/z', 'https://a.com/privada', 'https://a.com/nunca', 'https://a.com/ok'] }) },
        { url: 'https://a.com/x/', estado: 404 },
        { url: 'https://a.com/ok', estado: 200, lectura: ok('Otra página buena') },
      ],
      [
        { url: 'https://a.com/z', estado: 500 },
        { url: 'https://a.com/privada', estado: 403 },
      ],
    );
    expect(p.find((x) => x.tipo === 'enlace_roto')).toEqual({ tipo: 'enlace_roto', url: 'https://a.com/', detalle: '/x (404), /z (500)' });
  });

  it('canonical: contradictorio, a una página rota o con noindex, o a otra página', () => {
    const p = encontrarProblemas([
      { url: 'https://a.com/a', estado: 200, lectura: ok('Página A del sitio', { canonical: 'https://a.com/a', canonicales: ['https://a.com/a'] }), canonicalHttp: 'https://a.com/b' },
      { url: 'https://a.com/b', estado: 200, lectura: ok('Página B del sitio', { canonical: 'https://a.com/rota', canonicales: ['https://a.com/rota'] }) },
      { url: 'https://a.com/rota', estado: 404 },
      { url: 'https://a.com/c', estado: 200, lectura: ok('Página C del sitio', { canonical: 'https://a.com/n', canonicales: ['https://a.com/n'] }) },
      { url: 'https://a.com/n', estado: 200, lectura: ok('Página N del sitio', { noindex: true }) },
      { url: 'https://a.com/d', estado: 200, lectura: ok('Página D del sitio', { canonical: 'https://a.com/', canonicales: ['https://a.com/'], palabras: 10 }) },
      { url: 'https://a.com/e/', estado: 200, lectura: ok('Página E del sitio', { canonical: 'https://a.com/e', canonicales: ['https://a.com/e'] }) },
    ]);
    const canon = p.filter((x) => x.tipo.startsWith('canonical'));
    expect(canon).toEqual([
      { tipo: 'canonical_conflicto', url: 'https://a.com/a', detalle: '2 canonicales distintos (HTML y cabecera)' },
      { tipo: 'canonical_conflicto', url: 'https://a.com/b', detalle: 'apunta a una página que responde 404' },
      { tipo: 'canonical_conflicto', url: 'https://a.com/c', detalle: 'apunta a una página con noindex' },
      { tipo: 'canonical_otra', url: 'https://a.com/d', detalle: '→ /' },
    ]);
    // A page that hands its rank to another one isn't judged for thin text.
    expect(p.some((x) => x.tipo === 'poco_texto')).toBe(false);
  });

  it('contenido y descripciones repetidas, poco texto, sin enlaces, imágenes sin alt, encabezados y lentitud', () => {
    const p = encontrarProblemas([
      { url: 'https://a.com/1', estado: 200, ms: 2300, lectura: ok('Primera página del sitio', { huella: 'igual', descripcion: DESC }) },
      { url: 'https://a.com/2', estado: 200, lectura: ok('Segunda página del sitio', { huella: 'igual', descripcion: DESC, imagenesSinAlt: 2, imagenes: 5 }) },
      { url: 'https://a.com/3', estado: 200, lectura: ok('Tercera página del sitio', { huella: 'igual', palabras: 30, enlaces: 0, saltoEncabezado: 'H1 → H3' }) },
      { url: 'https://a.com/4', estado: 200, lectura: ok('Corto', { descripcion: 'Muy corta.' }) },
      { url: 'https://a.com/5', estado: 200, lectura: ok('Quinta página del sitio', { descripcion: 'x'.repeat(180) }) },
    ]);
    expect(p.filter((x) => x.tipo === 'contenido_repetido').map((x) => x.url)).toEqual(['https://a.com/1', 'https://a.com/2']); // /3 has too little text to compare
    expect(p.filter((x) => x.tipo === 'descripcion_repetida')).toHaveLength(2);
    expect(p.find((x) => x.tipo === 'poco_texto')).toMatchObject({ url: 'https://a.com/3', detalle: '30 palabras' });
    expect(p.find((x) => x.tipo === 'sin_enlaces')?.url).toBe('https://a.com/3');
    expect(p.find((x) => x.tipo === 'imagenes_sin_alt')).toMatchObject({ url: 'https://a.com/2', detalle: '2 de 5' });
    expect(p.find((x) => x.tipo === 'encabezados_saltados')?.detalle).toBe('H1 → H3');
    expect(p.find((x) => x.tipo === 'lenta')).toMatchObject({ url: 'https://a.com/1', detalle: '2.3 s' });
    expect(p.find((x) => x.tipo === 'titulo_corto')?.url).toBe('https://a.com/4');
    expect(p.find((x) => x.tipo === 'descripcion_corta')?.url).toBe('https://a.com/4');
    expect(p.find((x) => x.tipo === 'descripcion_larga')?.url).toBe('https://a.com/5');
  });

  it('noindex también por la cabecera X-Robots-Tag', () => {
    expect(encontrarProblemas([{ url: 'https://a.com/', estado: 200, noindexHttp: true, lectura: ok('Inicio de la tienda') }])).toEqual([{ tipo: 'noindex', url: 'https://a.com/', detalle: 'cabecera X-Robots-Tag noindex' }]);
  });

  it('hay 27 chequeos y cada uno dice qué hacer', () => {
    expect(CHEQUEOS).toBe(27);
    for (const p of Object.values(PROBLEMAS)) expect(p.arreglo.length).toBeGreaterThan(10);
  });

  it('propone revisar los enlaces internos no rastreados, los más enlazados primero', () => {
    const paginas = [
      { url: 'https://a.com/', estado: 200, lectura: ok('A página', { internos: ['https://a.com/b', 'https://a.com/c', 'https://a.com/'] }) },
      { url: 'https://a.com/d', estado: 301, saltos: ['https://a.com/e'], lectura: null },
      { url: 'https://a.com/f', estado: 200, lectura: ok('F página', { internos: ['https://a.com/c', 'https://a.com/e/'] }) },
    ];
    expect(destinosPorRevisar(paginas, 5)).toEqual(['https://a.com/c', 'https://a.com/b']);
    expect(destinosPorRevisar(paginas, 1)).toEqual(['https://a.com/c']);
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
          { url: 'https://a.com/', estado: 200, lectura: leerPagina(`<title>Inicio de la tienda</title><meta name="description" content="${'Descripción suficiente. '.repeat(4)}"><h1>Hola</h1><p>${'palabra '.repeat(250)}</p><a href="/x">x</a>`, 'https://a.com/') },
          { url: 'https://a.com/x', estado: 404 },
          { url: 'https://a.com/y', estado: 500 },
        ],
      }) as unknown as Record<string, unknown>,
    );
    expect(r).toMatchObject({ tipo: 'salud', titulo: 'Salud del sitio de diciembre 2026' });
    expect(r.resumen).toMatch(/3 páginas revisadas: 3 problemas graves/);
    expect(r.resumen).toMatch(/1 de 1 páginas clave lentas/);
    const cifras = r.bloques.find((b) => b.tipo === 'cifras')!;
    expect(cifras.items.find((i: any) => i.etiqueta === 'Sitios que te enlazan')).toMatchObject({ valor: '42', detalle: '+2 vs mes anterior', tono: 'bien' });
    const tabla = r.bloques.find((b) => b.titulo?.startsWith('Qué arreglar'))!;
    expect(tabla.filas).toEqual([
      ['Página rota', 1, '/x (Responde 404)', 'Arréglala o redirígela a la página que la reemplaza'],
      ['Error del servidor', 1, '/y (Responde 500)', PROBLEMAS.error_servidor.arreglo],
      ['Enlace a una página rota', 1, '/ (/x (404))', PROBLEMAS.enlace_roto.arreglo],
    ]);
    expect(tabla.pie).toMatch(/^27 chequeos/);
  });

  it('sin velocidad ni backlinks dice por qué, no inventa números', () => {
    const r = validarReporte(
      reporteSalud({ ...base, paginas: [], velocidad: [], velocidadError: 'DataForSEO no está configurado', backlinks: null, backlinksAntes: null, backlinksError: 'Access denied' }) as unknown as Record<string, unknown>,
    );
    const textos = r.bloques.filter((b) => b.tipo === 'texto').map((b) => b.texto);
    expect(textos).toContain('No se midió: DataForSEO no está configurado');
    expect(textos).toContain('No se pudo leer: Access denied');
    expect(r.bloques[0].items[3]).toMatchObject({ valor: 'error', detalle: 'error: Access denied; se reintenta el mes que entra' });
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

  it('sigue las redirecciones y revisa los enlaces internos no rastreados, sin pasar del tope', async () => {
    const e = await env();
    const llamadas: string[] = [];
    const pagina = (cuerpo: string) => new Response(`<title>Página con título</title><h1>x</h1>${cuerpo}`, { headers: { 'content-type': 'text/html' } });
    vi.stubGlobal('fetch', async (u: string | URL | Request) => {
      const url = String(u instanceof Request ? u.url : u);
      llamadas.push(url);
      if (url.endsWith('/sitemap.xml')) return new Response('<urlset><url><loc>https://s.com/</loc></url><url><loc>https://s.com/r</loc></url></urlset>', { headers: { 'content-type': 'application/xml' } });
      if (url === 'https://s.com/r') return new Response(null, { status: 301, headers: { location: '/r2' } });
      if (url === 'https://s.com/r2') return new Response(null, { status: 301, headers: { location: 'https://s.com/fin' } });
      if (url === 'https://s.com/fin') return pagina('');
      if (url === 'https://s.com/no-existe') return new Response('no', { status: 404 });
      if (url === 'https://s.com/') return pagina('<a href="/no-existe">a</a><a href="/r">r</a>');
      if (url.includes('lighthouse')) return Response.json({ status_code: 20000, cost: 0.005, tasks: [{ status_code: 20000, cost: 0.005, result: [{ categories: { performance: { score: 0.9 } }, audits: {} }] }] });
      if (url.includes('backlinks/summary')) return Response.json({ status_code: 20000, cost: 0.02, tasks: [{ status_code: 20000, cost: 0.02, result: [{ referring_domains: 5, backlinks: 50, broken_backlinks: 0, rank: 10 }] }] });
      throw new Error('fetch inesperado: ' + url);
    });
    const hecho = await correr(e, site, 'salud_mes', 'test');
    const r = await leerReporte(e, 's', hecho.id);
    const tabla = (r as any).bloques.find((b: any) => b.titulo?.startsWith('Qué arreglar'));
    const fila = (que: string) => tabla.filas.find((f: any[]) => f[0] === que);
    expect(fila('Enlace a una página rota')?.[2]).toBe('/ (/no-existe (404))');
    expect(fila('Cadena de redirecciones')?.[2]).toBe('/r (2 saltos hasta /fin)');
    expect(llamadas.filter((u) => u.startsWith('https://s.com/') && !u.endsWith('sitemap.xml')).sort()).toEqual(['https://s.com/', 'https://s.com/fin', 'https://s.com/no-existe', 'https://s.com/r', 'https://s.com/r2']);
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
