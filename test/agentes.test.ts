import { describe, expect, it } from 'vitest';
import { agentesDelSitio, avanzar, configurarAgente, costos, decidir, esLlaveAgentes, ficha, gastosDelSitio, guardarFicha, marcarHecho, nuevaLlaveAgentes, proponer, registrarGasto, trabajos } from '../src/worker/agentes';
import { moverCreditos, saldoCreditos } from '../src/worker/creditos';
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
    expect(await ficha(e, 'pulso')).toMatchObject({ icp: 'Dueños de pymes', oferta: null, temas: null, competidores: ['uno.mx', 'dos.com'] });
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

  it('al cliente se le cobra el precio del mes una sola vez, al terminar; a tus sitios no', async () => {
    const e = env();
    await sitio(e, 'mio');
    await sitio(e, 'cli');
    await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0)").run();
    await e.DB.prepare("UPDATE sites SET client_id = 'c1' WHERE id = 'cli'").run();
    await configurarAgente(e, 'mio', 'estrategia-seo', true);
    await configurarAgente(e, 'cli', 'estrategia-seo', true, 0.7, 10);
    await proponer(e, '2026-12');
    const ts = await trabajos(e, { estado: 'propuesto' });
    const mio = ts.find((t) => t.site_id === 'mio')!;
    const cli = ts.find((t) => t.site_id === 'cli')!;
    expect(mio.precio_usd).toBe(0);
    expect(cli.precio_usd).toBe(10);
    // Without credits it can't be approved.
    await expect(decidir(e, cli.id, true)).rejects.toThrow(/Faltan créditos/);
    await moverCreditos(e, 'c1', 15, 'Recarga');
    await decidir(e, cli.id, true);
    await avanzar(e, cli.id, { estado: 'corriendo' });
    expect(await saldoCreditos(e, 'c1')).toBe(15);
    await avanzar(e, cli.id, { estado: 'listo', costo_real: 0.3, costo_agente: 1.2 });
    expect(await saldoCreditos(e, 'c1')).toBe(5);
    const c = (await costos(e)).find((x) => x.site_id === 'cli')!;
    expect(c).toMatchObject({ cobrado: 10, total: 1.5, margen: 8.5 });
  });

  it('si el cliente lo tiene incluido, el trabajo no se cobra', async () => {
    const e = env();
    await sitio(e, 'cli');
    await e.DB.prepare("INSERT INTO clients (id, name, email, password_hash, created_at, seo_incluido) VALUES ('c1', 'Cliente', 'c@x.com', 'x', 0, 1)").run();
    await e.DB.prepare("UPDATE sites SET client_id = 'c1' WHERE id = 'cli'").run();
    await configurarAgente(e, 'cli', 'backlinks', true);
    await proponer(e, '2026-12');
    const [t] = await trabajos(e, { estado: 'propuesto' });
    expect(t.precio_usd).toBe(0);
    await decidir(e, t.id, true);
  });

  it('un trabajo hecho a mano se cierra ligado al último plan del sitio', async () => {
    const e = env();
    await sitio(e, 'a');
    await configurarAgente(e, 'a', 'estrategia-seo', true);
    await proponer(e, '2026-11');
    await e.DB.prepare("INSERT INTO seo_reportes (id, site_id, tipo, titulo, fecha, datos, creado) VALUES ('p1', 'a', 'plan', 'Plan', '2026-11-28', '{}', 1)").run();
    const [t] = await trabajos(e, { estado: 'propuesto' });
    await marcarHecho(e, t.id, { costo_real: 0.2535 });
    const [l] = await trabajos(e, { estado: 'listo' });
    expect(l).toMatchObject({ id: t.id, reporte_id: 'p1', costo_real: 0.2535, nota: 'Hecho a mano' });
    await expect(marcarHecho(e, t.id, {})).rejects.toThrow(/ya está listo/);
  });
});

describe('gastos de operación', () => {
  async function cliente(e: any, sitioId: string, incluido: boolean) {
    await sitio(e, sitioId);
    await e.DB.prepare('INSERT INTO clients (id, name, email, password_hash, created_at, seo_incluido) VALUES (?, ?, ?, ?, 0, ?)').bind('c-' + sitioId, sitioId, sitioId + '@x.com', 'x', incluido ? 1 : 0).run();
    await e.DB.prepare('UPDATE sites SET client_id = ? WHERE id = ?').bind('c-' + sitioId, sitioId).run();
    await moverCreditos(e, 'c-' + sitioId, 20, 'Carga', 'carga:' + sitioId);
  }

  it('cliente «incluido»: se registra y sale en costos, pero no toca sus créditos', async () => {
    const e = env();
    await cliente(e, 'dss', true);
    const mes = new Date().toISOString().slice(0, 7);
    const hoy = new Date().toISOString().slice(0, 10);
    expect(await registrarGasto(e, 'dss', { fuente: 'dataforseo', usd: 0.256, concepto: 'Keyword baseline', dia: hoy }, 'claude')).toMatchObject({ cobrado: 0 });
    await registrarGasto(e, 'dss', { fuente: 'otro', usd: 1.5, concepto: 'Herramienta' });
    const fila = (await costos(e)).find((x) => x.site_id === 'dss' && x.agente === 'interno');
    expect(fila).toMatchObject({ mes, corridas: 2, dataforseo: 0.256, otros: 1.5, cobrado: 0, total: 1.756, agenteNombre: 'Gastos de operación' });
    expect(await saldoCreditos(e, 'c-dss')).toBe(20);
    expect((await gastosDelSitio(e, 'dss')).map((g) => g.usd).sort()).toEqual([0.256, 1.5]);
  });

  it('cliente que no lo tiene incluido: DataForSEO al precio de investigación (×5), lo demás al costo', async () => {
    const e = env();
    await cliente(e, 'otro', false);
    expect(await registrarGasto(e, 'otro', { fuente: 'dataforseo', usd: 0.2, concepto: 'Posiciones' })).toMatchObject({ cobrado: 1 });
    expect(await registrarGasto(e, 'otro', { fuente: 'claude', usd: 1.25, concepto: 'Agente' })).toMatchObject({ cobrado: 1.25 });
    expect(await saldoCreditos(e, 'c-otro')).toBe(17.75);
    const fila = (await costos(e)).find((x) => x.site_id === 'otro' && x.agente === 'interno');
    expect(fila).toMatchObject({ cobrado: 2.25, total: 1.45, margen: 0.8 });
  });

  it('sitio propio (sin cliente): se registra y no se cobra a nadie', async () => {
    const e = env();
    await sitio(e, 'propio');
    expect(await registrarGasto(e, 'propio', { fuente: 'dataforseo', usd: 0.1, concepto: 'x' })).toMatchObject({ cobrado: 0 });
  });

  it('valida monto, fuente y concepto', async () => {
    const e = env();
    await sitio(e, 'x');
    await expect(registrarGasto(e, 'x', { fuente: 'dataforseo', usd: 0, concepto: 'a' })).rejects.toThrow(/usd/);
    await expect(registrarGasto(e, 'x', { fuente: 'ahrefs', usd: 1, concepto: 'a' })).rejects.toThrow(/fuente/);
    await expect(registrarGasto(e, 'x', { fuente: 'claude', usd: 1 })).rejects.toThrow(/concepto/);
  });
});
