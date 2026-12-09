import { describe, expect, it } from 'vitest';
import app from '../src/worker/index';
import type { Site } from '../src/worker/env';
import { anonymizeRealtime, newShareToken, sharedSite } from '../src/worker/share';
import { d1 } from './d1';

/** Paneles públicos de solo lectura. Portado de surendrapandar/minilytics (MIT), commit fa6749b, más pruebas del fork. */

describe('panel público', () => {
  it('solo expone campos inofensivos del sitio', () => {
    const site: Site = {
      id: 'abc', name: 'ShipKit', domain: 'shipkit.dev', timezone: 'UTC', currency: 'USD', api_key: 'ml_secret',
      dodo_webhook_secret: 'whsec_1', stripe_webhook_secret: 'whsec_2', created_at: 1, share_token: 'tok',
    };
    expect(sharedSite(site)).toEqual({ id: 'abc', name: 'ShipKit', domain: 'shipkit.dev', timezone: 'UTC', currency: 'USD', created_at: 1 });
  });

  it('quita nombres y correos del mapa en vivo', () => {
    const r = anonymizeRealtime({
      visitors: [{ visitor_id: 'v1', name: 'Jane', email: 'jane@acme.com', country: 'FR' }],
      feed: [{ id: 'p1', name: 'jane@acme.com', amount: 5 }],
    });
    expect(r.visitors[0]).toEqual({ visitor_id: 'v1', name: null, email: null, country: 'FR' });
    expect(r.feed[0]).toEqual({ id: 'p1', name: null, amount: 5 });
  });

  it('da tokens largos y aleatorios', () => {
    const t = newShareToken();
    expect(t).toMatch(/^[a-z0-9]{32}$/);
    expect(newShareToken()).not.toBe(t);
  });

  describe('rutas', () => {
    const TOKEN = 'a'.repeat(32);
    const ctx = { waitUntil() {}, passThroughOnException() {} } as any;
    const setup = async () => {
      const DB = d1();
      await DB.prepare(
        "INSERT INTO sites (id, name, domain, timezone, currency, api_key, created_at, share_token) VALUES ('s1', 'Uno', 'uno.mx', 'UTC', 'MXN', 'ml_secreta', 0, ?)",
      ).bind(TOKEN).run();
      return { DB, ASSETS: { fetch: async () => new Response('') }, ADMIN_PASSWORD: 'pw', SESSION_SECRET: 'secret-secret-secret-secret-secret' } as any;
    };
    const get = (env: any, path: string) => app.fetch(new Request(`https://a.example${path}`), env, ctx);

    it('sirve el sitio sin la llave', async () => {
      const env = await setup();
      const r = await get(env, `/api/share/${TOKEN}/site`);
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body).toEqual({ id: 's1', name: 'Uno', domain: 'uno.mx', timezone: 'UTC', currency: 'MXN', created_at: 0 });
      expect(JSON.stringify(body)).not.toContain('ml_secreta');
    });

    it('un token desconocido o apagado da 404', async () => {
      const env = await setup();
      expect((await get(env, `/api/share/${'b'.repeat(32)}/overview`)).status).toBe(404);
      await env.DB.prepare("UPDATE sites SET share_token = NULL WHERE id = 's1'").run();
      expect((await get(env, `/api/share/${TOKEN}/overview`)).status).toBe(404);
    });

    it('no abre rutas por visitante, SEO ni ajustes', async () => {
      const env = await setup();
      for (const p of ['visitors', 'customers', 'visitors/v1', 'seo', 'cambios', 'atribucion/reporte']) {
        expect((await get(env, `/api/share/${TOKEN}/${p}`)).status).toBe(404);
      }
    });

    it('solo permite los desgloses que pinta el panel', async () => {
      const env = await setup();
      expect((await get(env, `/api/share/${TOKEN}/breakdown?dim=page`)).status).toBe(200);
      expect((await get(env, `/api/share/${TOKEN}/breakdown?dim=ref`)).status).toBe(404);
    });

    it('sirve la gráfica, el mapa en vivo y los bots', async () => {
      const env = await setup();
      for (const p of ['overview', 'realtime', 'bots', 'funnels']) expect((await get(env, `/api/share/${TOKEN}/${p}`)).status).toBe(200);
    });
  });
});
