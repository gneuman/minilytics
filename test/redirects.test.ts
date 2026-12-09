import { describe, expect, it } from 'vitest';
import { agrupar, haceCiclo, leerArchivoRedirects, normalizar, resolver, type FilaPagina } from '../src/worker/lib/redirects';
import { guardarDesdeCuerpo, listaRedirects, redirectsDe, versionRedirects } from '../src/worker/redirects';
import { d1 } from './d1';

const fila = (key: string, clicks: number, impressions: number, position: number, prevClicks = 0, prevImpressions = 0, prevPosition: number | null = null): FilaPagina => ({
  key,
  clicks,
  impressions,
  ctr: impressions ? clicks / impressions : 0,
  position,
  prevClicks,
  prevImpressions,
  prevPosition,
});

describe('redirects: normalizar y cadenas', () => {
  it('keeps the path like Search Console does, and full URLs of other domains', () => {
    expect(normalizar('https://www.gabrielneuman.com/agencia/?a=1#x', 'gabrielneuman.com')).toBe('/agencia/?a=1');
    expect(normalizar('agencia/', 'gabrielneuman.com')).toBe('/agencia/');
    expect(normalizar('https://yoaceptotarjeta.com/', 'gabrielneuman.com')).toBe('https://yoaceptotarjeta.com/');
  });

  it('follows A → B → C to C, and stops at a cycle', () => {
    const m = new Map([
      ['/a/', '/b/'],
      ['/b/', '/c/'],
    ]);
    expect(resolver(m, '/a/')).toEqual({ destino: '/c/', via: ['/b/'] });
    expect(resolver(m, '/c/')).toEqual({ destino: '/c/', via: [] });
    expect(haceCiclo(m, '/c/', '/a/')).toBe(true);
    expect(haceCiclo(m, '/x/', '/x/')).toBe(true);
    expect(haceCiclo(m, '/d/', '/a/')).toBe(false);
    const ciclo = new Map([
      ['/x/', '/y/'],
      ['/y/', '/x/'],
    ]);
    expect(resolver(ciclo, '/x/').destino).toBe('/y/');
  });
});

describe('redirects: agrupar', () => {
  it('adds old URLs inside the final page once, with the chain and the date', () => {
    const filas = [fila('/c/', 10, 100, 4, 8, 80, 5), fila('/b/', 3, 50, 10, 6, 60, 8), fila('/a/', 1, 50, 7), fila('/otra/', 20, 400, 2)];
    const r = agrupar(filas, [
      { desde: '/a/', hacia: '/b/', dia: '2026-10-01' },
      { desde: '/b/', hacia: '/c/', dia: '2026-11-13' },
    ]);
    expect(r.map((x) => x.key)).toEqual(['/otra/', '/c/']);
    const c = r[1];
    expect(c).toMatchObject({ clicks: 14, impressions: 200, prevClicks: 14, prevImpressions: 140 });
    expect(c.position).toBeCloseTo((4 * 100 + 10 * 50 + 7 * 50) / 200);
    expect(c.prevPosition).toBeCloseTo((5 * 80 + 8 * 60) / 140);
    expect(c.ctr).toBeCloseTo(14 / 200);
    expect(c.propia).toEqual({ clicks: 10, impressions: 100, prevClicks: 8, prevImpressions: 80 });
    expect(c.hijos?.map((h) => [h.key, h.dia, h.via])).toEqual([
      ['/b/', '2026-11-13', []],
      ['/a/', '2026-10-01', ['/b/']],
    ]);
    // Nothing counted twice: the site total stays the same.
    const total = (xs: FilaPagina[]) => xs.reduce((s, x) => s + x.clicks, 0);
    expect(total(r)).toBe(total(filas));
    expect(r[0].hijos).toBeUndefined();
  });

  it('creates the destination row when only the old URL has data', () => {
    const [r] = agrupar([fila('/viejo/', 5, 90, 6)], [{ desde: '/viejo/', hacia: '/nuevo/', dia: '2026-12-01' }]);
    expect(r).toMatchObject({ key: '/nuevo/', clicks: 5, impressions: 90, propia: { clicks: 0, impressions: 0 } });
    expect(r.hijos?.[0].key).toBe('/viejo/');
  });

  it('leaves the rows alone without redirects', () => {
    const filas = [fila('/a/', 1, 10, 3)];
    expect(agrupar(filas, [])).toBe(filas);
  });
});

describe('redirects: archivo _redirects', () => {
  it('takes only 301/308 without wildcards', () => {
    const { redirects, ignorados } = leerArchivoRedirects(
      ['# comentario', '/viejo/ /nuevo/ 301', '/viejo /nuevo/ 301', '/temporal/ /x/ 302', '/sin-codigo/ /x/', '/blog/* /:splat 301', '/fuera https://otro.com/ 308', 'https://gabrielneuman.com/full/ /nuevo/ 301!'].join('\n'),
      'gabrielneuman.com',
    );
    expect(redirects).toEqual([
      { desde: '/viejo/', hacia: '/nuevo/' },
      { desde: '/viejo', hacia: '/nuevo/' },
      { desde: '/fuera', hacia: 'https://otro.com/' },
      { desde: '/full/', hacia: '/nuevo/' },
    ]);
    expect(ignorados.map((i) => i.razon)).toEqual(['es 302, no 301', 'sin código es 302, no 301', 'comodín']);
  });
});

describe('redirects: guardar en D1', () => {
  it('saves, updates, refuses cycles and lists the final destination', async () => {
    const DB = d1();
    const env = { DB } as any;
    const site = { id: 's', domain: 'gabrielneuman.com' } as any;
    expect(await versionRedirects(DB, 's')).toBe('0-0');
    const r = await guardarDesdeCuerpo(env, site, { redirects: [{ desde: '/a/', hacia: '/b/', dia: '2026-10-01' }, { desde: '/b/', hacia: '/c/' }, { desde: '/c/', hacia: '/a/' }], fuente: 'prueba', dia: '2026-11-13' }, 'test');
    expect(r.guardados).toBe(2);
    expect(r.ignorados).toEqual([{ desde: '/c/', hacia: '/a/', razon: 'haría un ciclo' }]);
    const lista = await listaRedirects(DB, 's');
    const a = lista.redirects.find((x) => x.desde === '/a/')!;
    expect(a).toMatchObject({ hacia: '/b/', destino: '/c/', cadena: ['/a/', '/b/', '/c/'], dia: '2026-10-01', fuente: 'prueba' });
    expect(lista.redirects.find((x) => x.desde === '/b/')).toMatchObject({ dia: '2026-11-13', cadena: null });
    await guardarDesdeCuerpo(env, site, { archivo: '/a/ /d/ 301' }, 'test');
    expect((await redirectsDe(DB, 's')).find((x) => x.desde === '/a/')?.hacia).toBe('/d/');
    expect(await versionRedirects(DB, 's')).toMatch(/^2-/);
  });
});
