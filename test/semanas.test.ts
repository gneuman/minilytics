import { describe, expect, it } from 'vitest';
import { antesDespues, armarSemanas, lunesDe, regexMarcas, semanasCompletas } from '../src/worker/lib/semanas';

describe('semanas', () => {
  it('lunes de cualquier día', () => {
    expect(lunesDe('2026-12-15')).toBe('2026-12-14'); // martes
    expect(lunesDe('2026-12-14')).toBe('2026-12-14');
    expect(lunesDe('2026-12-13')).toBe('2026-12-07'); // domingo
  });

  it('solo semanas completas, de lunes a domingo', () => {
    expect(semanasCompletas('2026-12-12', 2)).toEqual([
      { inicio: '2026-11-23', fin: '2026-11-29' },
      { inicio: '2026-11-30', fin: '2026-12-06' },
    ]);
    expect(semanasCompletas('2026-12-13', 1)).toEqual([{ inicio: '2026-12-07', fin: '2026-12-13' }]);
  });

  it('regex de marca con o sin espacios', () => {
    const r = new RegExp(regexMarcas(['pulsopyme'])!);
    expect(r.test('pulso pyme revista')).toBe(true);
    expect(r.test('pulsopyme')).toBe(true);
    expect(r.test('revista pymes')).toBe(false);
    expect(regexMarcas(['ab'])).toBeNull();
  });

  it('arma semanas: marca, sin marca, IA y anotaciones', () => {
    const sem = [{ inicio: '2026-11-30', fin: '2026-12-06' }];
    const gsc = [
      { date: '2026-11-30', clicks: 10, impressions: 100, position: 5 },
      { date: '2026-12-01', clicks: 20, impressions: 100, position: 7 },
      { date: '2026-12-07', clicks: 99, impressions: 1, position: 1 },
    ];
    const marca = [{ date: '2026-12-01', clicks: 8, impressions: 10, position: 1 }];
    const ia = [
      { dia: '2026-12-02', fuente: 'ChatGPT', visitas: 3 },
      { dia: '2026-12-03', fuente: 'Kagi Assistant', visitas: 1 },
    ];
    const notas = [
      { fecha: '2026-12-02', tipo: 'cambio' as const, texto: 'título' },
      { fecha: '2026-11-20', fin: '2026-12-01', tipo: 'google' as const, texto: 'core' },
      { fecha: '2026-12-08', tipo: 'cambio' as const, texto: 'fuera' },
    ];
    const [f] = armarSemanas(sem, gsc, marca, ia, notas);
    expect(f.clics).toBe(30);
    expect(f.clicsMarca).toBe(8);
    expect(f.clicsSinMarca).toBe(22);
    expect(f.posicion).toBe(6);
    expect(f.dias).toBe(2);
    expect(f.ia).toEqual({ total: 4, porFuente: { ChatGPT: 3, Otras: 1 } });
    expect(f.anotaciones.map((a) => a.texto)).toEqual(['título', 'core']);
    expect(armarSemanas(sem, gsc, null, [], [])[0].clicsSinMarca).toBeNull();
  });

  it('antes y después con la misma ventana', () => {
    const sem = semanasCompletas('2026-12-13', 4);
    const gsc = sem.map((s, i) => ({ date: s.inicio, clicks: i < 2 ? 10 : 15, impressions: 100, position: 5 }));
    const r = antesDespues(armarSemanas(sem, gsc, [], [], []), 2)!;
    expect(r.clics).toEqual({ antes: 20, despues: 30, cambio: 50 });
    expect(r.antes.desde).toBe(sem[0].inicio);
    expect(r.despues.hasta).toBe('2026-12-13');
    expect(antesDespues(armarSemanas(sem, gsc, [], [], []), 3)).toBeNull();
  });
});

import { d1 } from './d1';
import { semanasDe } from '../src/worker/semanas';

describe('semanasDe contra la base', () => {
  it('lee Search Console, IA por fuente y cambios sin tocar la red de pago', async () => {
    const DB = d1();
    const env = { DB } as any;
    // Sin cuenta de servicio: la parte con marca no se lee y lo dice.
    await DB.prepare("INSERT INTO sites (id, name, domain, api_key, created_at) VALUES ('s', 's', 'pulsopyme.com', 'ml_s', 0)").run();
    const site = { id: 's', domain: 'pulsopyme.com', timezone: 'UTC' } as any;
    await DB.prepare('INSERT INTO gsc_daily (site_id, date, clicks, impressions, position) VALUES (?, ?, ?, ?, ?)').bind('s', '2026-12-13', 5, 50, 4).run();
    await DB.prepare('INSERT INTO gsc_daily (site_id, date, clicks, impressions, position) VALUES (?, ?, ?, ?, ?)').bind('s', '2026-12-08', 7, 70, 4).run();
    const ts = Date.parse('2026-12-09T15:00:00Z');
    await DB.prepare("INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, source, channel) VALUES ('s', 'x1', 'v1', ?, ?, 'ChatGPT', 'AI')").bind(ts, ts).run();
    await DB.prepare("INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, source, channel) VALUES ('s', 'x2', 'v2', ?, ?, 'Google', 'Organic Search')").bind(ts, ts).run();
    await DB.prepare("INSERT INTO seo_cambios (id, site_id, url, dia, que, creado) VALUES ('c1', 's', 'https://pulsopyme.com/x/', '2026-12-10', 'título nuevo', 0)").run();
    await DB.prepare("INSERT INTO seo_cache (key, value, fetched_at) VALUES ('google:incidentes', '[]', ?)").bind(Date.now()).run();
    const r = await semanasDe(env, site, { semanas: 2 });
    const ultima = r.semanas[r.semanas.length - 1];
    expect(ultima).toMatchObject({ inicio: '2026-12-07', fin: '2026-12-13', clics: 12, ia: { total: 1, porFuente: { ChatGPT: 1 } } });
    expect(ultima.anotaciones.map((a) => a.texto)).toEqual(['December 2026 core update', 'December 2026 spam update', 'título nuevo']);
    expect(ultima.clicsMarca).toBeNull();
    expect(r.marcas).toEqual(['pulsopyme']);
  });
});
