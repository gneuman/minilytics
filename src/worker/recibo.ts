/**
 * The daily spend receipt (INT-2513): what each agent spent on DataForSEO yesterday and how the
 * month goes against the cap. The counter already knows it, so no routine has to write it; n8n
 * calls GET /api/v1/seo/gasto/recibo once a day and delivers `texto` as is.
 */
import type { Env } from './env';
import { gastoPorQuien, presupuesto, type GastoDeQuien } from './lib/dataforseo';
import { startOfDay, tzOffset } from './lib/time';

const ZONA = 'America/Mexico_City';
const DIA = 86_400_000;
/** From this share of the cap on, the receipt opens with the warning. */
export const AVISO = 0.8;
/** The #boti digest cuts each line at 280 characters. */
export const LARGO = 280;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export const diaValido = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s;

export interface Recibo {
  dia: string;
  tope: number;
  ayer: { gasto: number; llamadas: number; deCache: number; porQuien: GastoDeQuien[] };
  mes: { mes: string; gasto: number; llamadas: number; deCache: number; porQuien: GastoDeQuien[] };
  alertas: string[];
  texto: string;
}

const suma = (filas: GastoDeQuien[]) => ({
  gasto: Math.round(filas.reduce((s, f) => s + f.gasto, 0) * 10000) / 10000,
  llamadas: filas.reduce((s, f) => s + f.llamadas, 0),
  deCache: filas.reduce((s, f) => s + f.deCache, 0),
  porQuien: filas,
});
/** Cents, but never "0.00" for something that did cost (nor "<", which Slack reads as a link). */
const usd = (n: number) => (n > 0 && n < 0.01 ? 'menos de 0.01' : n.toFixed(2));
/** The name comes from a header: no Slack links or mentions. */
const nombre = (s: string) => s.replace(/:\/\/|[<>|&*_`~@\s\x00-\x1f]+/g, ' ').trim() || 'sin nombre';

/** Pure: the receipt from the rows of the day and of the month. */
export function armarRecibo(dia: string, tope: number, delDia: GastoDeQuien[], delMes: GastoDeQuien[], delQueMes = dia.slice(0, 7)): Recibo {
  const ayer = suma(delDia);
  const mes = { mes: delQueMes, ...suma(delMes) };
  const pct = (n: number) => Math.floor((n / tope) * 100 + 1e-9);
  const corto = (iso: string) => MESES[Number(iso.slice(5, 7)) - 1];
  const mesCorto = corto(delQueMes);

  const pasados = delMes.filter((f) => f.gasto >= tope * AVISO);
  const alertas = pasados.map((f) => `${nombre(f.quien)} lleva ${pct(f.gasto)} % del tope`);
  if (!pasados.length && mes.gasto >= tope * AVISO) {
    const mayor = delMes[0];
    alertas.push(`entre todos van en ${pct(mes.gasto)} % del tope (${nombre(mayor.quien)}, ${pct(mayor.gasto)} %)`);
  }

  const cabeza =
    (alertas.length ? `⚠️ Datos de SEO: ${alertas.slice(0, 2).join(' y ')}${alertas.length > 2 ? ` y ${alertas.length - 2} más` : ''}. ` : '🧾 Datos de SEO. ') +
    `${mesCorto[0].toUpperCase()}${mesCorto.slice(1)}: ${usd(mes.gasto)} de ${usd(tope)} USD (${pct(mes.gasto)} %). ${Number(dia.slice(8))}-${corto(dia)}: `;
  let detalle = 'sin llamadas.';
  if (delDia.length) {
    const partes = delDia.map((f) => `${nombre(f.quien)} ${usd(f.gasto)} (${f.llamadas} ${f.llamadas === 1 ? 'llamada' : 'llamadas'}, ${f.deCache} de caché)`);
    const total = `${usd(ayer.gasto)} USD · `;
    // As many callers as fit, most expensive first; the rest are counted, never dropped silently.
    let n = partes.length;
    const armar = () => total + [...partes.slice(0, n), ...(n < partes.length ? [`y ${partes.length - n} más`] : [])].join(' · ');
    while (n > 0 && cabeza.length + armar().length > LARGO) n--;
    detalle = armar();
  }
  return { dia, tope, ayer, mes, alertas, texto: (cabeza + detalle).slice(0, LARGO) };
}

/** The receipt of `dia` (default: yesterday in Mexico City). */
export async function recibo(env: Env, dia?: string, now = Date.now()): Promise<Recibo> {
  if (!dia) {
    const ayer = startOfDay(startOfDay(now, ZONA) - DIA / 2, ZONA);
    dia = new Date(ayer + tzOffset(ZONA, ayer)).toISOString().slice(0, 10);
  }
  const mediodia = Date.parse(`${dia}T18:00:00Z`);
  const desde = startOfDay(mediodia, ZONA);
  const hasta = startOfDay(desde + DIA * 1.5, ZONA);
  // The cap counts the UTC month, so the month is the one running when the day ends in Mexico City: the
  // receipt always matches /seo/gasto and on the 1st it already warns about the new month.
  const fin = new Date(hasta - 1);
  const [a, m] = [fin.getUTCFullYear(), fin.getUTCMonth()];
  const [tope, delDia, delMes] = await Promise.all([
    presupuesto(env),
    gastoPorQuien(env, desde, hasta),
    gastoPorQuien(env, Date.UTC(a, m, 1), Date.UTC(a, m + 1, 1)),
  ]);
  return armarRecibo(dia, tope, delDia, delMes, fin.toISOString().slice(0, 7));
}
