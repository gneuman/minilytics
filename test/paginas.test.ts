import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analizarPaginas, bloques, juntarSemanas, tendenciaDe, type FilaGsc } from '../src/worker/lib/paginas';
import { paginasDe } from '../src/worker/paginas';
import { d1 } from './d1';

const f = (url: string, impressions: number, clicks = 0, position = 5): FilaGsc => ({ keys: [url], impressions, clicks, position });
const per = (impresiones: number, clics: number, posicion: number | null = 5) => ({ impresiones, clics, posicion });
/** Una página con impresiones, clics y posición en cada 28 días. */
const dos = (pagina: string, antes: [number, number, number], ahora: [number, number, number]) => ({
  pagina,
  semanas: [[0, 0, 0], [0, 0, 0], ...Array(4).fill(antes), ...Array(4).fill(ahora)] as [number, number, number][],
});

describe('páginas que suben y bajan', () => {
  it('10 bloques de 7 días: los últimos 4 son los 28 días', () => {
    const b = bloques('2026-12-20');
    expect(b).toHaveLength(10);
    expect(b[9]).toEqual({ inicio: '2026-12-14', fin: '2026-12-20' });
    expect(b[6].inicio).toBe('2026-11-23');
    expect(b[0].inicio).toBe('2026-10-12');
  });

  it('junta www y sin www, suma los 301 en su destino y no mezcla subdominios', () => {
    const r = juntarSemanas(
      [[f('https://uno.com/a/', 100, 1, 4), f('https://www.uno.com/a/', 300, 2, 8)], [f('https://uno.com/vieja/', 50), f('https://app.uno.com/', 9), f('https://uno.com/', 7)]],
      'www.uno.com',
      [{ desde: '/vieja/', hacia: '/a/', dia: '2026-12-01' }],
    );
    expect(r.find((p) => p.pagina === '/a/')!.semanas).toEqual([[400, 3, 7], [50, 0, 5]]);
    expect(r.map((p) => p.pagina).sort()).toEqual(['/', '/a/', 'https://app.uno.com/']);
  });

  it('tendencia: mandan los clics, luego las impresiones, y con poco volumen no opina', () => {
    expect(tendenciaDe(per(500, 40), per(1000, 20), true)).toBe('sube');
    expect(tendenciaDe(per(1000, 10), per(1000, 20), true)).toBe('baja');
    expect(tendenciaDe(per(700, 3), per(1000, 4), true)).toBe('baja');
    expect(tendenciaDe(per(1100, 21), per(1000, 20), true)).toBe('estable');
    expect(tendenciaDe(per(29, 0), per(2, 0), true)).toBe('pocos_datos');
    expect(tendenciaDe(per(100, 0), per(0, 0, null), false)).toBe('nueva');
    expect(tendenciaDe(per(100, 0), per(0, 0, null), true)).toBe('sube');
  });

  it('dice por qué bajó, marca lo que está en medición y ordena por mayor cambio', () => {
    const r = analizarPaginas(
      [
        dos('/lugares/', [100, 5, 6], [50, 1, 12]),
        dos('/titulo/', [100, 5, 6], [100, 1, 6]),
        dos('/fuera/', [200, 0, 6], [0, 0, 0]),
        dos('/demanda/', [100, 0, 6], [40, 0, 6]),
      ],
      [
        { url: 'https://uno.com/titulo/', dia: '2026-12-10', que: 'título' },
        { url: '/lugares/', dia: '2026-10-01', que: 'viejo' },
      ],
      'uno.com',
      '2026-12-23',
    );
    expect(r.map((p) => p.pagina)).toEqual(['/fuera/', '/demanda/', '/lugares/', '/titulo/']);
    const de = (k: string) => r.find((p) => p.pagina === k)!;
    expect(r.every((p) => p.tendencia === 'baja')).toBe(true);
    expect(de('/fuera/')).toMatchObject({ estado: 'sin_aparecer', cambio: -800, cambioPct: -100 });
    expect(de('/fuera/').sugerencia).toMatch(/Dejó de aparecer/);
    expect(de('/lugares/').sugerencia).toMatch(/de 6 a 12/);
    expect(de('/demanda/').sugerencia).toMatch(/mismo lugar/);
    expect(de('/titulo/').sugerencia).toMatch(/título/);
    expect(de('/titulo/').enMedicion).toEqual({ dia: '2026-12-10', que: 'título' });
    expect(de('/lugares/').enMedicion).toBeNull();
  });
});

describe('lectura de Search Console', () => {
  afterEach(() => vi.unstubAllGlobals());
  const site = { id: 'uno', name: 'Uno', domain: 'uno.com', timezone: 'UTC' } as any;

  it('una consulta por semana con días definitivos, y la segunda vez sale de la caché', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const env = { DB: d1(), GSC_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'paginas@x', private_key: privateKey }) } as any;
    const consultas: any[] = [];
    vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
      if (u.includes('oauth2')) return Response.json({ access_token: 't', expires_in: 3600 });
      if (u.endsWith('/sites')) return Response.json({ siteEntry: [{ siteUrl: 'sc-domain:uno.com', permissionLevel: 'siteFullUser' }] });
      const b = JSON.parse(String(init!.body));
      consultas.push(b);
      return Response.json({ rows: b.dimensions[0] === 'date' ? [{ keys: ['2026-12-19'] }, { keys: ['2026-12-20'] }] : [{ keys: ['https://uno.com/a/'], clicks: 1, impressions: 10, ctr: 0.1, position: 3 }] });
    });
    const r = await paginasDe(env, site);
    expect(r.error).toBeNull();
    expect(r.datosHasta).toBe('2026-12-20');
    expect(r.paginas[0]).toMatchObject({ pagina: '/a/', estado: 'pagina1', tendencia: 'estable', actual: { impresiones: 40, clics: 4, posicion: 3 } });
    expect(consultas).toHaveLength(11);
    expect(consultas.every((c) => c.dataState === 'final')).toBe(true);
    await paginasDe(env, site);
    expect(consultas).toHaveLength(11);
  });

  it('sin cuenta de servicio lo dice, no truena', async () => {
    expect((await paginasDe({ DB: d1() } as any, site)).error).toBe('not-configured');
  });
});
