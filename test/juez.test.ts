import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cortadas, g, juzgar, pct, picos, revisarMetas, revisarPruebas, VERSION, type Numeros, type Prueba } from '../src/worker/lib/juez';

/**
 * El juez de Minilytics es el mismo programa que juez.py: mismas palabras y mismos números en 40 casos que
 * generó el de Python (scripts/cerebro/paridad.py). Si alguien cambia uno sin el otro, esto truena.
 */
const fx = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'juez-paridad.json'), 'utf8'));
// En Minilytics no hay archivos: el original dice «numeros/diario.csv» y «metas.csv».
const sinArchivos = (s: string) => s.replace(' en numeros/diario.csv', ' en los números').replace(' en metas.csv', ' en las metas');

describe('el juez', () => {
  it('es la misma versión que el de Python', () => expect(VERSION).toBe(fx.version));

  it('formatea los números como Python', () => {
    expect(g(12)).toBe('12');
    expect(g(3.5)).toBe('3.5');
    expect(g(0.1 + 0.2)).toBe('0.3');
    expect(g(123456)).toBe('123456');
    expect(g(1234567)).toBe('1.23457e+06');
    expect(pct(0.254, true)).toBe('+25%');
    expect(pct(-0.4)).toBe('-40%');
    expect(pct(Infinity, true)).toBe('+inf%');
  });

  it.each<{ i: number; c: any }>(fx.casos.map((c: any, i: number) => ({ i, c })))('caso $i da lo mismo que juez.py', ({ c }) => {
    const numeros: Numeros = new Map([['x', new Map(Object.entries(c.serie).map(([d, v]) => [d, Number(v)]))]]);
    const pruebas: Prueba[] = c.pruebas.map((p: any) => ({ ...p, dias: Number(p.dias) }));
    const rp = revisarPruebas(numeros, pruebas, c.hoy).map((r) => [r.id, r.respuesta, r.detalle]);
    expect(rp).toEqual(c.esperado.pruebas.map(([id, r, d]: string[]) => [id, r, sinArchivos(d)]));
    expect(revisarMetas(numeros, c.metas, c.hoy)).toEqual(c.esperado.metas.map(sinArchivos));
    expect(cortadas(numeros, ['x', 'y'], c.hoy)).toEqual(c.esperado.cortadas);
    expect(picos(numeros, c.hoy)).toEqual(c.esperado.picos);
  });

  it('un día que falta nunca es cero', () => {
    const s = new Map([['2027-01-01', 5], ['2027-01-03', 5]]);
    expect(juzgar(s, '2027-01-01', 3, 'sube', '2027-01-10')[0]).toBe('FALTAN DÍAS');
  });
});
