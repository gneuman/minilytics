import { describe, expect, it } from 'vitest';
import { analizarPaginas, type PaginaSemanas } from '../src/worker/lib/paginas';
import { alertaDe, enOrden, priorizar, ritmoDelSitio } from '../src/worker/lib/prioridades';

type S = [number, number, number];
const pag = (pagina: string, antes: S, ahora: S, ultima: S = ahora): PaginaSemanas => ({ pagina, semanas: [antes, antes, antes, antes, antes, antes, ahora, ahora, ahora, ultima] });
const correr = (ps: PaginaSemanas[], o: { comprador?: any; descartes?: string[]; cambios?: any[]; conversiones?: [string, number][] } = {}) =>
  priorizar(analizarPaginas(ps, o.cambios ?? [], 'uno.com', '2026-12-23'), ps, o.comprador ?? null, new Set(o.descartes ?? []), new Map(o.conversiones ?? []));
const una = (r: ReturnType<typeof correr>, k: string) => r.find((p) => p.pagina === k)!;

describe('por cuidar', () => {
  it('avisa por clics, apariciones o posición de la última semana, y no con poco volumen', () => {
    const ya = 1;
    const s = (a: S, u: S): S[] => [a, a, a, a, u];
    expect(alertaDe(s([100, 6, 5], [100, 2, 5]), ya)).toMatch(/2 clics/);
    expect(alertaDe(s([100, 1, 5], [50, 1, 5]), ya)).toMatch(/50 veces/);
    expect(alertaDe(s([100, 1, 5], [90, 1, 8]), ya)).toMatch(/posición 5 a la 8/);
    expect(alertaDe(s([100, 6, 5], [95, 5, 5]), ya)).toBeNull();
    expect(alertaDe(s([10, 1, 5], [2, 0, 9]), ya)).toBeNull();
  });

  it('si baja todo el sitio (Navidad) no llena de alertas; si sube, no las inventa', () => {
    const navidad = ['a', 'b', 'c', 'd', 'e'].map((k) => pag(`/${k}/`, [100, 6, 5], [100, 6, 5], [50, 3, 5]));
    expect(ritmoDelSitio(navidad)).toBe(0.5);
    expect(correr(navidad).every((p) => p.cuidar?.estado === 'bien')).toBe(true);
    // La que cae más que las demás sí avisa, y no esconde a nadie.
    expect(correr([...navidad, pag('/f/', [100, 6, 5], [100, 6, 5], [5, 0, 5])]).filter((p) => p.cuidar?.estado === 'alerta').map((p) => p.pagina)).toEqual(['/f/']);
    expect(ritmoDelSitio(navidad.map((p) => pag(p.pagina, [100, 1, 5], [100, 1, 5], [900, 9, 5])))).toBe(1);
    expect(ritmoDelSitio(navidad.slice(0, 4))).toBe(1);
  });

  it('cuida lo que trae clics y lo que vende, no lo demás', () => {
    const r = correr([pag('/trae/', [100, 3, 5], [100, 3, 5]), pag('/vende/', [20, 0, 5], [20, 0, 5]), pag('/x/', [20, 0, 5], [20, 0, 5])], { comprador: { venta: ['/vende'], temas: [], fuera: [] } });
    expect(una(r, '/trae/').cuidar?.estado).toBe('bien');
    expect(una(r, '/vende/').cuidar?.estado).toBe('bien');
    expect(una(r, '/x/').cuidar).toBeNull();
  });
});

describe('qué va primero', () => {
  it('una tarea por página, con su tipo y sus clics en juego', () => {
    const r = correr([
      pag('/baja/', [200, 10, 5], [200, 2, 5]),
      pag('/semana/', [100, 6, 2], [100, 6, 2], [100, 1, 2]),
      pag('/titulo/', [200, 0, 3], [200, 0, 3]),
      pag('/casi/', [100, 0, 12], [100, 0, 12]),
      pag('/lejos/', [100, 0, 40], [100, 0, 40]),
    ]);
    expect(Object.fromEntries(r.map((p) => [p.pagina, p.prioridad?.tipo ?? null]))).toEqual({ '/baja/': 'recuperar', '/semana/': 'cuidar', '/titulo/': 'clic', '/casi/': 'subir', '/lejos/': null });
    expect(una(r, '/baja/').prioridad!.clicsEnJuego).toBe(32);
    expect(una(r, '/semana/').prioridad!.clicsEnJuego).toBe(20);
  });

  it('primero lo que vende; fuera lo que no compra, lo descartado y lo que se está midiendo', () => {
    const cae = (k: string, clics: number) => pag(k, [200, clics, 5], [200, 0, 5]);
    const r = correr([cae('/mucho/', 20), cae('/vende/', 3), cae('/lovable/', 50), cae('/no/', 9), cae('/midiendo/', 9)], {
      comprador: { venta: ['/vende'], temas: [], fuera: ['lovable'] },
      descartes: ['prioridad:/no/'],
      cambios: [{ url: '/midiendo/', dia: '2026-12-15', que: 'título' }],
    });
    expect(enOrden(r).map((p) => p.pagina)).toEqual(['/vende/', '/mucho/']);
    expect(una(r, '/midiendo/').cuidar?.estado).toBe('alerta');
  });
});

describe('lo que vende de verdad', () => {
  it('una página con conversiones cuenta como página que vende y se cuida', () => {
    const r = correr([pag('/post/', [20, 0, 5], [20, 0, 5]), pag('/otro/', [20, 0, 5], [20, 0, 5])], { conversiones: [['/post', 2]] });
    expect(una(r, '/post/').nivel).toBe(3);
    expect(una(r, '/post/').conversiones).toBe(2);
    expect(una(r, '/post/').cuidar?.estado).toBe('bien');
    expect(una(r, '/otro/').conversiones).toBe(0);
    expect(una(r, '/otro/').cuidar).toBeNull();
  });

  it('gana a la que no es del cliente según la ficha', () => {
    const r = correr([pag('/n8n/', [100, 1, 8], [100, 1, 8])], { comprador: { venta: [], temas: [], fuera: ['n8n'] }, conversiones: [['/n8n', 1]] });
    expect(una(r, '/n8n/').nivel).toBe(3);
    expect(una(r, '/n8n/').prioridad).not.toBeNull();
  });

  it('entre las que venden, primero la que más conversiones trae, aunque tenga menos clics en juego', () => {
    const r = correr([pag('/mucho/', [800, 2, 8], [800, 2, 8]), pag('/poco/', [60, 0, 15], [60, 0, 15]), pag('/nada/', [900, 2, 8], [900, 2, 8])], {
      comprador: { venta: ['/mucho'], temas: [], fuera: [] },
      conversiones: [['/poco', 3]],
    });
    expect(enOrden(r).map((p) => p.pagina)).toEqual(['/poco/', '/mucho/', '/nada/']);
  });
});
