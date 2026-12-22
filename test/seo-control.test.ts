import { describe, expect, it } from 'vitest';
import { analizar, curvaCtr, esMarca, marcasDe, porBusqueda, tramoDe, type Fila } from '../src/worker/lib/oportunidades';
import { comparar, enVentana, juntar } from '../src/worker/lib/google-updates';
import { etiquetar, ultimas } from '../src/worker/lib/indexacion';
import { atoradas, juzgar, resultado, ventanas } from '../src/worker/lib/medir-cambios';

const f = (query: string, page: string, clicks: number, impressions: number, position: number): Fila => ({ query, page, clicks, impressions, position });

describe('oportunidades', () => {
  it('bands and brand', () => {
    expect([1, 3.4, 3.6, 7, 10.4, 15, 30].map(tramoDe)).toEqual(['1-3', '1-3', '4-6', '7-10', '7-10', '11-20', '21+']);
    const m = marcasDe('www.acme.mx', ['Acme Labs']);
    expect(m).toEqual(['acme', 'acme labs']);
    expect(esMarca('acmelabs precios', m)).toBe(true);
    expect(esMarca('crm para pymes', m)).toBe(false);
  });

  it('groups query rows and weights position by impressions', () => {
    const [b] = porBusqueda([f('crm', '/a', 1, 100, 4), f('crm', '/b', 0, 300, 8)]);
    expect(b).toMatchObject({ clics: 1, impresiones: 400, posicion: 7 });
    expect(b.paginas.map((p) => p.pagina)).toEqual(['/b', '/a']);
  });

  it('counts one page once when it shows on two hosts (no false cannibalization)', () => {
    const r = analizar([f('crm pymes', '/crm', 1, 120, 9), f('crm pymes', '/crm', 0, 80, 11)], []);
    expect(r.canibalizacion).toEqual([]);
    expect(porBusqueda([f('x', '/a', 1, 100, 4), f('x', '/a', 1, 100, 6)])[0].paginas).toEqual([{ pagina: '/a', impresiones: 200, clics: 2, posicion: 5 }]);
  });

  it("uses the site's own CTR where it has data, generic elsewhere", () => {
    const c = curvaCtr(porBusqueda([f('a', '/a', 100, 500, 2)]));
    expect(c.tramos[0]).toMatchObject({ tramo: '1-3', ctr: 0.2, fuente: 'sitio' });
    expect(c.tramos[1].fuente).toBe('generica');
  });

  it('finds close-to-top, low CTR, decay and cannibalization; skips brand and dismissed', () => {
    const actual = [
      f('agentes de ia', '/agentes', 2, 400, 8), // casi primera
      f('cuanto cuesta automatizar', '/costo', 0, 200, 3), // ctr bajo (top 3, 0 clics)
      f('crm pymes', '/crm', 1, 120, 9),
      f('crm pymes', '/blog/crm', 0, 80, 12), // canibalización
      f('acme', '/', 50, 100, 1), // marca
      f('top', '/top', 60, 300, 2),
    ];
    const anterior = [f('viejo', '/viejo', 30, 500, 5)];
    const r = analizar(actual, anterior, { marcas: ['acme'], minImpresiones: 30 });
    expect(r.casiPrimera.map((a) => a.clave)).toContain('agentes de ia');
    expect(r.casiPrimera.map((a) => a.clave)).not.toContain('acme');
    expect(r.ctrBajo.map((a) => a.clave)).toEqual(['cuanto cuesta automatizar']);
    expect(r.seApagan.map((a) => a.clave)).toEqual(['/viejo']);
    expect(r.seApagan[0].clicsExtra).toBe(30);
    expect(r.canibalizacion[0]).toMatchObject({ clave: 'crm pymes', pagina: '/crm' });
    expect(r.totales).toMatchObject({ clicsMarca: 50, impresionesMarca: 100 });
    const otra = analizar(actual, anterior, { marcas: ['acme'], descartes: new Set(['ctr_bajo:cuanto cuesta automatizar']) });
    expect(otra.ctrBajo).toEqual([]);
  });

  it('uses page rows for page totals when given', () => {
    const r = analizar([], [], {}, { actual: [f('', '/x', 0, 10, 5)], anterior: [f('', '/x', 20, 200, 5)] });
    expect(r.seApagan[0]).toMatchObject({ clave: '/x', clicsExtra: 20 });
    expect(r.totales.paginas).toBe(1);
  });
});

describe('google updates', () => {
  it('merges live incidents over the saved history, newest first, ranking only', () => {
    const l = juntar([
      { id: 'nuevo', begin: '2027-03-10T10:00:00+00:00', end: null, external_desc: 'March 2027 core update', service_name: 'Ranking' },
      { id: 'x', begin: '2026-11-01T00:00:00+00:00', external_desc: 'Crawling issue', service_name: 'Crawling' },
    ]);
    expect(l[0]).toMatchObject({ id: 'nuevo', tipo: 'core', fin: null, inicio: '2027-03-10' });
    expect(l.some((a) => a.id === 'x')).toBe(false);
    expect(enVentana(l, '2026-05-25', '2026-05-30').map((a) => a.nombre)).toEqual(['May 2026 core update']);
  });

  it('compares windows and says what is normal for the site', () => {
    const serie = Array.from({ length: 200 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
      clicks: i < 150 ? 100 + (i % 7) : 50,
      impressions: 1000,
    }));
    const r = comparar(serie, serie[150].date, 14)!;
    expect(r.antes.clics).toBeGreaterThan(r.despues.clics);
    expect(r.cambio.clics).toBeLessThan(-40);
    expect(r.normal).not.toBeNull();
    expect(r.fueraDeLoNormal).toBe(true);
    expect(comparar(serie, '2030-01-01', 14)).toBeNull();
  });
});

describe('indexación', () => {
  it('labels what to do', () => {
    expect(etiquetar({ verdict: 'PASS', coverageState: 'Submitted and indexed' }).etiqueta).toBe('indexada');
    expect(etiquetar({ verdict: 'NEUTRAL', robotsTxtState: 'DISALLOWED' }).etiqueta).toBe('arreglar');
    expect(etiquetar({ verdict: 'NEUTRAL', pageFetchState: 'NOT_FOUND' }).etiqueta).toBe('esperado');
    expect(etiquetar({ verdict: 'NEUTRAL', pageFetchState: 'NOT_FOUND' }, { importa: true }).etiqueta).toBe('arreglar');
    expect(etiquetar({ verdict: 'NEUTRAL', coverageState: 'Page with redirect' }).etiqueta).toBe('esperado');
    expect(etiquetar({ verdict: 'FAIL', pageFetchState: 'REDIRECT_ERROR', coverageState: 'Redirect error' }).etiqueta).toBe('arreglar');
    expect(etiquetar({ verdict: 'NEUTRAL', indexingState: 'BLOCKED_BY_ROBOTS_TXT' }).razon).toBe('robots.txt la bloquea');
    expect(etiquetar({ verdict: 'NEUTRAL', coverageState: 'Crawled - currently not indexed' }).etiqueta).toBe('revisar');
    expect(etiquetar({ verdict: 'PASS', userCanonical: 'https://a.mx/x/', googleCanonical: 'https://a.mx/y' }).etiqueta).toBe('revisar');
  });

  it('keeps the latest per URL and flags what got worse', () => {
    const l = ultimas([
      { url: 'a', fecha: '2026-11-01', etiqueta: 'indexada', razon: '' },
      { url: 'a', fecha: '2026-11-08', etiqueta: 'revisar', razon: '' },
      { url: 'b', fecha: '2026-11-08', etiqueta: 'indexada', razon: '' },
    ]);
    expect(l.map((x) => [x.url, x.etiqueta, x.antes, x.nuevo])).toEqual([
      ['a', 'revisar', 'indexada', true],
      ['b', 'indexada', null, false],
    ]);
  });
});

describe('medir cambios', () => {
  it('windows of 28 days and ready 3 days later', () => {
    expect(ventanas('2026-11-30')).toEqual({
      antes: { desde: '2026-11-02', hasta: '2026-11-29' },
      despues: { desde: '2026-12-01', hasta: '2026-12-28' },
      listoEl: '2026-12-31',
    });
  });

  it('judges by clicks: 2 or more and 20%; impressions never decide', () => {
    expect(resultado({ clics: 10, impresiones: 100, posicion: 9 }, { clics: 20, impresiones: 100, posicion: 6 })).toMatchObject({ resultado: 'subio', por: 'clics', cambio: 100 });
    expect(resultado({ clics: 1, impresiones: 100, posicion: 9 }, { clics: 3, impresiones: 80, posicion: 9 }).resultado).toBe('subio');
    expect(resultado({ clics: 50, impresiones: 100, posicion: 9 }, { clics: 55, impresiones: 900, posicion: 9 }).resultado).toBe('igual');
    expect(resultado({ clics: 10, impresiones: 100, posicion: 9 }, { clics: 11, impresiones: 100, posicion: 9 }).resultado).toBe('igual');
  });

  it('says poco_trafico, not igual, when there are too few clicks', () => {
    expect(resultado({ clics: 0, impresiones: 100, posicion: 9 }, { clics: 1, impresiones: 900, posicion: 9 }).resultado).toBe('poco_trafico');
    expect(resultado({ clics: 5, impresiones: 100, posicion: 9 }, { clics: 5, impresiones: 100, posicion: 9 }).resultado).toBe('igual');
    // Two changes nobody could judge don't make a page stuck.
    expect(atoradas([{ url: '/a', dia: '2026-10-01', resultado: 'poco_trafico' }, { url: '/a', dia: '2026-11-01', resultado: 'poco_trafico' }])).toEqual([]);
  });

  it('judges a stored measurement with the rule of today', () => {
    const vieja = JSON.stringify({ antes: { clics: 0, impresiones: 100, posicion: 9 }, despues: { clics: 0, impresiones: 400, posicion: 14 }, resultado: 'subio', por: 'impresiones', cambio: 300 });
    expect(juzgar(vieja, 'subio')).toMatchObject({ resultado: 'poco_trafico', medicion: { por: 'clics', cambio: null } });
    expect(juzgar(null, null)).toEqual({ medicion: null, resultado: null });
  });

  it('flags pages stuck after two changes that did not go up', () => {
    expect(
      atoradas([
        { url: '/a', dia: '2026-10-01', resultado: 'igual' },
        { url: '/a', dia: '2026-11-01', resultado: 'bajo' },
        { url: '/b', dia: '2026-10-01', resultado: 'igual' },
        { url: '/b', dia: '2026-11-01', resultado: 'subio' },
        { url: '/c', dia: '2026-11-01', resultado: null },
      ]),
    ).toEqual(['/a']);
  });
});
