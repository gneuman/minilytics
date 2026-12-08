import { describe, expect, it } from 'vitest';
import { entero, fecha, leerExport, parseCsv, ventana } from '../src/worker/lib/gsc-ia';

describe('Search Console generative AI export', () => {
  it('parses CSV with quotes, BOM and semicolons', () => {
    expect(parseCsv('﻿a,b\n"x, y","he said ""hi"""\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
    ]);
    expect(parseCsv('Fecha;Clics\r\n2026-11-01;3\r\n')).toEqual([
      ['Fecha', 'Clics'],
      ['2026-11-01', '3'],
    ]);
  });

  it('reads dates and numbers in English and Spanish', () => {
    expect(['2026-11-30', '11/30/2026', '30/11/2026', 'Nov 30, 2026', '30 nov. 2026', '30 de noviembre de 2026'].map(fecha)).toEqual(Array(6).fill('2026-11-30'));
    expect(fecha('Total')).toBeNull();
    expect([entero('1,234'), entero('1.234'), entero('12')]).toEqual([1234, 1234, 12]);
  });

  it('tells chart, pages and other files apart by their header', () => {
    const e = leerExport([
      { nombre: 'Chart.csv', texto: 'Date,Clicks,Impressions,CTR\n2026-11-02,4,120,3.3%\n2026-11-01,1,80,1.25%\n' },
      { nombre: 'Páginas.csv', texto: 'Páginas principales,Clics,Impresiones,CTR\nhttps://acme.mx/a,5,150,3%\nhttps://acme.mx/b,"1,200","3,000",1%\n' },
      { nombre: 'Countries.csv', texto: 'Country,Clicks,Impressions\nMexico,5,200\n' },
      { nombre: 'Filters.csv', texto: 'Filter,Value\nSearch type,Web\n' },
    ]);
    expect(e.diario).toEqual([
      { fecha: '2026-11-01', clics: 1, impresiones: 80 },
      { fecha: '2026-11-02', clics: 4, impresiones: 120 },
    ]);
    expect(e.paginas.map((p) => p.pagina)).toEqual(['https://acme.mx/b', 'https://acme.mx/a']);
    expect(e.paginas[0]).toMatchObject({ clics: 1200, impresiones: 3000 });
    expect([e.desde, e.hasta]).toEqual(['2026-11-01', '2026-11-02']);
    expect(e.leidos).toEqual(['Chart.csv', 'Páginas.csv']);
    expect(e.ignorados).toEqual(['Countries.csv', 'Filters.csv']);
  });

  it('sums the last 28 days against the 28 before', () => {
    const dias = Array.from({ length: 60 }, (_, i) => ({ fecha: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), clics: 1, impresiones: i < 32 ? 10 : 20 }));
    const w = ventana(dias)!;
    expect(w.hasta).toBe('2026-11-29');
    expect(w.actual).toEqual({ clics: 28, impresiones: 560 });
    expect(w.anterior).toEqual({ clics: 28, impresiones: 280 });
    expect(ventana(dias.slice(-5))!.anterior).toBeNull();
    expect(ventana([])).toBeNull();
  });
});
