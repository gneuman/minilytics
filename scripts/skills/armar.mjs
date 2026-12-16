// Arma src/worker/timon-skills.gen.ts desde skills/timon/*.md y src/worker/starter-skills.gen.ts desde
// skills/starter/*.md (AutoridadPro Starter, GRO-1199): el MCP las entrega como prompts.
// Uso: node scripts/skills/armar.mjs        (escribe)
//      node scripts/skills/armar.mjs --check (falla si el archivo generado no está al día)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const carpeta = join(raiz, 'skills', 'timon');
const salida = join(raiz, 'src', 'worker', 'timon-skills.gen.ts');

// Orden en que salen en prompts/list: la puerta primero, luego las cuatro partes, las rutinas y la lista de EEAT.
const ORDEN = ['SKILL.md', 'tecnico.md', 'desarrollo.md', 'creacion.md', 'autoridad.md', 'marca.md', 'rutinas.md', 'eeat.md', 'visibilidad.md'];

// AutoridadPro Starter: la puerta y los 5 pasos de «Una llamada, una semana», en orden.
const carpetaStarter = join(raiz, 'skills', 'starter');
const salidaStarter = join(raiz, 'src', 'worker', 'starter-skills.gen.ts');
const ORDEN_STARTER = ['SKILL.md', 'viernes.md', 'estrellas.md', 'video-largo.md', 'semana.md', 'programar.md'];

export function leer(archivo, dir = carpeta) {
  const crudo = readFileSync(join(dir, archivo), 'utf8').replace(/\r\n/g, '\n');
  const m = crudo.match(/^---\n([\s\S]*?)\n---\n+([\s\S]*)$/);
  if (!m) throw new Error(`${archivo}: falta el frontmatter`);
  const campo = (k) => m[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim();
  const name = campo('name');
  const description = campo('description');
  if (!name || !description) throw new Error(`${archivo}: falta name o description`);
  return { archivo, name, description, cuerpo: m[2].trim() };
}

export function armar() {
  const sobran = readdirSync(carpeta).filter((f) => f.endsWith('.md') && !ORDEN.includes(f));
  if (sobran.length) throw new Error(`Agrega a ORDEN: ${sobran.join(', ')}`);
  const skills = ORDEN.map((f) => leer(f));
  const eeat = skills.find((s) => s.name === 'timon_eeat').cuerpo;
  const corto = eeat.match(/<!-- corto -->\n([\s\S]*?)\n<!-- \/corto -->/)?.[1].trim();
  if (!corto) throw new Error('eeat.md: falta la sección <!-- corto -->');
  const completo = eeat.replace(/<!-- \/?corto -->\n?/g, '').trim();
  const prompts = skills.map((s) => {
    const text = s.cuerpo.replaceAll('{{eeat-corto}}', corto).replaceAll('{{eeat}}', completo).replace(/<!-- \/?corto -->\n?/g, '');
    if (/\{\{[^}]+\}\}/.test(text)) throw new Error(`${s.archivo}: marcador sin resolver`);
    const title = text.match(/^# (.+)$/m)?.[1] ?? s.name;
    return { name: s.name, title, description: s.description, text };
  });
  return `// GENERADO por scripts/skills/armar.mjs desde skills/timon/*.md. No lo edites a mano.\n\nexport const TIMON_PROMPTS = ${JSON.stringify(prompts, null, 2)} as const;\n`;
}

export function armarStarter() {
  const sobran = readdirSync(carpetaStarter).filter((f) => f.endsWith('.md') && !ORDEN_STARTER.includes(f));
  if (sobran.length) throw new Error(`Agrega a ORDEN_STARTER: ${sobran.join(', ')}`);
  const prompts = ORDEN_STARTER.map((f) => leer(f, carpetaStarter)).map((s) => {
    if (/\{\{[^}]+\}\}/.test(s.cuerpo)) throw new Error(`starter/${s.archivo}: marcador sin resolver`);
    const title = s.cuerpo.match(/^# (.+)$/m)?.[1] ?? s.name;
    return { name: s.name, title, description: s.description, text: s.cuerpo };
  });
  return `// GENERADO por scripts/skills/armar.mjs desde skills/starter/*.md. No lo edites a mano.\n\nexport const STARTER_PROMPTS = ${JSON.stringify(prompts, null, 2)} as const;\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [archivo, nuevo] of [[salida, armar()], [salidaStarter, armarStarter()]]) {
    const corto = archivo.slice(raiz.length + 1);
    if (process.argv.includes('--check')) {
      const actual = readFileSync(archivo, 'utf8');
      if (actual !== nuevo) {
        console.error(`${corto} no está al día: corre node scripts/skills/armar.mjs`);
        process.exit(1);
      }
      console.log(`${corto} al día`);
    } else {
      writeFileSync(archivo, nuevo);
      console.log(`Escrito ${corto}`);
    }
  }
}
