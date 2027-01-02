import { describe, expect, it } from 'vitest';
import { articulosDelPlan, comentar, guardarImagen, leerArticulo, leerImagen, marcarArticulo, porActualizar, porAprobar, siguienteArticulo } from '../src/worker/articulos';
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
    await expect(marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador' }, 'agente', 'simon')).rejects.toThrow(/contenido/);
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

  it('el borrador vive en Minilytics: se comenta, se piden cambios y el agente lo corrige', async () => {
    const e = await base();
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', contenido: '# Uno\n\nTexto' }, 'agente', 'simon');
    expect((await porAprobar(e, 'a')).map((x) => [x.n, x.estado])).toEqual([[1, 'borrador']]);
    await comentar(e, 'a', 'p1', 1, 'Cambia el título', 'Gabriel');
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'cambios' }, 'admin', 'Gabriel');
    const s = await siguienteArticulo(e, 'a', 'p1');
    expect(s).toMatchObject({ accion: 'corregir', n: 1, contenido: '# Uno\n\nTexto' });
    expect((s as any).comentarios.map((c: any) => c.texto)).toEqual(['Cambia el título']);
    // Changing only the state keeps the text; a new text replaces it.
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', contenido: '# Uno v2' }, 'agente', 'simon');
    expect((await leerArticulo(e, 'a', 'p1', 1))!.contenido).toBe('# Uno v2');
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'aprobado' }, 'admin', 'Gabriel');
    expect((await leerArticulo(e, 'a', 'p1', 1))!.contenido).toBe('# Uno v2');
    expect(await siguienteArticulo(e, 'a', 'p1')).toMatchObject({ accion: 'publicar', n: 1 });
    await expect(comentar(e, 'a', 'p1', 1, '  ', 'Gabriel')).rejects.toThrow(/vacío/);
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

  it('Gabriel edita texto y piezas sin mover el estado, y el agente ve el aviso', async () => {
    const e = await base();
    const dist = { piezas: [{ tipo: 'li', texto: 'Una tarea de 15 minutos.' }, { tipo: 'tip', texto: 'Tip' }], newsletter: { asunto: 'Asunto', bloquePrincipal: 'Bloque', raro: 'x' } };
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', contenido: '# Uno', distribucion: dist }, 'agente', 'simon');
    const a = await marcarArticulo(e, 'a', 'p1', 1, { contenido: '# Uno corregido', distribucion: { ...dist, piezas: [{ tipo: 'li', texto: 'Corregida' }] } }, 'admin', 'Gabriel');
    expect(a).toMatchObject({ estado: 'borrador', contenido: '# Uno corregido' });
    expect(a.distribucion).toEqual({ piezas: [{ tipo: 'li', texto: 'Corregida' }], newsletter: { asunto: 'Asunto', bloquePrincipal: 'Bloque' } });
    expect(a.comentarios.at(-1)!.texto).toMatch(/editó el texto y las piezas/);
    // Approved and edited again: stays approved.
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'aprobado' }, 'admin', 'Gabriel');
    expect((await marcarArticulo(e, 'a', 'p1', 1, { contenido: '# Final' }, 'admin', 'Gabriel')).estado).toBe('aprobado');
    // The agent can't edit an approved article.
    await expect(marcarArticulo(e, 'a', 'p1', 1, { contenido: '# Otro' }, 'agente', 'simon')).rejects.toThrow();
    await expect(marcarArticulo(e, 'a', 'p1', 1, { distribucion: { piezas: [{ tipo: 'li', texto: '' }] } }, 'admin', 'Gabriel')).rejects.toThrow(/no trae texto/);
  });

  it('las imágenes del borrador se guardan con él y se leen igual', async () => {
    const e = await base();
    const png = new Uint8Array([137, 80, 78, 71, 0, 255, 10, 13, 26]);
    await guardarImagen(e, 'a', 'p1', 1, 'uno-portada.png', png);
    expect(await leerImagen(e, 'a', 'p1', 1, 'uno-portada.png')).toEqual({ tipo: 'image/png', bytes: png });
    expect((await leerArticulo(e, 'a', 'p1', 1))!.imagenes).toEqual([{ nombre: 'uno-portada.png', bytes: 9 }]);
    expect(await leerImagen(e, 'otro', 'p1', 1, 'uno-portada.png')).toBeNull();
    await expect(guardarImagen(e, 'a', 'p1', 1, '../x.png', png)).rejects.toThrow(/nombre/);
    await expect(guardarImagen(e, 'a', 'p1', 9, 'x.png', png)).rejects.toThrow(/#9/);
    await expect(guardarImagen(e, 'a', 'p1', 1, 'x.png', new Uint8Array(900_001))).rejects.toThrow(/900 KB/);
  });
});

describe('revisión desde el Dream 100', () => {
  it('quien revisa aprueba o pide cambios, pero no escribe ni publica', async () => {
    const { revisar } = await import('../src/worker/articulos');
    const e = await base();
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', contenido: '# Uno' }, 'agente', 'simon');
    await marcarArticulo(e, 'a', 'p1', 3, { estado: 'borrador', contenido: '# Tres' }, 'agente', 'simon');
    await expect(revisar(e, 'a', 'p1', 1, 'cambios', '  ', 'Ana')).rejects.toThrow(/qué hay que cambiar/);
    await expect(revisar(e, 'a', 'p1', 1, 'publicar', '', 'Ana')).rejects.toThrow(/accion/);
    const c = await revisar(e, 'a', 'p1', 1, 'cambios', 'Quita el último párrafo', 'Ana');
    expect(c.estado).toBe('cambios');
    expect(c.comentarios.map((x: { quien: string; texto: string }) => [x.quien, x.texto])).toEqual([['Ana', 'Quita el último párrafo']]);
    // En «cambios» le toca al agente: quien revisa no lo aprueba hasta que vuelva a ser borrador.
    await expect(revisar(e, 'a', 'p1', 1, 'aprobar', '', 'Ana')).rejects.toThrow(/solo se revisa un borrador/);
    const ap = await revisar(e, 'a', 'p1', 3, 'aprobar', '', 'Ana');
    expect(ap.estado).toBe('aprobado');
    expect(ap.quien).toBe('Ana');
    await expect(marcarArticulo(e, 'a', 'p1', 3, { estado: 'publicado', url: 'https://a.com/tres/' }, 'revisor', 'Ana')).rejects.toThrow();
    // En «cambios» el texto es del agente: quien revisa no lo toca.
    await expect(marcarArticulo(e, 'a', 'p1', 1, { contenido: 'otro' }, 'revisor', 'Ana')).rejects.toThrow(/solo se edita/);
    await expect(marcarArticulo(e, 'a', 'p1', 3, { url: 'https://a.com/x/' }, 'revisor', 'Ana')).rejects.toThrow(/ligas/);
    const p = await marcarArticulo(e, 'a', 'p1', 3, { estado: 'publicado', url: 'https://a.com/tres/' }, 'agente', 'simon');
    expect(p.estado).toBe('publicado');
  });

  it('quien revisa corrige el texto y las piezas de un borrador sin moverlo', async () => {
    const { editarRevision } = await import('../src/worker/articulos');
    const e = await base();
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', contenido: '# Uno', distribucion: { piezas: [{ tipo: 'li', texto: 'Hola' }] } }, 'agente', 'simon');
    const a = await editarRevision(e, 'a', 'p1', 1, { contenido: '# Uno corregido', distribucion: { piezas: [{ tipo: 'li', texto: 'Hola, corregido' }], newsletter: { asunto: 'Nuevo' } } }, 'Aida');
    expect(a.estado).toBe('borrador');
    expect(a.contenido).toBe('# Uno corregido');
    expect(a.distribucion?.piezas[0].texto).toBe('Hola, corregido');
    expect(a.distribucion?.newsletter?.asunto).toBe('Nuevo');
    expect(a.comentarios.at(-1)).toMatchObject({ quien: 'Aida', texto: 'Aida editó el texto y las piezas de redes y newsletter. Usa esta versión.' });
    await expect(editarRevision(e, 'a', 'p1', 1, { contenido: '  ' }, 'Aida')).rejects.toThrow(/vacío/);
    await expect(editarRevision(e, 'a', 'p1', 1, {}, 'Aida')).rejects.toThrow(/contenido o distribucion/);
    // Aprobado y sin publicar todavía también se corrige; publicado ya no.
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'aprobado' }, 'admin', 'Gabriel');
    expect((await editarRevision(e, 'a', 'p1', 1, { contenido: '# Aprobado corregido' }, 'Aida')).estado).toBe('aprobado');
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'publicado', url: 'https://a.com/uno/' }, 'agente', 'simon');
    await expect(editarRevision(e, 'a', 'p1', 1, { contenido: '# Tarde' }, 'Aida')).rejects.toThrow(/solo se edita/);
  });

  it('el token de revisor necesita 32 caracteres o más y coincidir', async () => {
    const { tokenRevisorValido } = await import('../src/worker/revision');
    const t = 'x'.repeat(40);
    expect(tokenRevisorValido({ REVISOR_TOKEN: t } as any, `Bearer ${t}`)).toBe(true);
    expect(tokenRevisorValido({ REVISOR_TOKEN: t } as any, `Bearer ${t}y`)).toBe(false);
    expect(tokenRevisorValido({ REVISOR_TOKEN: 'corto' } as any, 'Bearer corto')).toBe(false);
    expect(tokenRevisorValido({} as any, 'Bearer ')).toBe(false);
  });
});

describe('publicar en su fecha sin aprobación', () => {
  const pub = (x = {}) => ({ estado: 'publicado', url: 'https://a.com/uno/', ...x });
  async function conFecha() {
    const e = await base();
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'borrador', contenido: '# Uno' }, 'agente', 'simon');
    return e;
  }
  const prender = (e: any) => e.DB.prepare("UPDATE sites SET publica_sin_aprobar = 1 WHERE id = 'a'").run();

  it('solo en el sitio que lo tiene prendido, y diciendo qué se corrigió', async () => {
    const e = await conFecha();
    await expect(marcarArticulo(e, 'a', 'p1', 1, pub({ correccion: 'ok' }), 'agente', 'simon')).rejects.toThrow(/no está aprobado/);
    await prender(e);
    await expect(marcarArticulo(e, 'a', 'p1', 1, pub(), 'agente', 'simon')).rejects.toThrow(/correccion/);
    const a = await marcarArticulo(e, 'a', 'p1', 1, pub({ correccion: 'ortografía: 2 acentos' }), 'agente', 'simon');
    expect(a).toMatchObject({ estado: 'publicado', tras_publicar: 'pendiente' });
    expect(a.comentarios.at(-1)!.texto).toMatch(/sin revisión de una persona.*2 acentos/);
    expect((await porAprobar(e, 'a', true)).map((x) => x.n)).toEqual([1]);
    expect(await porAprobar(e, 'a')).toEqual([]);
    // Lo que nadie escribió, o lo que tiene cambios pedidos, no se publica.
    await expect(marcarArticulo(e, 'a', 'p1', 3, pub({ correccion: 'x' }), 'agente', 'simon')).rejects.toThrow();
  });

  it('se revisa después: sin cambios sale de la lista; corregido, el agente lo sube', async () => {
    const e = await conFecha();
    await prender(e);
    await marcarArticulo(e, 'a', 'p1', 1, pub({ correccion: 'ok' }), 'agente', 'simon');
    expect((await marcarArticulo(e, 'a', 'p1', 1, { estado: 'publicado' }, 'admin', 'Gabriel')).tras_publicar).toBeNull();
    const c = await marcarArticulo(e, 'a', 'p1', 1, { contenido: '# Uno corregido' }, 'admin', 'Gabriel');
    expect(c).toMatchObject({ estado: 'publicado', tras_publicar: 'actualizar', url: 'https://a.com/uno/' });
    expect(await porActualizar(e, 'a')).toEqual([{ reporte_id: 'p1', n: 1, url: 'https://a.com/uno/' }]);
    await marcarArticulo(e, 'a', 'p1', 1, { ...pub(), leido: c.actualizado }, 'agente', 'simon');
    expect(await porActualizar(e, 'a')).toEqual([]);
  });

  it('si la persona lo mueve mientras se publica, queda por actualizar', async () => {
    const e = await conFecha();
    await prender(e);
    await marcarArticulo(e, 'a', 'p1', 1, { estado: 'cambios' }, 'admin', 'Gabriel');
    await expect(marcarArticulo(e, 'a', 'p1', 1, pub({ correccion: 'ok' }), 'agente', 'simon')).rejects.toThrow();
    const a = await marcarArticulo(e, 'a', 'p1', 1, pub({ correccion: 'ok', leido: 1 }), 'agente', 'simon');
    expect(a.tras_publicar).toBe('actualizar');
  });
});
