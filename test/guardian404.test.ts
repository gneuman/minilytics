import { describe, expect, it } from 'vitest';
import { aplicarDecisiones, barrido, guardarIssue, guardarUmbral, lista } from '../src/worker/guardian404';
import { cubre, decisionDeLinear, elegir, esExterno, esRuido, normalizar, patronesDe, proponerPatrones, situacion, titulo, UMBRAL_DEFAULT, type Conteo, type Regla } from '../src/worker/lib/guardian404';
import { d1 } from './d1';

const c = (ruta: string, personas: number, externas = 0): Conteo => ({ ruta, visitas: personas, personas, externas, referers: [], primera: 0, ultima: 0 });
const reglas = (...r: Partial<Regla>[]) => new Map(r.map((x) => [x.clave!, { tipo: 'ruta', estado: 'avisada', issue: null, avisada_con: null, actualizado: Date.now(), ...x } as Regla]));

describe('guardián de 404: la regla', () => {
  it('normaliza como el colector, en minúsculas', () => {
    expect(normalizar('/Curso-Viejo/?utm=x#a')).toBe('/curso-viejo');
    expect(normalizar('/caf%C3%A9/')).toBe('/café');
    expect(normalizar('')).toBe('/');
  });

  it('separa el ruido de bots y archivos de lo que pide una persona', () => {
    for (const r of ['/wp-admin', '/wp-login.php', '/.env', '/.git/config', '/xmlrpc.php', '/favicon.png', '/app.js.map']) expect(esRuido(r)).toBe(true);
    for (const r of ['/curso', '/blog/agentes-de-ia', '/.well-known/security.txt']) expect(esRuido(r)).toBe(false);
  });

  it('debajo del umbral solo cuenta; arriba, avisa', () => {
    expect(situacion(c('/curso', 9), new Map(), UMBRAL_DEFAULT)).toBe('contando');
    expect(situacion(c('/curso', 10), new Map(), UMBRAL_DEFAULT)).toBe('avisar');
    expect(situacion(c('/curso', 3, 3), new Map(), UMBRAL_DEFAULT)).toBe('avisar'); // 3 llegaron por un enlace de fuera
    expect(situacion(c('/wp-admin', 500), new Map(), UMBRAL_DEFAULT)).toBe('ruido');
  });

  it('lo decidido no vuelve a preguntar; lo avisado solo vuelve si se duplica', () => {
    expect(situacion(c('/curso', 80), reglas({ clave: '/curso', estado: 'ignorar' }), UMBRAL_DEFAULT)).toBe('ignorar');
    expect(situacion(c('/curso', 80), reglas({ clave: '/curso', estado: 'atendida' }), UMBRAL_DEFAULT)).toBe('atendida');
    expect(situacion(c('/curso', 19), reglas({ clave: '/curso', avisada_con: 10 }), UMBRAL_DEFAULT)).toBe('avisada');
    expect(situacion(c('/curso', 20), reglas({ clave: '/curso', avisada_con: 10 }), UMBRAL_DEFAULT)).toBe('avisar');
  });

  it('propone un patrón con 3 rutas dejadas pasar, una sola vez, y aceptado cubre las nuevas', () => {
    expect(patronesDe('/eventos/2024/taller')).toEqual(['pre:/eventos']);
    expect(patronesDe('/viejo.html')).toEqual(['ext:.html']);
    expect(cubre('pre:/eventos', '/eventos')).toBe(true);
    expect(cubre('pre:/eventos', '/eventos-2')).toBe(false);
    const r = reglas({ clave: '/eventos/a', estado: 'ignorar' }, { clave: '/eventos/b', estado: 'ignorar' }, { clave: '/eventos/c', estado: 'ignorar' }, { clave: '/otra/x', estado: 'ignorar' });
    expect(proponerPatrones(r)).toEqual([{ clave: 'pre:/eventos', rutas: ['/eventos/a', '/eventos/b', '/eventos/c'] }]);
    r.set('pre:/eventos', { clave: 'pre:/eventos', tipo: 'patron', estado: 'rechazada', issue: null, avisada_con: 0 });
    expect(proponerPatrones(r)).toEqual([]); // rechazado: no vuelve
    r.set('pre:/eventos', { clave: 'pre:/eventos', tipo: 'patron', estado: 'aceptada', issue: null, avisada_con: 0 });
    expect(situacion(c('/eventos/nuevo', 50), r, UMBRAL_DEFAULT)).toBe('patron');
  });

  it('elige máximo 10, patrones primero y luego las rutas con más personas', () => {
    const conteos = Array.from({ length: 15 }, (_, i) => c(`/r${i}`, 10 + i));
    const r = reglas({ clave: '/x/a', estado: 'ignorar' }, { clave: '/x/b', estado: 'ignorar' }, { clave: '/x/c', estado: 'ignorar' });
    const { avisos, totales } = elegir(conteos, r, UMBRAL_DEFAULT);
    expect(avisos).toHaveLength(10);
    expect(avisos[0]).toMatchObject({ clave: 'pre:/x', tipo: 'patron' });
    expect(avisos[1]).toMatchObject({ clave: '/r14', personas: 24 });
    expect(totales.avisar).toBe(15);
  });

  it('si n8n no alcanzó a abrir el issue, se vuelve a avisar al día siguiente', () => {
    const viejo = Date.now() - 21 * 3_600_000;
    expect(situacion(c('/curso', 12), reglas({ clave: '/curso', avisada_con: 12, actualizado: viejo }), UMBRAL_DEFAULT)).toBe('avisar');
    expect(situacion(c('/curso', 12), reglas({ clave: '/curso', avisada_con: 12, actualizado: viejo, issue: 'GRO-1' }), UMBRAL_DEFAULT)).toBe('avisada');
    expect(situacion(c('/curso', 12), reglas({ clave: '/curso', avisada_con: 12 }), UMBRAL_DEFAULT)).toBe('avisada');
  });

  it('referer de fuera, títulos y decisiones de Linear', () => {
    expect(esExterno('https://www.google.com/', 'gabrielneuman.com')).toBe(true);
    expect(esExterno('https://www.gabrielneuman.com/blog/', 'gabrielneuman.com')).toBe(false);
    expect(esExterno('', 'gabrielneuman.com')).toBe(false);
    expect(titulo({ clave: '/curso', tipo: 'ruta', personas: 12, externas: 0, referers: [], rutas: ['/curso'], issue: null }, 'gabrielneuman.com')).toBe('Decidir si /curso se crea, se redirige o se deja pasar en gabrielneuman.com (12 personas)');
    expect(decisionDeLinear('ruta', 'triage')).toBeNull();
    expect(decisionDeLinear('ruta', 'canceled')).toBe('ignorar');
    expect(decisionDeLinear('ruta', 'unstarted')).toBeNull();
    expect(decisionDeLinear('ruta', 'backlog')).toBeNull();
    expect(decisionDeLinear('ruta', 'started')).toBe('atendida');
    expect(decisionDeLinear('patron', 'backlog')).toBeNull();
    expect(decisionDeLinear('patron', 'canceled')).toBe('rechazada');
    expect(decisionDeLinear('patron', 'completed')).toBe('aceptada');
  });
});

describe('guardián de 404: de punta a punta contra D1', () => {
  async function sitio() {
    const DB = d1();
    await DB.prepare("INSERT INTO sites (id, name, domain, api_key, created_at) VALUES ('s', 's', 'gabrielneuman.com', 'ml_s', 0)").run();
    let n = 0;
    const visita = async (ruta: string, referer = '', vid = `v${n++}`) =>
      DB.prepare("INSERT INTO events (site_id, session_id, visitor_id, ts, type, name, path, props) VALUES ('s', ?, ?, ?, 'goal', '404', ?, ?)")
        .bind(`s${n}`, vid, Date.now() - 1000, ruta, JSON.stringify({ ruta, referer }))
        .run();
    return { DB, visita };
  }

  it('cuenta en la lista, avisa al cruzar el umbral una sola vez, y «dejar pasar» lo calla para siempre', async () => {
    const { DB, visita } = await sitio();
    await guardarUmbral(DB, 's', { personas: 3, externas: 2, dias: 7 });
    await visita('/Curso-Viejo');
    await visita('/curso-viejo');
    await visita('/curso-viejo', '', 'v0'); // la misma persona otra vez: no suma personas

    let b = await barrido(DB, 's', 'gabrielneuman.com', 'n8n');
    expect(b.avisos).toEqual([]); // 2 personas: abajo del umbral
    expect((await lista(DB, 's', 'gabrielneuman.com', 30)).filas[0]).toMatchObject({ ruta: '/curso-viejo', visitas: 3, personas: 2, situacion: 'contando' });

    await visita('/curso-viejo');
    b = await barrido(DB, 's', 'gabrielneuman.com', 'n8n');
    expect(b.avisos).toHaveLength(1);
    expect(b.avisos[0]).toMatchObject({ clave: '/curso-viejo', personas: 3, url: 'https://gabrielneuman.com/curso-viejo' });
    await guardarIssue(DB, 's', '/curso-viejo', 'GRO-2000');

    expect((await barrido(DB, 's', 'gabrielneuman.com', 'n8n')).avisos).toEqual([]); // la segunda corrida no repite

    expect((await aplicarDecisiones(DB, 's', [{ issue: 'GRO-2000', estadoLinear: 'triage' }], 'n8n')).cambios).toEqual([]); // sigue en Triage: sin decidir
    expect((await aplicarDecisiones(DB, 's', [{ issue: 'GRO-2000', estadoLinear: 'canceled' }], 'n8n')).cambios).toEqual([{ clave: '/curso-viejo', antes: 'avisada', despues: 'ignorar' }]);
    for (let i = 0; i < 10; i++) await visita('/curso-viejo');
    expect((await barrido(DB, 's', 'gabrielneuman.com', 'n8n')).avisos).toEqual([]);
    const l = await lista(DB, 's', 'gabrielneuman.com', 30);
    expect(l.filas[0]).toMatchObject({ ruta: '/curso-viejo', personas: 13, situacion: 'ignorar', issue: 'GRO-2000' });
  });

  it('las personas que llegan desde otro sitio cruzan el umbral antes', async () => {
    const { DB, visita } = await sitio();
    await visita('/guia', 'https://reddit.com/r/x');
    await visita('/guia', 'https://reddit.com/r/x');
    await visita('/guia', 'https://reddit.com/r/x');
    await visita('/otra', 'https://www.gabrielneuman.com/blog/');
    const b = await barrido(DB, 's', 'gabrielneuman.com', 'n8n');
    expect(b.avisos.map((a) => a.clave)).toEqual(['/guia']);
    expect(b.avisos[0]).toMatchObject({ externas: 3, referers: ['https://reddit.com/r/x'] });
  });

  it('un evento con props cortados no tumba la lista ni el barrido', async () => {
    const { DB, visita } = await sitio();
    await DB.prepare("INSERT INTO events (site_id, session_id, visitor_id, ts, type, name, path, props) VALUES ('s', 'x', 'vx', ?, 'goal', '404', '/rota', ?)")
      .bind(Date.now() - 1000, '{"ruta":"/rota","referer":"https://otro.com/' + 'a'.repeat(50))
      .run();
    await visita('/guia', 'https://reddit.com/r/x');
    await visita('/guia', 'https://news.ycombinator.com/', 'v0'); // la misma persona desde otro sitio: cuenta una vez
    const l = await lista(DB, 's', 'gabrielneuman.com', 30);
    expect(l.filas.map((f) => f.ruta).sort()).toEqual(['/guia', '/rota']);
    expect(l.filas.find((f) => f.ruta === '/guia')).toMatchObject({ personas: 1, externas: 1 });
    await expect(barrido(DB, 's', 'gabrielneuman.com', 'n8n')).resolves.toBeTruthy();
  });

  it('si n8n repite el barrido antes de abrir el issue, no sale el aviso dos veces', async () => {
    const { DB, visita } = await sitio();
    await guardarUmbral(DB, 's', { personas: 1, externas: 1, dias: 7 });
    await visita('/curso');
    expect((await barrido(DB, 's', 'gabrielneuman.com', 'n8n')).avisos).toHaveLength(1);
    // Simula que el barrido anterior quedó a medias hace un día: avisada, sin issue.
    await DB.prepare('UPDATE guardian404 SET actualizado = ? WHERE clave = ?').bind(Date.now() - 21 * 3_600_000, '/curso').run();
    const [a, b] = await Promise.all([barrido(DB, 's', 'gabrielneuman.com', 'n8n'), barrido(DB, 's', 'gabrielneuman.com', 'n8n')]);
    expect(a.avisos.length + b.avisos.length).toBe(1);
  });

  it('no acepta issues ni claves inventadas ni umbrales raros', async () => {
    const { DB } = await sitio();
    await expect(guardarIssue(DB, 's', '/nada', 'GRO-1')).rejects.toThrow(/barrido/);
    await expect(guardarIssue(DB, 's', '/nada', 'hola')).rejects.toThrow(/Linear/);
    await expect(guardarUmbral(DB, 's', { personas: 0, externas: 1, dias: 7 })).rejects.toThrow(/entero/);
    expect((await aplicarDecisiones(DB, 's', [{ clave: '/nada', estadoLinear: 'canceled' }], 'x')).cambios).toEqual([]);
  });
});
