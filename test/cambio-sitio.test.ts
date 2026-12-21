import { describe, expect, it } from 'vitest';
import { cambioDeSitioPorAgente } from '../src/worker/lib/cambio-sitio';

describe('lo que un agente puede cambiar de un sitio', () => {
  it('prende y apaga el SEO, como antes', () => {
    expect(cambioDeSitioPorAgente({ seo_activo: true })).toEqual({ seo_activo: 1 });
    expect(cambioDeSitioPorAgente({ seo_activo: false })).toEqual({ seo_activo: 0 });
    expect(cambioDeSitioPorAgente({ seo_activo: 'si' })).toHaveProperty('error');
  });
  it('guarda la clave del webhook de Stripe solo si parece una', () => {
    expect(cambioDeSitioPorAgente({ stripe_webhook_secret: ' whsec_abcdefghijklmnop1234 ' })).toEqual({ stripe_webhook_secret: 'whsec_abcdefghijklmnop1234' });
    expect(cambioDeSitioPorAgente({ stripe_webhook_secret: '' })).toEqual({ stripe_webhook_secret: null });
    expect(cambioDeSitioPorAgente({ stripe_webhook_secret: 'sk_live_xxxxxxxxxxxxxxxxxxxx' })).toHaveProperty('error');
    expect(cambioDeSitioPorAgente({ stripe_webhook_secret: "whsec_x'; DROP TABLE sites" })).toHaveProperty('error');
  });
  it('sin nada que cambiar, dice qué mandar', () => {
    expect(cambioDeSitioPorAgente({})).toHaveProperty('error');
    expect(cambioDeSitioPorAgente(null)).toHaveProperty('error');
    expect(cambioDeSitioPorAgente({ api_key: 'x' })).toHaveProperty('error');
  });
});
