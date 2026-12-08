/**
 * Minimal unzip for the browser (Search Console's export is a .zip of CSVs). Reads the central
 * directory, supports stored and deflated entries with DecompressionStream. No dependency.
 */
export async function unzip(buf: ArrayBuffer): Promise<{ nombre: string; datos: Uint8Array }[]> {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('No es un .zip válido');
  const total = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: { nombre: string; datos: Uint8Array }[] = [];
  for (let n = 0; n < total; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const metodo = v.getUint16(p + 10, true);
    const tam = v.getUint32(p + 20, true);
    const largoNombre = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true);
    const comentario = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nombre = new TextDecoder().decode(new Uint8Array(buf, p + 46, largoNombre));
    p += 46 + largoNombre + extra + comentario;
    if (nombre.endsWith('/')) continue;
    const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const crudo = new Uint8Array(buf, inicio, tam);
    if (metodo === 0) out.push({ nombre, datos: crudo });
    else if (metodo === 8) {
      const s = new Blob([crudo]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out.push({ nombre, datos: new Uint8Array(await new Response(s).arrayBuffer()) });
    }
  }
  return out;
}

/** Every CSV inside the picked files (zips are opened), as text. */
export async function leerCsvs(files: FileList | File[]): Promise<{ nombre: string; texto: string }[]> {
  const out: { nombre: string; texto: string }[] = [];
  for (const f of Array.from(files)) {
    if (/\.zip$/i.test(f.name)) {
      for (const e of await unzip(await f.arrayBuffer())) if (/\.csv$/i.test(e.nombre)) out.push({ nombre: e.nombre, texto: new TextDecoder().decode(e.datos) });
    } else out.push({ nombre: f.name, texto: await f.text() });
  }
  return out;
}
