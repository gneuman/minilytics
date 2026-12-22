import { useState, type ReactNode } from 'react';

/**
 * A small, safe Markdown viewer for article drafts: headings, paragraphs, lists, quotes, tables, bold, italics,
 * links, inline code and images (shown as a labelled box, since the files live on the site). It builds
 * React elements, never HTML strings, so whatever the agent writes is shown as text, never run.
 * The YAML frontmatter is split off and returned apart, to show as the article's SEO card.
 */
export function separarFrontmatter(md: string): { ficha: Array<[string, string]>; cuerpo: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(md);
  if (!m) return { ficha: [], cuerpo: md };
  const ficha: Array<[string, string]> = [];
  let ultimo: [string, string] | null = null;
  for (const linea of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(linea);
    if (kv) {
      ultimo = [kv[1], kv[2].replace(/^["']|["']$/g, '')];
      ficha.push(ultimo);
    } else if (ultimo && linea.trim()) {
      // List items of a field (faq: - q: … / a: …): one line each, «?» for questions, without the YAML quotes.
      const item = linea.trim().replace(/^-\s*/, '');
      const kv2 = /^(q|a|pregunta|respuesta):\s*(.*)$/.exec(item);
      const valor = (kv2 ? kv2[2] : item).replace(/^["']|["']$/g, '');
      const esPregunta = kv2 && (kv2[1] === 'q' || kv2[1] === 'pregunta');
      ultimo[1] += (ultimo[1] ? '\n' : '') + (esPregunta ? '\n' : '') + valor;
    }
  }
  return { ficha, cuerpo: md.slice(m[0].length) };
}

/**
 * An image of the post: loaded from the site itself (base + /uploads/…) when it is already there, so the
 * draft looks like the page; if it is not uploaded yet, a box that says which image goes there.
 */
export function Imagen({ src, alt, base, local }: { src: string; alt: string; base: string; local?: Local }) {
  const [falla, setFalla] = useState(0);
  const deMinilytics = local?.(src.split('/').pop() ?? '') ?? null;
  const delSitio = src.startsWith('/') && base ? base + src : src;
  // First the copy saved with the draft, then the site; if neither loads, say which image goes there.
  const url = deMinilytics && falla === 0 ? deMinilytics : delSitio;
  if (falla >= (deMinilytics ? 2 : 1) || (!deMinilytics && !/^https?:\/\//.test(url)))
    return (
      <span className="my-2 flex items-center gap-2 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-600">
        🖼{' '}
        <span>
          <b>Imagen (todavía no está en el sitio):</b> {alt || 'sin texto alternativo'} <span className="text-stone-400">({src.split('/').pop()})</span>
        </span>
      </span>
    );
  return (
    <span className="my-3 block">
      <img src={url} alt={alt} loading="lazy" onError={() => setFalla((f) => f + 1)} className="w-full rounded-lg border border-stone-200" />
      {alt && <span className="mt-1 block text-xs text-stone-500">{alt}</span>}
    </span>
  );
}

/** Where a draft image saved in Minilytics is served, by file name (null if it isn't saved there). */
export type Local = (nombre: string) => string | null;

const seguro = (url: string) => /^(https?:\/\/|\/|#|mailto:)/i.test(url);

function enLinea(texto: string, k = 0, base = '', local?: Local): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\*([^*\s][^*]*)\*)|(_([^_\s][^_]*)_)/g;
  let i = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    if (m.index > i) out.push(texto.slice(i, m.index));
    const key = `${k}-${m.index}`;
    if (m[1] && m[1].startsWith('!')) {
      out.push(<Imagen key={key} src={m[3]} alt={m[2]} base={base} local={local} />);
    } else if (m[1]) {
      out.push(
        seguro(m[3]) ? (
          <a key={key} href={m[3].startsWith('/') && base ? base + m[3] : m[3]} target="_blank" rel="noreferrer" className="text-[#c2603f] underline" title={m[3]}>
            {enLinea(m[2], k + 1, base, local)}
          </a>
        ) : (
          <span key={key}>{m[2]}</span>
        ),
      );
    } else if (m[4]) out.push(<strong key={key}>{enLinea(m[5], k + 1, base, local)}</strong>);
    else if (m[6]) out.push(<code key={key} className="rounded bg-stone-100 px-1 text-[0.9em]">{m[7]}</code>);
    else if (m[8]) out.push(<em key={key}>{enLinea(m[9], k + 1, base, local)}</em>);
    else if (m[10]) out.push(<em key={key}>{enLinea(m[11], k + 1, base, local)}</em>);
    i = m.index + m[0].length;
  }
  if (i < texto.length) out.push(texto.slice(i));
  return out;
}

/** The cells of a table row: `| a | b |` → ['a', 'b']. A `\\|` is a bar inside the cell. */
export const celdas = (fila: string) =>
  fila
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'));

/** A table starts where a row is followed by its `| --- | --- |` line with the same number of cells. */
export const esTabla = (lineas: string[], i: number) =>
  !!lineas[i]?.includes('|') &&
  /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lineas[i + 1] ?? '') &&
  lineas[i + 1].includes('|') &&
  celdas(lineas[i]).length === celdas(lineas[i + 1]).length;

/** `base` (e.g. https://www.gabrielneuman.com) turns the post's own links (/diagnostico/) into links to the site. */
export function Markdown({ texto, base = '', local }: { texto: string; base?: string; local?: Local }) {
  const lineas = texto.replace(/\r\n/g, '\n').split('\n');
  const bloques: ReactNode[] = [];
  let i = 0;
  while (i < lineas.length) {
    const l = lineas[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) {
      const nivel = h[1].length;
      const cls = ['', 'text-2xl font-semibold mt-2', 'text-xl font-semibold mt-6', 'text-lg font-semibold mt-5', 'font-semibold mt-4'][nivel];
      bloques.push(
        <div key={i} className={cls} role="heading" aria-level={nivel}>
          {enLinea(h[2], i, base, local)}
        </div>,
      );
      i++;
      continue;
    }
    if (/^```/.test(l)) {
      const code: string[] = [];
      i++;
      while (i < lineas.length && !/^```/.test(lineas[i])) code.push(lineas[i++]);
      i++;
      bloques.push(
        <pre key={i} className="overflow-x-auto rounded-lg bg-stone-100 p-3 text-xs">
          {code.join('\n')}
        </pre>,
      );
      continue;
    }
    if (/^>\s?/.test(l)) {
      const q: string[] = [];
      while (i < lineas.length && /^>\s?/.test(lineas[i])) q.push(lineas[i++].replace(/^>\s?/, ''));
      bloques.push(
        <blockquote key={i} className="border-l-4 border-[#e07b5f] bg-[#fdf1ec] px-4 py-2 text-stone-700">
          {enLinea(q.join(' '), i, base, local)}
        </blockquote>,
      );
      continue;
    }
    if (esTabla(lineas, i)) {
      const cabeza = celdas(l);
      const filas: string[][] = [];
      i += 2;
      while (i < lineas.length && lineas[i].trim() && lineas[i].includes('|')) filas.push(celdas(lineas[i++]));
      // On a phone each row becomes a card with its column names: nothing is cut off or hidden to the right.
      bloques.push(
        <table key={i} className="block w-full text-left text-sm sm:table">
          <thead className="hidden sm:table-header-group">
            <tr className="border-b-2 border-stone-300">
              {cabeza.map((c, j) => (
                <th key={j} className="py-2 pr-4 align-bottom font-semibold">
                  {enLinea(c, i * 1000 + j, base, local)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="block sm:table-row-group">
            {filas.map((f, r) => (
              <tr key={r} className="block border-b border-stone-200 py-3 sm:table-row sm:py-0">
                {cabeza.map((c, j) => (
                  <td key={j} className={`block py-0.5 align-top sm:table-cell sm:py-2.5 sm:pr-4 ${j === 0 ? 'font-semibold' : ''}`}>
                    {j > 0 && <span className="block text-xs text-stone-500 sm:hidden">{c}</span>}
                    {enLinea(f[j] ?? '', i * 1000 + r * 100 + j, base, local)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordenada = /^\s*\d+\./.test(l);
      const items: string[] = [];
      while (i < lineas.length && /^\s*([-*]|\d+\.)\s+/.test(lineas[i])) items.push(lineas[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      const Tag = ordenada ? 'ol' : 'ul';
      bloques.push(
        <Tag key={i} className={`space-y-1 pl-6 ${ordenada ? 'list-decimal' : 'list-disc'}`}>
          {items.map((it, j) => (
            <li key={j}>{enLinea(it, i * 100 + j, base, local)}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    const p: string[] = [];
    while (i < lineas.length && lineas[i].trim() && !esTabla(lineas, i) && !/^(#{1,4}\s|>|```|\s*([-*]|\d+\.)\s+)/.test(lineas[i])) p.push(lineas[i++]);
    if (!p.length) p.push(lineas[i++]);
    bloques.push(
      <p key={i} className="leading-relaxed">
        {enLinea(p.join(' '), i, base, local)}
      </p>,
    );
  }
  return <div className="space-y-4 text-[15px] text-stone-800">{bloques}</div>;
}
