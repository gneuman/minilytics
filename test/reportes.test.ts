import { describe, expect, it } from 'vitest';
import { borrarReporte, guardarReporte, leerReporte, listarReportes, validarReporte } from '../src/worker/reportes';
import { d1 } from './d1';

describe('reportes SEO', () => {
  it('se queda solo con lo conocido y corta los textos', () => {
    const r = validarReporte({
      tipo: 'linea_base',
      titulo: '  El antes  ',
      fecha: '2026-11-28',
      bloques: [
        { tipo: 'cifras', items: [{ etiqueta: 'Clics', valor: 338, detalle: '+12%', tono: 'bien', extra: 'x' }] },
        { tipo: 'script', texto: '<script>alert(1)</script>' },
        { tipo: 'tabla', columnas: ['Página', 'Clics'], filas: [['/a/', 5, 'sobra'], 'no-es-fila'] },
        { tipo: 'articulos', ctrMax: 0.112, items: [{ titulo: 'Cuánto cuesta automatizar', volumen: 320, dificultad: 12, herramienta: 'Calculadora', formato: 'video', clicsMax: 36, clicsEsperados: 3 }] },
      ],
    });
    expect(r.titulo).toBe('El antes');
    expect(r.bloques.map((b) => b.tipo)).toEqual(['cifras', 'tabla', 'articulos']);
    expect(r.bloques[0].items[0]).toEqual({ etiqueta: 'Clics', valor: '338', detalle: '+12%', tono: 'bien' });
    expect(r.bloques[1].filas).toEqual([['/a/', 5]]);
    expect(r.bloques[2].items[0]).toMatchObject({ n: 1, volumen: 320, dificultad: 12, formato: 'video', clicsMax: 36, clicsEsperados: 3 });
    expect(r.bloques[2].ctrMax).toBe(0.112);
  });

  it('dice qué falta', () => {
    expect(() => validarReporte({ tipo: 'otro' })).toThrow(/tipo/);
    expect(() => validarReporte({ tipo: 'plan', titulo: 'x', bloques: [] })).toThrow(/bloques/);
  });

  it('guarda, lista por fecha, lee solo los del sitio y borra', async () => {
    const env = { DB: d1() } as any;
    const a = await guardarReporte(env, 's1', validarReporte({ tipo: 'linea_base', titulo: 'Antes', fecha: '2026-11-28', bloques: [{ tipo: 'texto', texto: 'hola' }] }), 'claude');
    const b = await guardarReporte(env, 's1', validarReporte({ tipo: 'plan', titulo: 'Plan', fecha: '2026-11-29', bloques: [{ tipo: 'texto', texto: 'va' }] }), null);
    expect((await listarReportes(env, 's1')).map((r) => r.id)).toEqual([b, a]);
    expect(await leerReporte(env, 's2', a)).toBeNull();
    expect(await leerReporte(env, 's1', a)).toMatchObject({ titulo: 'Antes', tipo: 'linea_base', bloques: [{ tipo: 'texto', texto: 'hola' }] });
    expect(await borrarReporte(env, 's1', a)).toBe(true);
    expect(await listarReportes(env, 's1')).toHaveLength(1);
  });
});
