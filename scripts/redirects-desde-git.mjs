#!/usr/bin/env node
/**
 * Saca los redirects 301 de un archivo `_redirects` de un repo de sitio, con la fecha en que cada
 * URL vieja empezó a redirigir: el primer commit de la rama principal (first-parent) donde aparece
 * como 301. Nada inventado: la fuente es el repo y el commit.
 *
 *   node scripts/redirects-desde-git.mjs ../gnb-website gabrielneuman.com > scripts/semillas/redirects-gabrielneuman.com.json
 *     [--archivo public/_redirects] [--rama origin/main]
 *
 * Para cargarlo en Minilytics (después de `npm run deploy`, con la llave de agentes):
 *
 *   MINILYTICS_AGENTS_KEY=mla_… node scripts/redirects-desde-git.mjs --enviar scripts/semillas/redirects-gabrielneuman.com.json <id-del-sitio>
 *     [--url https://analitica.gnb.mx]
 *
 * Solo entran los 301/308 sin comodines y que se quedan en el mismo dominio (los que van a otro
 * dominio no tienen página destino en este Search Console).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args.splice(i, 2)[1] : d;
};

if (args[0] === '--enviar') {
  const url = opt('--url', 'https://analitica.gnb.mx');
  const [, archivo, sitio] = args;
  const llave = process.env.MINILYTICS_AGENTS_KEY;
  if (!archivo || !sitio || !llave) {
    console.error('Uso: MINILYTICS_AGENTS_KEY=… node scripts/redirects-desde-git.mjs --enviar <archivo.json> <id-del-sitio>');
    process.exit(1);
  }
  const semilla = JSON.parse(readFileSync(archivo, 'utf8'));
  const res = await fetch(`${url}/api/v1/seo/redirects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${llave}`, 'x-sitio': sitio, 'x-quien': 'semilla', 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirects: semilla.redirects, fuente: semilla.fuente }),
  });
  console.log(res.status, JSON.stringify(await res.json(), null, 2));
  process.exit(res.ok ? 0 : 1);
}

const archivo = opt('--archivo', 'public/_redirects');
const rama = opt('--rama', 'origin/main');
const [repo, dominio] = args;
if (!repo || !dominio) {
  console.error('Uso: node scripts/redirects-desde-git.mjs <ruta-del-repo> <dominio> [--archivo public/_redirects] [--rama origin/main]');
  process.exit(1);
}
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });
const propio = dominio.replace(/^www\./, '');

/** `desde hacia 301` → { desde, hacia } del mismo dominio, o null. */
function leer(linea) {
  const [a, b, cod = ''] = linea.trim().split(/\s+/);
  if (!a || !b || a.startsWith('#') || !['301', '308'].includes(cod.replace(/!$/, ''))) return null;
  if (/[*]|\/:[a-z]/i.test(a)) return null;
  const ruta = (u) => {
    if (!/^https?:\/\//i.test(u)) return u.split('#')[0];
    const x = new URL(u);
    return x.hostname.replace(/^www\./, '') === propio ? x.pathname + x.search : null;
  };
  const desde = ruta(a);
  const hacia = ruta(b);
  return desde && hacia && desde !== hacia ? { desde, hacia } : null;
}

const commits = git('log', rama, '--first-parent', '--reverse', '--format=%H %cs', '--', archivo)
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split(' '));
const primero = new Map(); // desde → día en que empezó a redirigir
for (const [sha, dia] of commits) {
  let texto = '';
  try {
    texto = git('show', `${sha}:${archivo}`);
  } catch {
    continue; // el commit lo borró
  }
  for (const l of texto.split('\n')) {
    const r = leer(l);
    if (r && !primero.has(r.desde)) primero.set(r.desde, dia);
  }
}
const cabeza = git('rev-parse', rama).trim();
const hoy = git('show', `${cabeza}:${archivo}`)
  .split('\n')
  .map(leer)
  .filter(Boolean);
const remoto = git('remote', 'get-url', 'origin').trim().replace(/^.*github\.com[/:]/, '').replace(/\.git$/, '').replace(/^git\/[^/]+\/?/, '');
const fuente = `${remoto}@${cabeza.slice(0, 7)}:${archivo}`;
console.log(
  JSON.stringify(
    {
      dominio: propio,
      fuente,
      nota: 'dia = primer commit de la rama principal en que la URL vieja aparece como 301 en el archivo (git log --first-parent).',
      redirects: hoy.map((r) => ({ ...r, dia: primero.get(r.desde) })),
    },
    null,
    1,
  ),
);
