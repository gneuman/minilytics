import { describe, expect, it } from 'vitest';
import { d1 } from './d1';
import { limpiarIntentos, MAX_INTENTOS, registrarIntento, VENTANA_MS } from '../src/worker/lib/login-limite';

const MIN = 60_000;

describe('registrarIntento (bloqueo del login)', () => {
  it('deja pasar los primeros 10 intentos y bloquea el 11', async () => {
    const db = d1();
    for (let i = 0; i < MAX_INTENTOS; i++) expect((await registrarIntento(db, '1.1.1.1', 1_000 + i)).bloqueado).toBe(false);
    expect(await registrarIntento(db, '1.1.1.1', 2_000)).toMatchObject({ bloqueado: true, minutos: 15 });
    // Otra IP no se ve afectada.
    expect((await registrarIntento(db, '2.2.2.2', 2_000)).bloqueado).toBe(false);
  });

  it('seguir intentando mientras está bloqueado NO renueva el castigo', async () => {
    const db = d1();
    const t0 = 10_000_000;
    for (let i = 0; i < MAX_INTENTOS; i++) await registrarIntento(db, 'ip', t0);
    // Intenta cada minuto durante 14 minutos: sigue bloqueado y el tiempo que falta baja.
    for (let m = 1; m <= 14; m++) {
      expect(await registrarIntento(db, 'ip', t0 + m * MIN)).toEqual({ bloqueado: true, minutos: 15 - m });
    }
    // A los 15 minutos del primer bloqueo ya entra, aunque nunca dejó de intentar.
    expect((await registrarIntento(db, 'ip', t0 + VENTANA_MS)).bloqueado).toBe(false);
  });

  it('un acierto borra los intentos de esa IP', async () => {
    const db = d1();
    for (let i = 0; i < MAX_INTENTOS; i++) await registrarIntento(db, 'ip', 5_000);
    await limpiarIntentos(db, 'ip');
    expect((await registrarIntento(db, 'ip', 5_001)).bloqueado).toBe(false);
  });
});
