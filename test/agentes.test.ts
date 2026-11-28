import { describe, expect, it } from 'vitest';
import { agentesDelSitio, avanzar, configurarAgente, costos, decidir, esLlaveAgentes, ficha, guardarFicha, nuevaLlaveAgentes, proponer, trabajos } from '../src/worker/agentes';
import { d1 } from './d1';

function env() {
  const e = { DB: d1(), SESSION_SECRET: 's' } as any;
  return e;
}
async function sitio(e: any, id: string) {
  await e.DB.prepare('INSERT INTO sites (id, name, domain, api_key, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, id, `${id}.com`, `ml_${id}`, Date.now()).run();
}

describe('agentes por sitio', () => {
  it('la llave de agentes se guarda como hash y la anterior deja de servir', async () => {
    const e = env();
    const a = await nuevaLlaveAgentes(e);
    expect(a.startsWith('mla_')).toBe(true);
    expect(await esLlaveAgentes(e, a)).toBe(true);
    const b = await nuevaLlaveAgentes(e);
    expect(await esLlaveAgentes(e, a)).toBe(false);
    expect(await esLlaveAgentes(e, b)).toBe(true);
    expect(await esLlaveAgentes(e, 'ml_otra')).toBe(false);
  });

  it('la ficha limpia los competidores', async () => {
    const e = env();
    await sitio(e, 'pulso');
    await guardarFicha(e, 'pulso', { icp: ' Dueños de pymes ', competidores: 'https://www.uno.mx/blog\nno es dominio\ndos.com' });
    expect(await ficha(e, 'pulso')).toEqual({ icp: 'Dueños de pymes', oferta: null, temas: null, competidores: ['uno.mx', 'dos.com'] });
  });

  it('propone solo para agentes prendidos, una vez por mes, y nada corre sin aprobación', async () => {
    const e = env();
    await sitio(e, 'a');
    await sitio(e, 'b');
    await configurarAgente(e, 'a', 'estrategia-seo', true, 0.5);
    await configurarAgente(e, 'a', 'backlinks', false);
    await configurarAgente(e, 'b', 'backlinks', true);
    expect((await agentesDelSitio(e, 'a')).find((x) => x.id === 'estrategia-seo')).toMatchObject({ activo: true, tope: 0.5 });
    expect(await proponer(e, '2026-12')).toEqual({ mes: '2026-12', creados: 2 });
    expect((await proponer(e, '2026-12')).creados).toBe(0);
    // The worker only sees approved jobs: none yet.
    expect(await trabajos(e, { estado: 'aprobado' })).toEqual([]);
    const [t1, t2] = await trabajos(e, { estado: 'propuesto' });
    await decidir(e, t1.id, true);
    await decidir(e, t2.id, false);
    await expect(decidir(e, t1.id, false)).rejects.toThrow(/ya no está por aprobar/);
    expect((await trabajos(e, { estado: 'aprobado' })).map((t) => t.id)).toEqual([t1.id]);
  });

  it('el trabajador avanza en orden y deja su costo', async () => {
    const e = env();
    await sitio(e, 'a');
    await configurarAgente(e, 'a', 'estrategia-seo', true);
    await proponer(e, '2026-12');
    const [t] = await trabajos(e, { estado: 'propuesto' });
    await expect(avanzar(e, t.id, { estado: 'corriendo' })).rejects.toThrow(/propuesto/);
    await decidir(e, t.id, true);
    await avanzar(e, t.id, { estado: 'corriendo' });
    await expect(avanzar(e, t.id, { estado: 'aprobado' })).rejects.toThrow();
    await avanzar(e, t.id, { estado: 'listo', costo_real: 0.2535, costo_agente: 1.4, reporte_id: 'r1' });
    const [c] = await costos(e);
    expect(c).toMatchObject({ mes: '2026-12', site_id: 'a', corridas: 1, dataforseo: 0.2535, claude: 1.4, total: 1.6535, sin_costo_agente: 0 });
  });

  it('no deja topes absurdos ni agentes inventados', async () => {
    const e = env();
    await sitio(e, 'a');
    await expect(configurarAgente(e, 'a', 'estrategia-seo', true, 50)).rejects.toThrow(/5 USD/);
    await expect(configurarAgente(e, 'a', 'otro', true)).rejects.toThrow(/No existe/);
  });
});
