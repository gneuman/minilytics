import { describe, expect, it } from 'vitest';
import {
  FLUJOS,
  armarCalendario,
  cambioPct,
  diasDelMes,
  escogerJugadas,
  loQueSigue,
  movimientos,
  planDelMes,
  reporteSemanal,
  totalesGsc,
  ultimaSemana,
  type DatosSemana,
} from '../src/worker/lib/flujos';
import type { Accion, Fila } from '../src/worker/lib/oportunidades';
import { validarReporte } from '../src/worker/reportes';
import { catalogo, correr } from '../src/worker/flujos';
import { d1 } from './d1';

const acc = (tipo: Accion['tipo'], clave: string, clicsExtra: number, pagina = `/${clave.replace(/\s+/g, '-')}`): Accion => ({ tipo, clave, pagina, busqueda: tipo === 'se_apaga' ? null : clave, clicsExtra, que: `Hacer algo con ${clave}.`, datos: {} });
const f = (page: string, clicks: number): Fila => ({ query: '', page, clicks, impressions: clicks * 10, position: 5 });

describe('flujos: fechas', () => {
  it('toma la última semana completa que Search Console ya tiene (lunes a domingo)', () => {
    // Jueves 3 dic: el último día con datos es el lunes 30 nov → la semana es 23–29 nov.
    expect(ultimaSemana('2026-12-03')).toEqual({ desde: '2026-11-23', hasta: '2026-11-29', anterior: { desde: '2026-11-16', hasta: '2026-11-22' } });
    // Lunes 7 dic: el 4 es viernes, la semana del 30 nov al 6 dic todavía no está completa.
    expect(ultimaSemana('2026-12-07').desde).toBe('2026-11-23');
    // Miércoles 9 dic: el 6 (domingo) ya tiene datos.
    expect(ultimaSemana('2026-12-09')).toMatchObject({ desde: '2026-11-30', hasta: '2026-12-06' });
  });

  it('sabe cuántos días tiene el mes', () => {
    expect(diasDelMes('2026-12')).toEqual({ desde: '2026-12-01', hasta: '2026-12-31', dias: 31 });
    expect(diasDelMes('2028-02').dias).toBe(29);
  });
});

describe('flujos: números', () => {
  it('no inventa un % cuando no hay semana anterior', () => {
    expect(cambioPct(0, 50)).toBeNull();
    expect(cambioPct(100, 112)).toBe(12);
    expect(cambioPct(200, 150)).toBe(-25);
  });

  it('pondera la posición por apariciones', () => {
    expect(totalesGsc([{ clics: 1, impresiones: 100, posicion: 4 }, { clics: 3, impresiones: 300, posicion: 8 }])).toEqual({ clics: 4, impresiones: 400, posicion: 7 });
    expect(totalesGsc([])).toEqual({ clics: 0, impresiones: 0, posicion: null });
  });

  it('ordena lo que ganó y lo que bajó', () => {
    const m = movimientos([f('/a', 10), f('/b', 2), f('/nueva', 5)], [f('/a', 4), f('/b', 9), f('/vieja', 3)]);
    expect(m.ganan.map((x) => [x.pagina, x.diferencia])).toEqual([['/a', 6], ['/nueva', 5]]);
    expect(m.pierden.map((x) => [x.pagina, x.diferencia])).toEqual([['/b', -7], ['/vieja', -3]]);
  });
});

const base: DatosSemana = {
  hoy: '2026-12-03',
  semana: ultimaSemana('2026-12-03'),
  gsc: { actual: { clics: 120, impresiones: 4000, posicion: 9.2 }, anterior: { clics: 100, impresiones: 4200, posicion: 10 } },
  visitas: { actual: 900, anterior: 800, ingresos: 300, ingresosAnterior: 0, moneda: 'USD' },
  paginas: { actual: [f('/a', 10)], anterior: [f('/a', 4)] },
  medidos: [{ url: '/precios', que: 'Nuevo título', dia: '2026-11-01', resultado: 'subio', cambio: 35 }],
  pendientes: 2,
  jugada: acc('casi_primera', 'agentes de ia', 40),
};

describe('reporte semanal', () => {
  it('trae cifras, lo que ganó, si funcionaron los cambios y una jugada, y pasa la validación', () => {
    const r = validarReporte(reporteSemanal(base) as any);
    expect(r.tipo).toBe('semanal');
    expect(r.titulo).toBe('Reporte semanal: 23 nov al 29 nov');
    expect(r.bloques.map((b) => b.titulo)).toEqual(['La semana del 23 nov al 29 nov', 'Lo que ganó', '¿Funcionaron los cambios?', 'La jugada de esta semana']);
    const cifras = r.bloques[0].items;
    expect(cifras[0]).toMatchObject({ etiqueta: 'Clics de Google', valor: '120', detalle: '+20% vs semana anterior', tono: 'bien' });
    expect(cifras[2]).toMatchObject({ etiqueta: 'Posición media', detalle: 'subió 0.8 lugares', tono: 'bien' });
    // Ingresos sin semana anterior: lo dice, no inventa un +100%.
    expect(cifras.find((c: any) => c.etiqueta === 'Ingresos').detalle).toBe('sin semana anterior');
    expect(r.bloques[2].items[0]).toEqual({ titulo: 'Subió: /precios', texto: 'Nuevo título (salió el 1 nov, +35%)' });
    expect(r.bloques[2].pie).toBe('Otros 2 cambios todavía no cumplen 28 días.');
    expect(r.resumen).toMatch(/^120 clics de Google/);
  });

  it('avisa cuando hay poco tráfico o una actualización de Google encima', () => {
    const r = validarReporte(reporteSemanal({ ...base, medidos: [{ url: '/x', que: 'Título', dia: '2026-11-01', resultado: 'poco_trafico', cambio: 100, actualizaciones: ['November 2026 core update'] }] }) as any);
    const [i] = r.bloques.find((b) => b.titulo === '¿Funcionaron los cambios?')!.items;
    expect(i.titulo).toBe('Muy poco tráfico para juzgar: /x');
    expect(i.texto).toBe('Título (salió el 1 nov). Ojo: en esas fechas hubo November 2026 core update de Google; el resultado puede ser de Google y no del cambio.');
  });

  it('sin Search Console lo dice y sigue con visitas', () => {
    const r = validarReporte(reporteSemanal({ ...base, gsc: null, paginas: null, jugada: null, error: 'Search Console no está configurado en Minilytics' }) as any);
    expect(r.bloques[0].items.map((c: any) => c.etiqueta)).toEqual(['Visitas (todas las fuentes)', 'Ingresos']);
    expect(r.bloques[1]).toMatchObject({ tipo: 'texto', tono: 'alerta', titulo: 'Falta Search Console' });
    expect(r.bloques[1].texto).toMatch(/no está configurado/);
  });
});

describe('plan del mes', () => {
  const o = {
    casiPrimera: [acc('casi_primera', 'a', 50), acc('casi_primera', 'b', 40), acc('casi_primera', 'c', 30), acc('casi_primera', 'd', 20), acc('casi_primera', 'e', 15)],
    ctrBajo: [acc('ctr_bajo', 'f', 60), acc('ctr_bajo', 'g', 5), acc('ctr_bajo', 'h', 4)],
    seApagan: [acc('se_apaga', '/x', 25, '/x')],
    canibalizacion: [acc('canibalizacion', 'i', 10), acc('canibalizacion', 'j', 9)],
  };

  it('mezcla los tipos (3·2·2·1), rellena hasta 8 y ordena por clics', () => {
    const j = escogerJugadas(o);
    expect(j).toHaveLength(8);
    expect(j.map((a) => a.clave)).toEqual(['f', 'a', 'b', 'c', '/x', 'd', 'i', 'g']);
  });

  it('se salta las páginas que ya tienen un cambio en medición', () => {
    expect(escogerJugadas(o, new Set(['/a'])).map((a) => a.clave)).not.toContain('a');
  });

  it('arma un reporte válido con pasos y detalle', () => {
    const r = validarReporte(planDelMes({ hoy: '2026-12-01', mes: '2026-12', oportunidades: o }) as any);
    expect(r).toMatchObject({ tipo: 'plan_mes', titulo: 'Plan de diciembre 2026' });
    expect(r.bloques.map((b) => b.tipo)).toEqual(['cifras', 'pasos', 'tabla']);
    expect(r.bloques[1].items).toHaveLength(8);
    expect(r.bloques[0].items[3]).toMatchObject({ etiqueta: 'Clics posibles del plan', valor: '240' });
  });

  it('con comprador configurado, primero el cliente ideal y nunca lo que no compra', () => {
    const con = (a: Accion, nivel: 0 | 1 | 2 | 3): Accion => ({ ...a, nivel });
    const j = escogerJugadas({
      casiPrimera: [con(acc('casi_primera', 'venta', 1), 3), con(acc('casi_primera', 'tema', 3), 2), con(acc('casi_primera', 'neutral', 50), 1), con(acc('casi_primera', 'airtable', 90), 0)],
      ctrBajo: [], seApagan: [], canibalizacion: [],
    });
    expect(j.map((a) => a.clave)).toEqual(['venta', 'tema', 'neutral']);
  });

  it('sin oportunidades no inventa jugadas', () => {
    const r = planDelMes({ hoy: '2026-12-01', mes: '2026-12', oportunidades: { casiPrimera: [], ctrBajo: [], seApagan: [], canibalizacion: [] } });
    expect(r.bloques[1]).toMatchObject({ tipo: 'texto', titulo: 'Sin jugadas este mes' });
  });
});

describe('calendario del mes', () => {
  it('reparte reportes los miércoles, jugadas martes y jueves, artículos el viernes de su semana y mediciones en su día', () => {
    const e = armarCalendario({
      mes: '2026-12',
      jugadas: [{ titulo: 'J1' }, { titulo: 'J2' }, { titulo: 'J3' }],
      articulos: [{ titulo: 'Art de la semana 2', semana: 'Semana 2' }, { titulo: 'Sin semana' }],
      mediciones: [{ url: '/precios', dia: '2026-12-15' }, { url: '/fuera', dia: '2027-01-02' }],
    });
    const de = (t: string) => e.filter((x) => x.tipo === t).map((x) => [x.dia, x.titulo]);
    expect(de('reporte').map((x) => x[0])).toEqual(['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
    expect(de('jugada')).toEqual([['2026-12-01', 'J1'], ['2026-12-03', 'J2'], ['2026-12-08', 'J3']]);
    expect(de('articulo')).toEqual([['2026-12-04', 'Sin semana'], ['2026-12-11', 'Art de la semana 2']]);
    expect(de('medicion')).toEqual([['2026-12-15', 'Medir /precios']]);
    // Ordenado por día.
    expect(e.map((x) => x.dia)).toEqual([...e.map((x) => x.dia)].sort());
  });

  it('el bloque calendario sobrevive la validación', () => {
    const r = validarReporte({ tipo: 'calendario', titulo: 'x', bloques: [{ tipo: 'calendario', mes: '2026-12', items: [{ dia: '2026-12-01', titulo: 'J1', tipo: 'jugada' }, { dia: 'mal', titulo: 'x' }] }] });
    expect(r.bloques[0]).toEqual({ tipo: 'calendario', mes: '2026-12', items: [{ dia: '2026-12-01', titulo: 'J1', tipo: 'jugada' }] });
  });
});

describe('lo que sigue', () => {
  const c = { casi_primera: 15, ctr_bajo: 1, se_apaga: 3, canibalizacion: 0, diasSinSemanal: 2, hayPlanMes: true };
  it('primero el plan, luego el semanal atrasado, luego la lista más grande', () => {
    expect(loQueSigue({ ...c, hayPlanMes: false })).toBe('plan_mes');
    expect(loQueSigue({ ...c, diasSinSemanal: null })).toBe('reporte_semanal');
    expect(loQueSigue({ ...c, diasSinSemanal: 9 })).toBe('reporte_semanal');
    expect(loQueSigue(c)).toBe('casi_primera');
    expect(loQueSigue({ ...c, casi_primera: 0, ctr_bajo: 0, se_apaga: 0 })).toBe('calendario_mes');
  });

  it('cada flujo tiene pasos y un costo', () => {
    for (const x of FLUJOS) {
      expect(x.pasos.length).toBeGreaterThan(0);
      expect(x.costo).toBeTruthy();
      expect(x.corre === 'agente').toBe(!!x.lista);
    }
  });
});

describe('flujos contra la base (sin Search Console)', () => {
  async function env() {
    const e = { DB: d1() } as any;
    await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, timezone, currency, created_at) VALUES ('s', 'S', 's.com', 'ml_s', 'UTC', 'USD', 0)").run();
    return e;
  }
  const site = { id: 's', name: 'S', domain: 's.com', timezone: 'UTC', currency: 'USD', api_key: 'ml_s', dodo_webhook_secret: null, stripe_webhook_secret: null, created_at: 0 };

  it('el catálogo dice por qué no hay cuentas y propone armar el plan', async () => {
    const c = await catalogo(await env(), site);
    expect(c.searchConsole).toMatch(/no está configurado/);
    expect(c.siguiente).toBe('plan_mes');
    expect(c.flujos.find((x) => x.id === 'casi_primera')?.cuenta).toBeNull();
  });

  it('el semanal se guarda aunque falte Search Console; el plan se niega con la razón', async () => {
    const e = await env();
    const r = await correr(e, site, 'reporte_semanal', 'test');
    expect(r.tipo).toBe('semanal');
    const c = await catalogo(e, site);
    expect(c.flujos.find((x) => x.id === 'reporte_semanal')).toMatchObject({ ultimo: { id: r.id }, hecho: true });
    expect(c.flujos.find((x) => x.id === 'plan_mes')?.hecho).toBe(false);
    // Uno por semana: correrlo otra vez abre el mismo, no arma otro.
    const otra = await correr(e, site, 'reporte_semanal', 'test');
    expect(otra).toMatchObject({ id: r.id, yaExistia: true });
    const n = await e.DB.prepare("SELECT COUNT(*) AS n FROM seo_reportes WHERE tipo = 'semanal'").first();
    expect(n.n).toBe(1);
    await expect(correr(e, site, 'plan_mes', 'test')).rejects.toThrow(/sin Search Console/);
    await expect(correr(e, site, 'casi_primera', 'test')).rejects.toThrow(/agente/);
    await expect(correr(e, site, 'nada', 'test')).rejects.toThrow(/No existe/);
  });

  it('el calendario se arma con los cambios en medición aunque no haya plan', async () => {
    const e = await env();
    const hoy = new Date().toISOString().slice(0, 10);
    await e.DB.prepare("INSERT INTO seo_cambios (id, site_id, url, dia, que, creado) VALUES ('c1', 's', '/precios', ?, 'Nuevo título', 0)").bind(hoy).run();
    const r = await correr(e, site, 'calendario_mes', 'test');
    expect(r).toMatchObject({ tipo: 'calendario', yaExistia: false });
    expect((await correr(e, site, 'calendario_mes', 'test')).id).toBe(r.id);
  });
});
