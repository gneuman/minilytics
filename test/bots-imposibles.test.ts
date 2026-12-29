import { describe, expect, it } from 'vitest';
import { esCombinacionImposible, esHeadlessPorPista } from '../src/worker/lib/ua';
import { esBotProbable } from '../src/worker/lib/bots-probables';
import { overview, type Ctx } from '../src/worker/stats';
import { d1 } from './d1';

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const LINUX_CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPHONE_ESCRITORIO = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

describe('combinación imposible (escritorio con pantalla de celular)', () => {
  it('tira Windows, Mac con Chrome y Linux con Chrome con pantalla chica', () => {
    expect(esCombinacionImposible(WIN, 390)).toBe(true);
    expect(esCombinacionImposible(MAC_CHROME, 412)).toBe(true);
    expect(esCombinacionImposible(LINUX_CHROME, 360)).toBe(true);
  });
  it('deja pasar celulares reales, el iPhone en modo escritorio y escritorios con pantalla normal', () => {
    expect(esCombinacionImposible(IPHONE, 390)).toBe(false);
    expect(esCombinacionImposible(ANDROID, 412)).toBe(false);
    expect(esCombinacionImposible(IPHONE_ESCRITORIO, 390)).toBe(false);
    expect(esCombinacionImposible(WIN, 1920)).toBe(false);
    expect(esCombinacionImposible(WIN, undefined)).toBe(false);
  });
  it('la pista de marca delata al Chrome automático aunque el user agent lo esconda', () => {
    expect(esHeadlessPorPista('"HeadlessChrome";v="156", "Not/A)Brand";v="8"')).toBe(true);
    expect(esHeadlessPorPista('"Google Chrome";v="131", "Chromium";v="131"')).toBe(false);
    expect(esHeadlessPorPista(undefined)).toBe(false);
  });
});

describe('visitas ya guardadas con la combinación imposible', () => {
  it('esBotProbable las marca de cualquier país; un celular de verdad cuenta', () => {
    expect(esBotProbable({ country: 'US', device: 'Mobile', os: 'Windows', browser: 'Chrome', pageviews: 1, goals: 0 })).toBe(true);
    expect(esBotProbable({ country: 'US', device: 'Mobile', os: 'iOS', browser: 'Mobile Safari', pageviews: 1, goals: 0 })).toBe(false);
    expect(esBotProbable({ country: 'US', device: 'Mobile', os: 'Windows', browser: 'Chrome', pageviews: 2, goals: 0 })).toBe(false);
    expect(esBotProbable({ country: 'US', device: 'Mobile', os: 'Windows', browser: 'Chrome', pageviews: 1, goals: 1 })).toBe(false);
  });

  it('overview no las cuenta', async () => {
    const db = d1();
    const t = Date.now() - 3_600_000;
    const filas: [string, string, string, string, string, number][] = [
      ['bot-us', 'US', 'Mobile', 'Windows', 'Chrome', 1],
      ['bot-sg', 'SG', 'Mobile', 'Mac OS', 'Chrome', 1],
      ['cel-mx', 'MX', 'Mobile', 'Android', 'Chrome', 1],
      ['iphone', 'US', 'Mobile', 'iOS', 'Mobile Safari', 1],
      ['pc-mx', 'MX', 'Desktop', 'Windows', 'Chrome', 1],
    ];
    for (const [id, country, device, os, browser, pv] of filas) {
      await db
        .prepare(
          `INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, pageviews, goals, source, channel, country, device, os, browser)
           VALUES ('sitio1', ?, ?, ?, ?, ?, 0, 'Direct/None', 'Direct', ?, ?, ?, ?)`,
        )
        .bind(id, 'v-' + id, t, t, pv, country, device, os, browser)
        .run();
    }
    const site = { id: 'sitio1', timezone: 'UTC', created_at: 0, currency: 'USD' } as unknown as Ctx['site'];
    const ctx: Ctx = { db, site, range: { from: t - 1000, to: Date.now(), granularity: 'day' } as Ctx['range'], filters: {}, offset: 0 };
    const o = await overview(ctx);
    expect(o.current.visitors).toBe(3);
  });
});
