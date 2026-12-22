/**
 * El bucle de Timón: de todo lo que Minilytics ya sabe de un sitio, el único paso que toca ahora y
 * hasta 5 trabajos, cada uno con quién lo hace (Timón o una persona del equipo). La idea del bucle
 * viene de seoskill.dev (`seo_next`); el código es nuestro.
 *
 * Orden de los pasos:
 *  1. contexto     Sin contexto del negocio, o con más de 90 días: escribirlo primero.
 *  2. desbloquear  Páginas que Google no puede leer o indexar (etiqueta «arreglar»).
 *  3. ia           El sitio está abajo del nivel 4 de 5 para la IA: los arreglos que faltan, en orden (los mide
 *                  el revisor de gabrielneuman.com/artefactos/lee-tu-sitio-la-ia/, gratis).
 *  4. mejorar      Oportunidades de Search Console en páginas que ya posicionan, primero las del comprador.
 *  5. crear        Artículos del plan por aprobar o por escribir; si no hay plan, hacerlo.
 *
 * Una página cambiada hace menos de 28 días va al final, con el día del cambio: todavía se está midiendo.
 */

import { porValor, type Nivel } from './comprador';

export type Paso = 'contexto' | 'desbloquear' | 'ia' | 'mejorar' | 'crear';
export type Quien = 'timon' | 'persona';

export interface Trabajo {
  /** Estable entre corridas: sirve para descartar o marcar. */
  id: string;
  tipo: string;
  quien: Quien;
  que: string;
  porque: string;
  url?: string;
  /** Por qué va al final, cuando aplica. */
  nota?: string;
}

export interface Entrada {
  hoy: number;
  contexto: { texto: string; actualizado: number } | null;
  indexacion: { url: string; etiqueta: string; razon: string }[];
  oportunidades: { tipo: string; clave: string; pagina: string | null; busqueda: string | null; que: string; clicsExtra: number; nivel?: Nivel; datos?: Record<string, unknown> }[];
  /** Cambios registrados (seo_cambios): url y día ISO. */
  cambios: { url: string; dia: string }[];
  /** Artículos de los planes en borrador, con cambios o aprobados. */
  articulos: { n: number; titulo: string; estado: string; plan?: string }[];
  /** Hay al menos un plan del mes. */
  hayPlan: boolean;
  /** Por qué no hay datos de Search Console, si no los hay. */
  errorGsc?: string | null;
  /** Qué tan listo está el sitio para la IA (0 a 5) y lo que le falta, en orden. null = no se pudo revisar. */
  ia?: ListoIa | null;
}

export interface ListoIa {
  nivel: number;
  nombre: string;
  faltan: { id: string; t: string; no: string; fix: string; peldano: number }[];
}

/** El nivel que se le pide a todo sitio: la IA lo encuentra. El 5 (acciones para agentes) solo si vende en línea. */
export const NIVEL_IA = 4;
/** Lo que decide el dueño, no un agente: a qué bots deja entrar y qué permite hacer con su contenido. */
const IA_PERSONA = new Set(['bots-ia', 'content-signal', 'reglas-ia']);

export interface Siguiente {
  paso: Paso;
  titulo: string;
  porque: string;
  trabajos: Trabajo[];
  /** Lo que viene después de este paso, en una línea. */
  luego: string;
}

const DIA = 86_400_000;
export const DIAS_CONTEXTO = 90;
export const DIAS_MEDICION = 28;
const MAX = 5;

const ruta = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u.split('?')[0];
  }
};

/** Pages changed in the last 28 days, with the most recent day of change. */
export function recientes(cambios: Entrada['cambios'], hoy: number): Map<string, string> {
  const limite = new Date(hoy - DIAS_MEDICION * DIA).toISOString().slice(0, 10);
  const out = new Map<string, string>();
  for (const c of cambios) {
    if (c.dia < limite) continue;
    const r = ruta(c.url);
    if (!out.has(r) || out.get(r)! < c.dia) out.set(r, c.dia);
  }
  return out;
}

/** Puts jobs on pages still being measured last, with a note, and keeps at most 5. */
function ordenar(trabajos: Trabajo[], recientesMap: Map<string, string>): Trabajo[] {
  const libres: Trabajo[] = [];
  const midiendo: Trabajo[] = [];
  for (const t of trabajos) {
    const dia = t.url ? recientesMap.get(ruta(t.url)) : undefined;
    if (dia) midiendo.push({ ...t, nota: `Cambió el ${dia}: se está midiendo, tócala solo si hay una buena razón` });
    else libres.push(t);
  }
  return [...libres, ...midiendo].slice(0, MAX);
}

export function siguiente(e: Entrada): Siguiente {
  const rec = recientes(e.cambios, e.hoy);

  // 1. Contexto del negocio
  const viejo = e.contexto && e.hoy - e.contexto.actualizado > DIAS_CONTEXTO * DIA;
  if (!e.contexto || !e.contexto.texto.trim() || viejo) {
    return {
      paso: 'contexto',
      titulo: viejo ? 'Actualizar el contexto del negocio' : 'Escribir el contexto del negocio',
      porque: viejo
        ? `El contexto tiene más de ${DIAS_CONTEXTO} días. Todo lo demás se ordena con él.`
        : 'Sin saber qué vende el sitio y a quién, cualquier sugerencia es a ciegas.',
      trabajos: [
        {
          id: 'contexto',
          tipo: 'contexto',
          quien: 'timon',
          que: 'Proponer el contexto leyendo el sitio: qué vende, a quién, páginas de conversión, competidores y metas',
          porque: 'Timón lo arma; una persona solo lo corrige',
        },
        {
          id: 'contexto:aprobar',
          tipo: 'contexto',
          quien: 'persona',
          que: 'Revisar y aprobar el contexto del negocio',
          porque: 'Lo que vende y a quién lo decide el dueño',
        },
      ],
      luego: 'Después: desbloquear páginas que Google no puede leer.',
    };
  }

  // 2. Desbloquear
  const arreglar = e.indexacion.filter((x) => x.etiqueta === 'arreglar');
  if (arreglar.length) {
    const trabajos = arreglar.map<Trabajo>((x) => {
      const es404 = /404/.test(x.razon);
      return {
        id: `indexacion:${ruta(x.url)}`,
        tipo: 'indexacion',
        quien: es404 ? 'persona' : 'timon',
        que: es404 ? `Aprobar a dónde redirigir ${ruta(x.url)}` : `Arreglar ${ruta(x.url)}`,
        porque: x.razon,
        url: x.url,
      };
    });
    return {
      paso: 'desbloquear',
      titulo: 'Desbloquear las páginas que Google no puede leer',
      porque: `${arreglar.length} ${arreglar.length === 1 ? 'página importante tiene' : 'páginas importantes tienen'} un problema de indexación. Mejorar lo demás no sirve si Google no las ve.`,
      trabajos: ordenar(trabajos, rec),
      luego: 'Después: que la IA encuentre y recomiende el sitio.',
    };
  }

  // 3. Listo para la IA
  if (e.ia && e.ia.nivel < NIVEL_IA) {
    const ia = e.ia;
    const trabajos = ia.faltan
      .filter((f) => f.peldano < NIVEL_IA)
      .map<Trabajo>((f) => ({
        id: `ia:${f.id}`,
        tipo: 'ia',
        quien: IA_PERSONA.has(f.id) ? 'persona' : 'timon',
        que: IA_PERSONA.has(f.id) ? `Decidir: ${f.t}` : `Arreglar: ${f.t}`,
        porque: `${f.no} Arreglo: ${f.fix}`,
      }));
    return {
      paso: 'ia',
      titulo: 'Que la IA encuentre y recomiende el sitio',
      porque: `Para la IA el sitio está en el nivel ${ia.nivel} de 5 («${ia.nombre}»). Abajo del ${NIVEL_IA}, ChatGPT, Claude y Perplexity no lo leen bien ni lo citan, y eso es autoridad que se pierde.`,
      trabajos: trabajos.slice(0, MAX),
      luego: 'Después: mejorar las páginas que ya posicionan.',
    };
  }

  // 4. Mejorar lo que ya posiciona
  // What never buys here (level 0) is not work: better to write for the customer.
  const utiles = e.oportunidades.filter((o) => o.nivel !== 0);
  if (utiles.length) {
    const trabajos = utiles
      .sort(porValor)
      .map<Trabajo>((o) => ({
        id: `${o.tipo}:${o.clave}`,
        tipo: o.tipo,
        quien: 'timon',
        que: o.que,
        porque: o.busqueda ? `Búsqueda: «${o.busqueda}»` : 'Lo dice Search Console',
        url: o.pagina ?? undefined,
      }));
    return {
      paso: 'mejorar',
      titulo: 'Mejorar las páginas que ya están cerca',
      porque: 'Es lo más rápido: Google ya las muestra, falta que les den clic o que suban unos lugares.',
      trabajos: ordenar(trabajos, rec),
      luego: 'Después: artículos nuevos del plan del mes.',
    };
  }

  // 5. Crear
  const porAprobar = e.articulos.filter((a) => a.estado === 'borrador' || a.estado === 'cambios');
  const aprobados = e.articulos.filter((a) => a.estado === 'aprobado');
  const trabajos: Trabajo[] = [
    ...porAprobar.map<Trabajo>((a) => ({
      id: `articulo:${a.n}`,
      tipo: 'articulo',
      quien: 'persona',
      que: `Aprobar el artículo #${a.n}: ${a.titulo}`,
      porque: a.estado === 'cambios' ? 'Ya tiene los cambios que pediste' : 'Está listo para revisar',
    })),
    ...aprobados.map<Trabajo>((a) => ({
      id: `articulo:${a.n}`,
      tipo: 'articulo',
      quien: 'timon',
      que: `Publicar y distribuir el artículo #${a.n}: ${a.titulo}`,
      porque: 'Ya está aprobado',
    })),
  ];
  if (!trabajos.length) {
    trabajos.push({
      id: e.hayPlan ? 'plan:siguiente' : 'plan:nuevo',
      tipo: 'plan',
      quien: 'timon',
      que: e.hayPlan ? 'Escribir el siguiente artículo del plan' : 'Hacer el plan del mes (flujo «Plan del mes»)',
      porque: e.hayPlan ? 'No hay artículos esperando' : 'No hay plan de artículos para este sitio',
    });
  }
  return {
    paso: 'crear',
    titulo: 'Crear páginas nuevas para lo que buscan tus clientes',
    porque: e.errorGsc
      ? `Sin datos de Search Console (${e.errorGsc}), el trabajo es crear contenido del plan.`
      : 'No hay páginas trabadas ni oportunidades abiertas: toca crear.',
    trabajos: trabajos.slice(0, MAX),
    luego: 'Cada cambio se mide a los 28 días. La semana que entra, el bucle vuelve a empezar.',
  };
}
