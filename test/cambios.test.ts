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
