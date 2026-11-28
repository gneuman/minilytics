import { describe, expect, it } from 'vitest';
import { articulosDelPlan, marcarArticulo, siguienteArticulo } from '../src/worker/articulos';
import { borrarReporte } from '../src/worker/reportes';
import { d1 } from './d1';

async function base() {
  const e = { DB: d1() } as any;
  await e.DB.prepare("INSERT INTO sites (id, name, domain, api_key, created_at) VALUES ('a', 'a', 'a.com', 'ml_a', 0)").run();
  const datos = {
    bloques: [
      { tipo: 'texto', texto: 'x' },
      { tipo: 'articulos', items: [
        { n: 1, titulo: 'Uno', busqueda: 'uno' },
        { n: 2, titulo: 'Dos', formato: 'video' },
        { n: 3, titulo: 'Tres' },
      ] },
    ],
  };
  await e.DB.prepare("INSERT INTO seo_reportes (id, site_id, tipo, titulo, fecha, datos, creado) VALUES ('p1', 'a', 'plan', 'Plan', '2026-11-28', ?, 1)").bind(JSON.stringify(datos)).run();
  await e.DB.prepare("INSERT INTO seo_reportes (id, site_id, tipo, titulo, fecha, datos, creado) VALUES ('b1', 'a', 'linea_base', 'Base', '2026-11-28', '{\"bloques\":[]}', 1)").run();
  return e;
}
const DOC = 'https://claude.ai/artifact/abc';

describe('artículos del plan', () => {
  it('sin fila, cada artículo está por escribir', async () => {
    const e = await base();
    const a = (await articulosDelPlan(e, 'a', 'p1'))!;
    expect(a.map((x) => [x.n, x.estado])).toEqual([[1, 'por_escribir'], [2, 'por_escribir'], [3, 'por_escribir']]);
    await expect(articulosDelPlan(e, 'a', 'b1')).rejects.toThrow(/tipo plan/);
    expect(await articulosDelPlan(e, 'otro', 'p1')).toBeNull();
  });

  it('el agente deja el borrador, pero no puede aprobar ni publicar sin tu sí', async () => {
    const e = await base();
    await expect(marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador' }, 'agente', 'simon')).rejects.toThrow(/doc_url/);
    const b = await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', doc_url: DOC }, 'agente', 'simon');
    expect(b).toMatchObject({ estado: 'borrador', doc_url: DOC, quien: 'simon' });
    await expect(marcarArticulo(e, 'a', 'p1', 1, { estado: 'aprobado' }, 'agente', 'simon')).rejects.toThrow();
    await expect(marcarArticulo(e, 'a', 'p1', 1, { estado: 'publicado', url: 'https://a.com/uno/' }, 'agente', 'simon')).rejects.toThrow(/no está aprobado/);
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'aprobado' }, 'admin', 'Gabriel');
    const p = await marcarArticulo(e, 'a', 'p1', 1, { estado: 'publicado', url: 'https://a.com/uno/' }, 'agente', 'simon');
    expect(p).toMatchObject({ estado: 'publicado', url: 'https://a.com/uno/', doc_url: DOC });
  });

  it('el siguiente es el aprobado; si no hay, el primero por escribir que no es video', async () => {
    const e = await base();
    expect((await siguienteArticulo(e, 'a', 'p1'))?.n).toBe(1);
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'descartado' }, 'admin', 'Gabriel');
    expect((await siguienteArticulo(e, 'a', 'p1'))?.n).toBe(3);
    await marcarArticulo(e, 'a', 'p1', 3, { estado: 'borrador', doc_url: DOC }, 'agente', 'simon');
    expect(await siguienteArticulo(e, 'a', 'p1')).toBeNull();
    await marcarArticulo(e, 'a', 'p1', 3, { estado: 'aprobado' }, 'admin', 'Gabriel');
    expect((await siguienteArticulo(e, 'a', 'p1'))?.n).toBe(3);
  });

  it('tú puedes marcar publicado lo que subiste a mano, y regresar cualquiera', async () => {
    const e = await base();
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'publicado', url: 'https://a.com/uno/' }, 'admin', 'Gabriel');
    await expect(marcarArticulo(e, 'a', 'p1', 1, { estado: 'publicado', url: 'javascript:alert(1)' }, 'admin', 'Gabriel')).rejects.toThrow(/http/);
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'por_escribir' }, 'admin', 'Gabriel');
    expect((await articulosDelPlan(e, 'a', 'p1'))![0]).toMatchObject({ estado: 'por_escribir', url: null });
    await expect(marcarArticulo(e, 'a', 'p1', 9, { estado: 'aprobado' }, 'admin', 'Gabriel')).rejects.toThrow(/#9/);
  });

  it('al borrar el plan se van sus estados', async () => {
    const e = await base();
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'aprobado' }, 'admin', 'Gabriel');
    await borrarReporte(e, 'a', 'p1');
    const r = await e.DB.prepare('SELECT COUNT(*) AS c FROM seo_articulos').first();
    expect(r.c).toBe(0);
  });
});
