import { describe, expect, it } from 'vitest';
import { cambiosPorBucket } from '../src/worker/lib/cambios';

describe('cambiosPorBucket', () => {
  it('groups change markers by bucket, newest first', () => {
    const m = cambiosPorBucket([
      { b: '2026-11-25', ts: 10, props: JSON.stringify({ titulo: 'Máx 2 posts al día', area: 'redes', link: 'https://github.com/x/y/pull/1' }) },
      { b: '2026-11-25', ts: 20, props: JSON.stringify({ titulo: 'gnb-website #9: nuevo título', area: 'sitio' }) },
      { b: '2026-11-24', ts: 5, props: null },
    ]);
    expect(m.get('2026-11-25')!.map((c) => c.titulo)).toEqual(['gnb-website #9: nuevo título', 'Máx 2 posts al día']);
    expect(m.get('2026-11-25')![1]).toMatchObject({ area: 'redes', link: 'https://github.com/x/y/pull/1' });
    expect(m.get('2026-11-24')![0]).toMatchObject({ titulo: '(sin título)', area: null, link: null });
  });
  it('survives broken props and drops links that are not http(s)', () => {
    const m = cambiosPorBucket([
      { b: 'a', ts: 1, props: '{roto' },
      { b: 'a', ts: 2, props: JSON.stringify({ titulo: 'x', link: 'javascript:alert(1)' }) },
    ]);
    expect(m.get('a')!.map((c) => c.link)).toEqual([null, null]);
    expect(m.get('a')![1].titulo).toBe('(sin título)');
  });
});

import { impacto, listaCambios, sumarDias } from '../src/worker/lib/cambios';

describe('listaCambios (changelog)', () => {
  it('keeps every field, newest first, and picks the origin', () => {
    const l = listaCambios([
      { id: 1, dia: '2026-11-20', ts: 10, props: JSON.stringify({ platform: 'cambios', titulo: 'Post en LinkedIn', origen: 'd100', link: 'https://x.y/1' }) },
      { id: 2, dia: '2026-11-21', ts: 20, props: JSON.stringify({ platform: 'cambios', titulo: 'gnb-website #9', repo: 'gnb-website', detalle: 'nuevo título' }) },
      { id: 3, dia: '2026-11-21', ts: 20, props: JSON.stringify({ platform: 'cambios', titulo: 'Regla', area: 'redes' }) },
    ]);
    expect(l.map((c) => c.id)).toEqual([3, 2, 1]);
    expect(l[1]).toMatchObject({ origen: 'gnb-website', detalle: 'nuevo título', area: null });
    expect(l[2]).toMatchObject({ origen: 'd100', link: 'https://x.y/1' });
    expect(l[0]).toMatchObject({ origen: null, area: 'redes' });
  });
});

describe('impacto', () => {
  const porDia = new Map<string, number>();
  for (let i = 1; i <= 7; i++) porDia.set(sumarDias('2026-11-10', -i), 10);
  for (let i = 1; i <= 7; i++) porDia.set(sumarDias('2026-11-10', i), 20);
  porDia.set('2026-11-10', 999);

  it('compares 7 days before vs 7 after, leaving the change day out', () => {
    expect(impacto('2026-11-10', porDia, '2026-12-01')).toEqual({ antes: 10, despues: 20, diasDespues: 7 });
  });
  it('only counts days that already ended', () => {
    expect(impacto('2026-11-10', porDia, '2026-11-13')).toEqual({ antes: 10, despues: 20, diasDespues: 2 });
    expect(impacto('2026-11-10', porDia, '2026-11-11')).toEqual({ antes: 10, despues: null, diasDespues: 0 });
  });
  it('counts missing days as zero visitors', () => {
    expect(impacto('2026-01-10', porDia, '2026-12-01')).toEqual({ antes: 0, despues: 0, diasDespues: 7 });
  });
  it('crosses month ends', () => {
    expect(sumarDias('2026-11-30', 1)).toBe('2026-12-01');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
  });
});
