/**
 * Google AI Overviews and AI Mode, from Search Console's «Generative AI» report (GRO-1101).
 * The Search Analytics API doesn't expose it (checked 2026-12-02), so it arrives from the report's
 * export (CSV files: Chart.csv by date and Pages.csv by page, in English or Spanish). Pure parsing.
 */

/** RFC 4180-ish CSV: quotes, doubled quotes, commas or semicolons, BOM. */
export function parseCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, '');
  const primera = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = (primera.match(/;/g)?.length ?? 0) > (primera.match(/,/g)?.length ?? 0) ? ';' : ',';
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"' && t[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (ch === '"') comillas = false;
      else celda += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) {
      fila.push(celda);
      celda = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda);
      if (fila.some((c) => c.trim())) filas.push(fila);
      fila = [];
      celda = '';
    } else celda += ch;
  }
  fila.push(celda);
  if (fila.some((c) => c.trim())) filas.push(fila);
  return filas;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const col = (cabeza: string[], re: RegExp) => cabeza.findIndex((h) => re.test(sinAcentos(h)));

/** "1,234" / "1.234" / "1 234" → 1234. Counts are whole numbers, so every separator goes. */
export const entero = (s: string | undefined): number => {
  const n = Number(String(s ?? '').replace(/[^\d-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const MESES: Record<string, number> = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, oct: 10, nov: 11, dec: 12, dic: 12 };

/** "2026-11-30", "11/30/2026", "30/11/2026", "Nov 30, 2026", "30 nov 2026" → "2026-11-30" (null if not a date). */
export function fecha(s: string): string | null {
  const x = sinAcentos(s).replace(/\./g, '');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(x);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(x);
  if (m) return +m[1] > 12 ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
  m = /^([a-z]{3})[a-z]* (\d{1,2}),? (\d{4})$/.exec(x);
  if (m && MESES[m[1]]) return iso(+m[3], MESES[m[1]], +m[2]);
  m = /^(\d{1,2}) (?:de )?([a-z]{3})[a-z]*,? (?:de )?(\d{4})$/.exec(x);
  if (m && MESES[m[2]]) return iso(+m[3], MESES[m[2]], +m[1]);
  return null;
}
const iso = (y: number, mo: number, d: number) =>
  mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;

export interface ExportIa {
  diario: { fecha: string; clics: number; impresiones: number }[];
  paginas: { pagina: string; clics: number; impresiones: number }[];
  desde: string | null;
  hasta: string | null;
  /** Files that were read, and those skipped (Countries, Devices, Filters…). */
  leidos: string[];
  ignorados: string[];
}

/** Reads every file of the export; decides what each one is by its header, not its name. */
export function leerExport(archivos: { nombre: string; texto: string }[]): ExportIa {
  const out: ExportIa = { diario: [], paginas: [], desde: null, hasta: null, leidos: [], ignorados: [] };
  const porFecha = new Map<string, { clics: number; impresiones: number }>();
  const porPagina = new Map<string, { clics: number; impresiones: number }>();
  for (const a of archivos) {
    const [cabeza, ...filas] = parseCsv(a.texto);
    if (!cabeza) {
      out.ignorados.push(a.nombre);
      continue;
    }
    const iClics = col(cabeza, /^(clicks|clics)$/);
    const iImp = col(cabeza, /^(impressions|impresiones)$/);
    const iFecha = col(cabeza, /^(date|fecha)$/);
    const iPagina = col(cabeza, /(page|pagina|url)/);
    if (iClics < 0 && iImp < 0) {
      out.ignorados.push(a.nombre);
      continue;
    }
    if (iFecha >= 0) {
      for (const f of filas) {
        const d = fecha(f[iFecha] ?? '');
        if (d) porFecha.set(d, { clics: entero(f[iClics]), impresiones: entero(f[iImp]) });
      }
      out.leidos.push(a.nombre);
    } else if (iPagina >= 0) {
      for (const f of filas) {
        const p = (f[iPagina] ?? '').trim();
        if (/^https?:\/\//.test(p)) porPagina.set(p, { clics: entero(f[iClics]), impresiones: entero(f[iImp]) });
      }
      out.leidos.push(a.nombre);
    } else out.ignorados.push(a.nombre);
  }
  out.diario = [...porFecha.entries()].map(([fecha, v]) => ({ fecha, ...v })).sort((a, b) => a.fecha.localeCompare(b.fecha));
  out.paginas = [...porPagina.entries()].map(([pagina, v]) => ({ pagina, ...v })).sort((a, b) => b.clics - a.clics || b.impresiones - a.impresiones);
  out.desde = out.diario[0]?.fecha ?? null;
  out.hasta = out.diario.at(-1)?.fecha ?? null;
  return out;
}

/** Sums of the last `dias` days that have data, and of the `dias` before them. */
export function ventana(diario: { fecha: string; clics: number; impresiones: number }[], dias = 28) {
  if (!diario.length) return null;
  const fin = new Date(diario.at(-1)!.fecha + 'T00:00:00Z').getTime();
  const corte = (n: number) => new Date(fin - n * 86_400_000).toISOString().slice(0, 10);
  const suma = (de: string, a: string) =>
    diario.filter((d) => d.fecha > de && d.fecha <= a).reduce((s, d) => ({ clics: s.clics + d.clics, impresiones: s.impresiones + d.impresiones }), { clics: 0, impresiones: 0 });
  const actual = suma(corte(dias), corte(0));
  const anterior = suma(corte(2 * dias), corte(dias));
  const hayAnterior = diario.some((d) => d.fecha <= corte(dias));
  return { dias, hasta: corte(0), actual, anterior: hayAnterior ? anterior : null };
}
