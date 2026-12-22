import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { iaCitadas, iaRevisarCitadas, iaSeguirCitada } from '../src/worker/citadas';
import { esPublica, mencionEn, paginasCitadas, tipoDe } from '../src/worker/lib/citadas';
import { d1 } from './d1';

const marcas = ['acme.mx', 'acme'];
const largo = 'Texto de la página sobre consultores. '.repeat(30);

describe('páginas que cita la IA', () => {
  it('guesses the kind of page', () => {
    expect(tipoDe('https://x.mx/blog/mejores-consultores-ia', null)).toBe('lista');
    expect(tipoDe('https://x.mx/ia-para-pymes', '10 empresas de IA en México')).toBe('lista');
    expect(tipoDe('https://x.mx/ia-para-pymes', null)).toBe('articulo');
    expect(tipoDe('https://x.mx/facturas-de-proveedores', 'Logra mejores resultados')).toBe('articulo');
    expect(tipoDe('https://x.mx/', null)).toBe('portada');
    expect(tipoDe('https://www.youtube.com/watch', null)).toBe('video');
    expect(tipoDe('https://mx.linkedin.com/in/alguien', null)).toBe('red_social');
    expect(tipoDe('https://x.mx/servicios/consultoria-ia', null)).toBe('servicio');
    expect(tipoDe('https://x.mx/es/agencia-de-ia/', null)).toBe('servicio');
    expect(tipoDe('https://x.mx/blog/consultoria-de-ia-que-es', null)).toBe('articulo');
    expect(tipoDe('https://netflix.com/algo', null)).toBe('articulo');
    expect(tipoDe('https://clutch.co/mx/agencies', null)).toBe('directorio');
  });

  it('lists external pages of the latest answers, the most to win first', () => {
    const r = (pregunta_id: string, motor: string, creada: number, urls: string[], texto = 'nada') => ({
      pregunta_id, motor, creada, fecha: '2026-12-01', nombrado: 0, citado: 0, texto,
      fuentes: JSON.stringify(urls.map((url) => ({ url, dominio: new URL(url).hostname.replace(/^www\./, ''), titulo: null }))),
    });
    const l = paginasCitadas(
      [{ id: 'p1', pregunta: '¿Quién?' }, { id: 'p2', pregunta: '¿Cuánto?' }],
      [
        r('p1', 'claude', 1, ['https://vieja.mx/a']), // replaced by a newer answer
        r('p1', 'claude', 2, ['https://a.mx/guia', 'https://www.acme.mx/x', 'https://b.mx']),
        r('p2', 'gemini', 2, ['https://a.mx/guia', 'https://c.mx/guia']),
        r('p2', 'claude', 2, ['https://c.mx/guia'], 'Acme es buena opción'),
        r('borrada', 'claude', 2, ['https://d.mx/guia']),
      ],
      'acme.mx',
      marcas,
    );
    expect(l.map((x) => [x.url, x.veces, x.sinTi])).toEqual([['https://a.mx/guia', 2, 2], ['https://c.mx/guia', 2, 1], ['https://b.mx', 1, 1]]);
    expect(l[0].preguntas).toEqual(['¿Quién?', '¿Cuánto?']);
  });

  it('says no only when it read the page', () => {
    expect(mencionEn(`<p>${largo}</p>`, 'acme.mx', marcas)).toMatchObject({ menciona: 'no' });
    expect(mencionEn(`<p>${largo} Acme ayuda.</p>`, 'acme.mx', marcas)).toMatchObject({ menciona: 'si', enlaza: false });
    expect(mencionEn(`<p>${largo}</p><a class="x" href="https://www.acme.mx/">aquí</a>`, 'acme.mx', marcas)).toMatchObject({ menciona: 'si', enlaza: true });
    expect(mencionEn(`<script>"acme"</script><p>${largo}</p>`, 'acme.mx', marcas).menciona).toBe('no');
    expect(mencionEn('<div id="root"></div>', 'acme.mx', marcas).menciona).toBe('no_se');
    expect(mencionEn(`<p>${largo}</p>`, 'acme.mx', marcas, true).menciona).toBe('no_se');
  });

  it('only reads public pages', () => {
    expect(esPublica('https://a.mx/x')).toBe(true);
    for (const u of ['http://127.0.0.1/', 'http://localhost/', 'https://a.mx:8080/', 'file:///etc/passwd', 'http://x.internal/']) expect(esPublica(u)).toBe(false);
  });
});

describe('seguimiento de citadas', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('checks, follows up and marks as won the contacted page that now names the site', async () => {
    const DB = d1();
    await DB.prepare("INSERT INTO ia_preguntas (id, site_id, pregunta, creada) VALUES ('p1', 's1', '¿Quién?', 1)").run();
    await DB.prepare("INSERT INTO ia_respuestas (id, site_id, pregunta_id, motor, modelo, fecha, nombrado, citado, texto, fuentes, costo, creada) VALUES ('r1','s1','p1','claude','m','2026-12-01',0,0,'nada',?,0,1)")
      .bind(JSON.stringify([{ url: 'https://a.mx/guia', dominio: 'a.mx', titulo: 'Guía' }]))
      .run();
    const app = new Hono<any>();
    app.use('*', async (x, next) => (x.set('site', { id: 's1', domain: 'acme.mx', name: 'Acme' }), next()));
    app.get('/', iaCitadas as any);
    app.put('/', iaSeguirCitada as any);
    app.post('/', iaRevisarCitadas as any);
    const pedir = async (method: string, body?: unknown) => {
      const r = await app.request('/', { method, body: body ? JSON.stringify(body) : undefined }, { DB });
      return { status: r.status, body: (await r.json()) as any };
    };
    let html = `<p>${largo}</p>`;
    const red = vi.fn(async (_url: string) => new Response(html, { headers: { 'content-type': 'text/html' } }));
    vi.stubGlobal('fetch', red);

    expect((await pedir('GET')).body.resumen).toMatchObject({ paginas: 1, sinRevisar: 1, porContactar: 0 });
    expect((await pedir('POST', {})).body).toMatchObject({ revisadas: [{ menciona: 'no', estado: null }], faltan: 0 });
    expect((await pedir('GET')).body.resumen).toMatchObject({ sinRevisar: 0, porContactar: 1 });
    // Read this week: not again.
    expect((await pedir('POST', {})).body.revisadas).toEqual([]);

    expect((await pedir('PUT', { url: 'https://otra.mx/', estado: 'contactada' })).status).toBe(404);
    expect((await pedir('PUT', { url: 'https://a.mx/guia', estado: 'inventado' })).status).toBe(400);
    expect((await pedir('PUT', { url: 'https://a.mx/guia', estado: 'contactada', nota: 'Correo a la editora' })).status).toBe(200);

    html = `<p>${largo} Acme también lo hace.</p>`;
    expect((await pedir('POST', { url: 'https://a.mx/guia' })).body.revisadas[0]).toMatchObject({ menciona: 'si', estado: 'ganada' });
    expect((await pedir('GET')).body.paginas[0]).toMatchObject({ estado: 'ganada', nota: 'Correo a la editora', menciona: 'si' });
    // A URL that no answer cites is never fetched.
    const antes = red.mock.calls.length;
    expect((await pedir('POST', { url: 'https://intruso.mx/' })).status).toBe(404);
    expect(red.mock.calls.length).toBe(antes);
  });
});
