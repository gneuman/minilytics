/**
 * Flujos de análisis (INT-2284): trabajos de SEO ya escritos que corren solos (n8n los dispara) o a
 * mano, y dejan un reporte en SEO → Reportes. Idea de ContextBolt («Workflows»): cada trabajo dice
 * qué hace, cada cuánto, qué cuesta y sobre qué datos del propio sitio va a trabajar.
 *
 * Aquí solo vive la lógica pura: el catálogo, la cuenta de «qué hay para hacer» y cómo se arma cada
 * reporte a partir de los números. Juntar los datos (Search Console, D1) es de ../flujos.ts.
 */
import { porValor } from './comprador';
import type { Resultado } from './medir-cambios';
import type { Accion, Fila } from './oportunidades';
import type { ReporteEntrada } from '../reportes';

export type Cadencia = 'semana' | 'mes' | 'cuando';
export type FlujoId = 'reporte_semanal' | 'plan_mes' | 'calendario_mes' | 'salud_mes' | 'competencia_mes' | 'casi_primera' | 'ctr_bajo' | 'se_apaga' | 'canibalizacion';

export interface Flujo {
  id: FlujoId;
  cadencia: Cadencia;
  titulo: string;
  /** One line: what you get. */
  que: string;
  /** What it costs. All of these read the site's own Search Console and Minilytics: free. */
  costo: string;
  /** What runs, step by step, shown before it runs. */
  pasos: string[];
  /** `reporte`: the server builds and saves it. `agente`: the agent does it (copy the prompt). */
  corre: 'reporte' | 'agente';
  /** For the `agente` ones: which list of opportunities it works on. */
  lista?: Accion['tipo'];
}

export const FLUJOS: Flujo[] = [
  {
    id: 'reporte_semanal',
    cadencia: 'semana',
    titulo: 'Reporte semanal',
    que: 'Qué ganó y qué bajó en Google la semana pasada, si los cambios funcionaron y una jugada para esta semana.',
    costo: 'Gratis',
    corre: 'reporte',
    pasos: [
      'Lee la última semana completa de Search Console contra la anterior',
      'Suma las visitas y los ingresos de Minilytics de esas mismas semanas',
      'Lista las páginas que más ganaron y las que más perdieron',
      'Revisa los cambios que ya cumplieron 28 días: subió, igual o bajó',
      'Escoge la primera jugada (cliente ideal primero, luego clics) y la guarda en Reportes (uno por semana)',
    ],
  },
  {
    id: 'plan_mes',
    cadencia: 'mes',
    titulo: 'Plan del mes',
    que: 'Las 8 jugadas del mes, sacadas de tus propios números y ordenadas por los clics que pueden dar.',
    costo: 'Gratis',
    corre: 'reporte',
    pasos: [
      'Lee 28 días de Search Console contra los 28 anteriores',
      'Junta las búsquedas casi en primera página, los títulos que no reciben clics y las páginas que se apagan',
      'Quita lo que ya descartaste y lo que ya se cambió y se está midiendo',
      'Escoge 8 jugadas mezclando los tipos, cada una con sus clics posibles',
    ],
  },
  {
    id: 'calendario_mes',
    cadencia: 'mes',
    titulo: 'Calendario del mes',
    que: 'El plan del mes repartido en días: dos jugadas por semana, el reporte de cada miércoles y cuándo se mide cada cambio.',
    costo: 'Gratis',
    corre: 'reporte',
    pasos: [
      'Toma el plan del mes (si no hay, lo arma)',
      'Pone dos jugadas por semana, de la que más clics da a la que menos',
      'Agrega los artículos del plan SEO que caen en el mes',
      'Marca el reporte de cada miércoles y el día en que se mide cada cambio',
    ],
  },
  {
    id: 'salud_mes',
    cadencia: 'mes',
    titulo: 'Salud del sitio',
    que: 'Páginas rotas, redirecciones, canonical, contenido repetido o escaso, títulos y descripciones, qué tan rápido carga en celular y quién te enlaza, contra el mes anterior.',
    // No price here: a client sees this card, and the real DataForSEO cost would show our markup.
    costo: 'Usa créditos',
    corre: 'reporte',
    pasos: [
      'Lee el sitemap (o los enlaces de la portada) y revisa hasta 20 páginas, sus redirecciones y los enlaces internos que llevan a otras: gratis',
      'Pasa 27 chequeos: páginas rotas o bloqueadas, cadenas y círculos de redirecciones, enlaces rotos, canonical, contenido repetido o escaso, títulos, descripciones, encabezados, imágenes sin alt y respuesta lenta',
      'Mide la velocidad en celular de 3 páginas clave con Lighthouse (DataForSEO)',
      'Cuenta los sitios y enlaces que apuntan al tuyo y los compara con el mes anterior (DataForSEO)',
      'Guarda el reporte en Reportes (uno por mes); a un cliente se le cobra con sus créditos',
    ],
  },
  {
    id: 'competencia_mes',
    cadencia: 'mes',
    titulo: 'Competencia',
    que: 'Tus 3 competidores más cercanos en Google, las búsquedas donde ellos salen en el top 10 y tú no, y dónde ya les ganas.',
    // No price here, same as Salud: a client sees this card.
    costo: 'Usa créditos',
    corre: 'reporte',
    pasos: [
      'Busca los sitios que salen en tus mismas búsquedas y deja fuera las plataformas (YouTube, redes, marketplaces)',
      'Lee hasta 200 búsquedas tuyas y de cada uno de los 3 más cercanos (DataForSEO Labs, Google México)',
      'Junta las que te faltan: un competidor en el top 10 y tú fuera del top 20, primero las que comparten varios',
      'Marca las 3 fáciles para empezar (dificultad menor a 30) y dónde ya les ganas',
      'Guarda el reporte en Reportes (uno por mes); a un cliente se le cobra con sus créditos',
    ],
  },
  {
    id: 'casi_primera',
    cadencia: 'cuando',
    titulo: 'Empujar las páginas casi en primera',
    que: 'Las búsquedas donde ya sales en las posiciones 4 a 20: subirlas al top 3 es lo que más clics da.',
    costo: 'Gratis',
    corre: 'agente',
    lista: 'casi_primera',
    pasos: ['Escoge las 3 primeras de la lista: cliente ideal primero, luego clics posibles', 'Escribe para cada página qué agregar: título, H1, una sección que conteste y ligas internas', 'Registra cada cambio para medirlo a 28 días'],
  },
  {
    id: 'ctr_bajo',
    cadencia: 'cuando',
    titulo: 'Arreglar títulos que no reciben clics',
    que: 'Páginas que ya salen en primera página pero reciben menos de la mitad de los clics normales.',
    costo: 'Gratis',
    corre: 'agente',
    lista: 'ctr_bajo',
    pasos: ['Lee el título y la descripción actuales', 'Propone 3 títulos nuevos con la búsqueda al frente', 'Registra el cambio para medirlo a 28 días'],
  },
  {
    id: 'se_apaga',
    cadencia: 'cuando',
    titulo: 'Rescatar páginas que se apagan',
    que: 'Páginas que perdieron 30% de sus clics o 40% de sus apariciones contra el mes anterior.',
    costo: 'Gratis',
    corre: 'agente',
    lista: 'se_apaga',
    pasos: ['Revisa que siga indexada', 'Actualiza datos, fecha y lo que ya no es cierto', 'Registra el cambio para medirlo a 28 días'],
  },
  {
    id: 'canibalizacion',
    cadencia: 'cuando',
    titulo: 'Juntar páginas que compiten',
    que: 'Dos o más páginas tuyas peleando por la misma búsqueda: Google no sabe cuál mostrar.',
    costo: 'Gratis',
    corre: 'agente',
    lista: 'canibalizacion',
    pasos: ['Escoge la página que se queda', 'Las otras ligan a ella con esas palabras, o se juntan con un 301', 'Registra el cambio para medirlo a 28 días'],
  },
];

export const flujo = (id: string) => FLUJOS.find((f) => f.id === id) ?? null;

// ---------- fechas

const DIA = 86_400_000;
export const sumar = (dia: string, n: number) => new Date(Date.parse(dia + 'T00:00:00Z') + n * DIA).toISOString().slice(0, 10);
const diaSemana = (dia: string) => new Date(dia + 'T00:00:00Z').getUTCDay(); // 0 = domingo

/**
 * The last full week (Monday to Sunday) that Search Console already has: its data lags ~3 days,
 * so on a Monday or Tuesday the week that just ended isn't complete yet and we take the one before.
 */
export function ultimaSemana(hoy: string, retraso = 3) {
  const tope = sumar(hoy, -retraso); // the last day with data
  const domingo = sumar(tope, -diaSemana(tope)); // the Sunday on or before it
  const lunes = sumar(domingo, -6);
  return { desde: lunes, hasta: domingo, anterior: { desde: sumar(lunes, -7), hasta: sumar(lunes, -1) } };
}

/** First and last day of a month 'YYYY-MM'. */
export function diasDelMes(mes: string) {
  const [y, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}`, dias: ultimo };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
const corto = (dia: string) => `${Number(dia.slice(8, 10))} ${MESES[Number(dia.slice(5, 7)) - 1].slice(0, 3)}`;

/**
 * The title of a flujo's report for the period that `hoy` falls in. One report per period: if a report
 * with this title exists (since `desde`), running again opens it instead of building another one.
 */
export function tituloDelPeriodo(fid: FlujoId, hoy: string): string {
  if (fid === 'reporte_semanal') {
    const s = ultimaSemana(hoy);
    return `Reporte semanal: ${corto(s.desde)} al ${corto(s.hasta)}`;
  }
  const mes = hoy.slice(0, 7);
  if (fid === 'salud_mes') return `Salud del sitio de ${nombreMes(mes)}`;
  if (fid === 'competencia_mes') return `Competencia de ${nombreMes(mes)}`;
  return fid === 'plan_mes' ? `Plan de ${nombreMes(mes)}` : `Calendario de ${nombreMes(mes)}`;
}

/** From when a report counts for the current period (the week it covers, or the month). */
export const periodoDesde = (fid: FlujoId, hoy: string) => (fid === 'reporte_semanal' ? ultimaSemana(hoy).desde : `${hoy.slice(0, 7)}-01`);

// ---------- números

/** % change, or null when there's no "before" to compare with (never a made-up 100%). */
export const cambioPct = (antes: number, ahora: number): number | null => (antes > 0 ? Math.round(((ahora - antes) / antes) * 1000) / 10 : null);
const pct = (v: number | null) => (v === null ? 'sin semana anterior' : `${v > 0 ? '+' : ''}${v}% vs semana anterior`);
const tono = (v: number | null, alReves = false) => (v === null || Math.abs(v) < 3 ? 'nota' : (v > 0) !== alReves ? 'bien' : 'mal');
const fmt = (n: number) => n.toLocaleString('es-MX');
const plural = (n: number, uno: string, varios: string) => `${fmt(n)} ${n === 1 ? uno : varios}`;

export interface Totales {
  clics: number;
  impresiones: number;
  /** Average position weighted by impressions; null when there were no impressions. */
  posicion: number | null;
}

/** Rows of gsc_daily → totals for a span. */
export function totalesGsc(filas: { clics: number; impresiones: number; posicion: number }[]): Totales {
  let c = 0;
  let i = 0;
  let p = 0;
  for (const f of filas) {
    c += f.clics;
    i += f.impresiones;
    p += f.posicion * f.impresiones;
  }
  return { clics: c, impresiones: i, posicion: i ? Math.round((p / i) * 10) / 10 : null };
}

export interface Movimiento {
  pagina: string;
  antes: number;
  ahora: number;
  diferencia: number;
}

/** Pages ordered by clicks won (ganan) and lost (pierden), from page rows of two periods. */
export function movimientos(actual: Fila[], anterior: Fila[], limite = 5) {
  const suma = (filas: Fila[]) => {
    const m = new Map<string, number>();
    for (const f of filas) m.set(f.page, (m.get(f.page) ?? 0) + f.clicks);
    return m;
  };
  const a = suma(actual);
  const b = suma(anterior);
  const todas: Movimiento[] = [...new Set([...a.keys(), ...b.keys()])].map((pagina) => {
    const ahora = a.get(pagina) ?? 0;
    const antes = b.get(pagina) ?? 0;
    return { pagina, antes, ahora, diferencia: ahora - antes };
  });
  return {
    ganan: todas.filter((x) => x.diferencia > 0).sort((x, y) => y.diferencia - x.diferencia).slice(0, limite),
    pierden: todas.filter((x) => x.diferencia < 0).sort((x, y) => x.diferencia - y.diferencia).slice(0, limite),
  };
}

// ---------- reporte semanal

export interface CambioMedido {
  url: string;
  que: string;
  dia: string;
  resultado: Resultado;
  cambio: number | null;
  /** Google updates that overlap the measured days. */
  actualizaciones?: string[];
}

export interface DatosSemana {
  hoy: string;
  semana: { desde: string; hasta: string; anterior: { desde: string; hasta: string } };
  /** Search Console; null when the site has no Search Console connected. */
  gsc: { actual: Totales; anterior: Totales } | null;
  visitas: { actual: number; anterior: number; ingresos: number; ingresosAnterior: number; moneda: string };
  paginas: { actual: Fila[]; anterior: Fila[] } | null;
  /** Changes whose 28-day measurement came in the last 7 days. */
  medidos: CambioMedido[];
  /** Changes still waiting for their measurement. */
  pendientes: number;
  /** The best next move, from the opportunities. */
  jugada: Accion | null;
  error?: string | null;
}

const RESULTADO = { subio: 'Subió', igual: 'Igual', bajo: 'Bajó', poco_trafico: 'Muy poco tráfico para juzgar' } as const;

export function reporteSemanal(d: DatosSemana): ReporteEntrada {
  const { semana } = d;
  const rango = `${corto(semana.desde)} al ${corto(semana.hasta)}`;
  const bloques: Record<string, unknown>[] = [];

  const cifras: Record<string, unknown>[] = [];
  if (d.gsc) {
    const c = cambioPct(d.gsc.anterior.clics, d.gsc.actual.clics);
    const i = cambioPct(d.gsc.anterior.impresiones, d.gsc.actual.impresiones);
    cifras.push({ etiqueta: 'Clics de Google', valor: fmt(d.gsc.actual.clics), detalle: pct(c), tono: tono(c) });
    cifras.push({ etiqueta: 'Apariciones en Google', valor: fmt(d.gsc.actual.impresiones), detalle: pct(i), tono: tono(i) });
    if (d.gsc.actual.posicion !== null) {
      const antes = d.gsc.anterior.posicion;
      const dif = antes === null ? null : Math.round((d.gsc.actual.posicion - antes) * 10) / 10;
      cifras.push({
        etiqueta: 'Posición media',
        valor: String(d.gsc.actual.posicion),
        detalle: dif === null ? 'sin semana anterior' : dif === 0 ? 'igual que la semana anterior' : `${dif < 0 ? 'subió' : 'bajó'} ${Math.abs(dif)} lugares`,
        tono: dif === null || dif === 0 ? 'nota' : dif < 0 ? 'bien' : 'mal',
      });
    }
  }
  const v = cambioPct(d.visitas.anterior, d.visitas.actual);
  cifras.push({ etiqueta: 'Visitas (todas las fuentes)', valor: fmt(d.visitas.actual), detalle: pct(v), tono: tono(v) });
  if (d.visitas.ingresos || d.visitas.ingresosAnterior) {
    const r = cambioPct(d.visitas.ingresosAnterior, d.visitas.ingresos);
    cifras.push({ etiqueta: 'Ingresos', valor: `${fmt(Math.round(d.visitas.ingresos))} ${d.visitas.moneda}`, detalle: pct(r), tono: tono(r) });
  }
  bloques.push({ tipo: 'cifras', titulo: `La semana del ${rango}`, items: cifras });

  if (!d.gsc) {
    bloques.push({
      tipo: 'texto',
      tono: 'alerta',
      titulo: 'Falta Search Console',
      texto: `Sin Search Console este reporte solo trae visitas e ingresos. ${d.error ?? 'Hay que conectar la propiedad del sitio en Ajustes.'}`,
    });
  }

  if (d.paginas) {
    const m = movimientos(d.paginas.actual, d.paginas.anterior);
    const filas = (xs: Movimiento[]) => xs.map((x) => [x.pagina, x.antes, x.ahora, `${x.diferencia > 0 ? '+' : ''}${x.diferencia}`]);
    if (m.ganan.length) bloques.push({ tipo: 'tabla', titulo: 'Lo que ganó', columnas: ['Página', 'Clics antes', 'Clics ahora', 'Diferencia'], filas: filas(m.ganan) });
    if (m.pierden.length) bloques.push({ tipo: 'tabla', titulo: 'Lo que bajó', columnas: ['Página', 'Clics antes', 'Clics ahora', 'Diferencia'], filas: filas(m.pierden) });
    if (!m.ganan.length && !m.pierden.length) bloques.push({ tipo: 'texto', tono: 'nota', titulo: 'Páginas', texto: 'Ninguna página se movió contra la semana anterior.' });
  }

  if (d.medidos.length) {
    bloques.push({
      tipo: 'pasos',
      titulo: '¿Funcionaron los cambios?',
      texto: 'Cada cambio se mide 28 días antes contra 28 días después.',
      items: d.medidos.map((x) => ({
        titulo: `${RESULTADO[x.resultado]}: ${x.url}`,
        // No "estado": the result already leads the title (Subió / Igual / Bajó / Muy poco tráfico).
        texto: `${x.que} (salió el ${corto(x.dia)}${x.cambio !== null && x.resultado !== 'poco_trafico' ? `, ${x.cambio > 0 ? '+' : ''}${x.cambio}%` : ''})${x.actualizaciones?.length ? `. Ojo: en esas fechas hubo ${x.actualizaciones.join(' y ')} de Google; el resultado puede ser de Google y no del cambio.` : ''}`,
      })),
      pie: d.pendientes ? `${d.pendientes === 1 ? 'Otro cambio todavía no cumple' : `Otros ${d.pendientes} cambios todavía no cumplen`} 28 días.` : undefined,
    });
  } else {
    bloques.push({
      tipo: 'texto',
      tono: 'nota',
      titulo: '¿Funcionaron los cambios?',
      texto: d.pendientes ? `Esta semana no se terminó de medir ninguno; ${plural(d.pendientes, 'cambio todavía no cumple', 'cambios todavía no cumplen')} 28 días.` : 'No hay cambios registrados para medir. Cada cambio se registra en POST /api/v1/seo/cambios y se mide solo a los 28 días.',
    });
  }

  bloques.push(
    d.jugada
      ? { tipo: 'texto', tono: 'bien', titulo: 'La jugada de esta semana', texto: d.jugada.que, pie: `Hasta ${fmt(d.jugada.clicsExtra)} clics más en 28 días si funciona (estimado con la curva de clics del propio sitio, no promesa).` }
      : { tipo: 'texto', tono: 'nota', titulo: 'La jugada de esta semana', texto: 'No hay oportunidades nuevas en Search Console. Lo que sigue es contenido nuevo: el plan de artículos.' },
  );

  const partes = [d.gsc ? `${fmt(d.gsc.actual.clics)} clics de Google (${pct(cambioPct(d.gsc.anterior.clics, d.gsc.actual.clics))})` : null, `${fmt(d.visitas.actual)} visitas`].filter(Boolean);
  return {
    tipo: 'semanal',
    titulo: tituloDelPeriodo('reporte_semanal', d.hoy),
    fecha: d.hoy,
    resumen: `${partes.join(' y ')}.${d.jugada ? ` La jugada: ${d.jugada.que}` : ''}`.slice(0, 1200),
    fuentes: `Search Console y Minilytics, ${semana.desde} a ${semana.hasta} contra ${semana.anterior.desde} a ${semana.anterior.hasta}.`,
    bloques,
  };
}

// ---------- plan del mes

export interface Oportunidades {
  casiPrimera: Accion[];
  ctrBajo: Accion[];
  seApagan: Accion[];
  canibalizacion: Accion[];
}

const NOMBRE_TIPO: Record<Accion['tipo'], string> = {
  casi_primera: 'Casi en primera',
  ctr_bajo: 'Título sin clics',
  se_apaga: 'Se apaga',
  canibalizacion: 'Compiten',
};

/**
 * The month's moves: a mix so one type doesn't eat the plan (up to 3 close-to-top, 2 low-CTR,
 * 2 decaying, 1 cannibalization), skipping pages that already have a change being measured, then
 * filled up to `cuantas` with the best leftovers. Ordered by clicks they can bring. When the site says who
 * buys, buyer moves go first whatever their type, and what never buys (level 0) stays out.
 */
export function escogerJugadas(o: Oportunidades, enMedicion: Set<string> = new Set(), cuantas = 8): Accion[] {
  const libre = (a: Accion) => a.nivel !== 0 && (!a.pagina || !enMedicion.has(a.pagina));
  const todas = [...o.casiPrimera, ...o.ctrBajo, ...o.seApagan, ...o.canibalizacion];
  const cupo: [Accion[], number][] = [
    [o.casiPrimera, 3],
    [o.ctrBajo, 2],
    [o.seApagan, 2],
    [o.canibalizacion, 1],
  ];
  const elegidas: Accion[] = [];
  const usadas = new Set<string>();
  const llave = (a: Accion) => `${a.tipo}:${a.clave}`;
  for (const a of todas.filter((x) => libre(x) && (x.nivel ?? 1) >= 2).sort(porValor).slice(0, cuantas)) (elegidas.push(a), usadas.add(llave(a)));
  for (const [lista, n] of cupo) for (const a of lista.filter(libre).slice(0, n)) if (!usadas.has(llave(a))) (elegidas.push(a), usadas.add(llave(a)));
  const resto = todas.filter((a) => libre(a) && !usadas.has(llave(a))).sort(porValor);
  for (const a of resto) {
    if (elegidas.length >= cuantas) break;
    elegidas.push(a);
    usadas.add(llave(a));
  }
  return elegidas.sort(porValor).slice(0, cuantas);
}

export function planDelMes(d: { hoy: string; mes: string; oportunidades: Oportunidades; enMedicion?: Set<string>; dias?: number }): ReporteEntrada {
  const o = d.oportunidades;
  const jugadas = escogerJugadas(o, d.enMedicion);
  const posibles = jugadas.reduce((s, a) => s + a.clicsExtra, 0);
  const bloques: Record<string, unknown>[] = [
    {
      tipo: 'cifras',
      titulo: 'Lo que hay para trabajar',
      items: [
        { etiqueta: 'Búsquedas casi en primera', valor: fmt(o.casiPrimera.length), detalle: 'posiciones 4 a 20' },
        { etiqueta: 'Títulos sin clics', valor: fmt(o.ctrBajo.length), detalle: 'en primera página, CTR bajo' },
        { etiqueta: 'Páginas que se apagan', valor: fmt(o.seApagan.length), detalle: 'vs los 28 días anteriores', tono: o.seApagan.length ? 'alerta' : undefined },
        { etiqueta: 'Clics posibles del plan', valor: fmt(posibles), detalle: 'si las 8 jugadas funcionan', tono: 'bien' },
      ],
    },
  ];
  if (jugadas.length) {
    bloques.push({
      tipo: 'pasos',
      titulo: `Las ${jugadas.length} jugadas de ${nombreMes(d.mes)}`,
      texto: `${jugadas.some((a) => (a.nivel ?? 1) >= 2) ? 'Primero lo que busca tu cliente ideal, luego lo que más clics puede dar.' : 'De la que más clics puede dar a la que menos.'} Cada una se registra como cambio al hacerla y se mide sola a los 28 días.`,
      items: jugadas.map((a) => ({ titulo: `${NOMBRE_TIPO[a.tipo]}: ${a.busqueda ?? a.pagina ?? a.clave}`, texto: `${a.que} Hasta ${fmt(a.clicsExtra)} clics más.`, estado: 'espera' })),
    });
    bloques.push({
      tipo: 'tabla',
      titulo: 'El detalle',
      columnas: ['Tipo', 'Búsqueda', 'Página', 'Clics posibles'],
      filas: jugadas.map((a) => [NOMBRE_TIPO[a.tipo], a.busqueda ?? '—', a.pagina ?? '—', a.clicsExtra]),
    });
  } else {
    bloques.push({ tipo: 'texto', tono: 'nota', titulo: 'Sin jugadas este mes', texto: 'Search Console no muestra oportunidades nuevas (o ya están todas descartadas o en medición). El mes va para contenido nuevo.' });
  }
  return {
    tipo: 'plan_mes',
    titulo: `Plan de ${nombreMes(d.mes)}`, // = tituloDelPeriodo('plan_mes', hoy)
    fecha: d.hoy,
    resumen: jugadas.length
      ? `${jugadas.length} jugadas sacadas de Search Console, con hasta ${fmt(posibles)} clics más en 28 días si funcionan. Empieza por: ${jugadas[0].que}`.slice(0, 1200)
      : 'Search Console no muestra oportunidades nuevas este mes.',
    fuentes: `Search Console, últimos ${d.dias ?? 28} días contra los ${d.dias ?? 28} anteriores. Los clics posibles se estiman con la curva de clics del propio sitio.`,
    bloques,
  };
}

// ---------- calendario del mes

export interface Evento {
  dia: string;
  titulo: string;
  tipo: 'jugada' | 'articulo' | 'reporte' | 'medicion';
  detalle?: string;
}

/**
 * Spreads the month: the weekly report every Wednesday (when n8n runs it), two moves per week on Tuesday and
 * Thursday (best first), articles of the SEO plan on the Friday of their week ("Semana 2" → the
 * second week), and the day each registered change gets measured. Only days inside the month.
 */
export function armarCalendario(d: {
  mes: string;
  desde?: string;
  jugadas: { titulo: string; detalle?: string }[];
  articulos: { titulo: string; semana?: string }[];
  mediciones: { url: string; dia: string }[];
}): Evento[] {
  const { desde, hasta } = diasDelMes(d.mes);
  const inicio = d.desde && d.desde > desde ? d.desde : desde;
  const dias: string[] = [];
  for (let x = inicio; x <= hasta; x = sumar(x, 1)) dias.push(x);
  const eventos: Evento[] = [];
  for (const x of dias) if (diaSemana(x) === 3) eventos.push({ dia: x, titulo: 'Reporte semanal', tipo: 'reporte', detalle: 'Llega solo a Reportes' });

  const huecos = dias.filter((x) => diaSemana(x) === 2 || diaSemana(x) === 4);
  d.jugadas.forEach((j, i) => {
    if (huecos[i]) eventos.push({ dia: huecos[i], titulo: j.titulo, tipo: 'jugada', detalle: j.detalle });
  });

  const viernes = dias.filter((x) => diaSemana(x) === 5);
  let libre = 0;
  for (const a of d.articulos) {
    const n = Number(/(\d+)/.exec(a.semana ?? '')?.[1]);
    const dia = Number.isFinite(n) && n >= 1 && viernes[n - 1] ? viernes[n - 1] : viernes[libre++ % Math.max(1, viernes.length)];
    if (dia) eventos.push({ dia, titulo: a.titulo, tipo: 'articulo', detalle: a.semana });
  }

  for (const m of d.mediciones) if (m.dia >= inicio && m.dia <= hasta) eventos.push({ dia: m.dia, titulo: `Medir ${m.url}`, tipo: 'medicion', detalle: '28 días después del cambio' });
  const orden = { reporte: 0, jugada: 1, articulo: 2, medicion: 3 } as const;
  return eventos.sort((a, b) => a.dia.localeCompare(b.dia) || orden[a.tipo] - orden[b.tipo]);
}

export function calendarioDelMes(d: { hoy: string; mes: string; eventos: Evento[]; planId?: string | null }): ReporteEntrada {
  const cuenta = (t: Evento['tipo']) => d.eventos.filter((e) => e.tipo === t).length;
  return {
    tipo: 'calendario',
    titulo: `Calendario de ${nombreMes(d.mes)}`, // = tituloDelPeriodo('calendario_mes', hoy)
    fecha: d.hoy,
    resumen: `${plural(cuenta('jugada'), 'jugada', 'jugadas')}, ${plural(cuenta('articulo'), 'artículo', 'artículos')}, ${plural(cuenta('reporte'), 'reporte semanal', 'reportes semanales')} y ${plural(cuenta('medicion'), 'medición', 'mediciones')} en el mes.`,
    fuentes: d.planId ? 'El plan del mes y el plan SEO del sitio.' : 'Search Console (no había plan del mes guardado) y el plan SEO del sitio.',
    bloques: [
      { tipo: 'calendario', titulo: nombreMes(d.mes)[0].toUpperCase() + nombreMes(d.mes).slice(1), mes: d.mes, items: d.eventos },
      ...(cuenta('jugada') ? [] : [{ tipo: 'texto', tono: 'nota', texto: 'No hay jugadas para el mes: corre primero el plan del mes o revisa que Search Console esté conectado.' }]),
    ],
  };
}

// ---------- la tarjeta «Lo que sigue»

export interface Cuentas {
  casi_primera: number | null;
  ctr_bajo: number | null;
  se_apaga: number | null;
  canibalizacion: number | null;
  /** Days since the last weekly report; null = never. */
  diasSinSemanal: number | null;
  /** Whether this month already has a plan. */
  hayPlanMes: boolean;
}

/** What to do next: a missing plan first, then the weekly report if it's late, then the biggest list. */
export function loQueSigue(c: Cuentas): FlujoId {
  if (!c.hayPlanMes) return 'plan_mes';
  if (c.diasSinSemanal === null || c.diasSinSemanal > 7) return 'reporte_semanal';
  const listas: [FlujoId, number][] = [
    ['casi_primera', c.casi_primera ?? 0],
    ['se_apaga', c.se_apaga ?? 0],
    ['ctr_bajo', c.ctr_bajo ?? 0],
    ['canibalizacion', c.canibalizacion ?? 0],
  ];
  const [mejor] = listas.sort((a, b) => b[1] - a[1]);
  return mejor[1] > 0 ? mejor[0] : 'calendario_mes';
}
