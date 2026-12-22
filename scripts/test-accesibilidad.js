#!/usr/bin/env node
/**
 * Medcompara — Cada página tiene <main> y un enlace para saltar el menú
 * ---------------------------------------------------------------------------
 * Quien navega con teclado o lector de pantalla recorre el menú completo en
 * cada página si no hay por dónde saltarlo. Las tres piezas van juntas: un
 * único <main>, un destino `id="main-content"` y, como primer enlace del
 * <body>, «Saltar al contenido». Una plantilla nueva que olvide cualquiera de
 * las tres no rompe nada visible, así que lo vigila este test.
 *
 *   node scripts/test-accesibilidad.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib/rutas');

const paginas = [
  'index.html',
  ...fs.readdirSync(path.join(ROOT, 'pages')).filter((f) => f.endsWith('.html')).map((f) => `pages/${f}`),
  ...fs.readdirSync(path.join(ROOT, 'blog')).filter((f) => f.endsWith('.html')).map((f) => `blog/${f}`),
];

const casos = { main: [], destino: [], salto: [], orden: [], anidado: [], lang: [] };
for (const rel of paginas) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const cuerpo = html.slice(html.indexOf('<body'));

  const abre = (cuerpo.match(/<main\b/g) || []).length;
  const cierra = (cuerpo.match(/<\/main>/g) || []).length;
  if (abre !== 1 || cierra !== 1) casos.main.push(rel);
  if ((cuerpo.match(/\bid="main-content"/g) || []).length !== 1) casos.destino.push(rel);

  // El primer enlace del body tiene que ser el de salto, o no sirve de nada.
  const primero = (cuerpo.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').match(/<a\b[^>]*>([\s\S]*?)<\/a>/) || [])[0] || '';
  if (!/href="#main-content"/.test(cuerpo)) casos.salto.push(rel);
  else if (!/href="#main-content"/.test(primero) || !/Saltar al contenido/.test(primero)) casos.orden.push(rel);

  // El destino va después del menú: saltar a algo que está antes no salta nada.
  const iNav = cuerpo.indexOf('</nav>');
  const iDestino = cuerpo.search(/\bid="main-content"/);
  if (iNav !== -1 && iDestino !== -1 && iDestino < iNav) casos.anidado.push(rel);

  if (!/<html lang="es/.test(html)) casos.lang.push(rel);
}

const fallos = [];
const ok = [];
const reporta = (lista, bien, mal) => {
  if (lista.length) fallos.push(`${lista.length} ${mal}: ${lista.slice(0, 4).join(' · ')}`);
  else ok.push(bien);
};
reporta(casos.main, 'cada página tiene un único <main>', 'página(s) sin un único <main>');
reporta(casos.destino, 'cada página tiene un único id="main-content"', 'página(s) sin un único id="main-content"');
reporta(casos.salto, 'todas traen el enlace «Saltar al contenido»', 'página(s) sin enlace de salto');
reporta(casos.orden, 'el enlace de salto es el primero del <body>', 'página(s) donde el enlace de salto no es el primer enlace');
reporta(casos.anidado, 'el destino del salto queda después del menú', 'página(s) cuyo destino queda antes del menú');
reporta(casos.lang, 'todas declaran lang="es"', 'página(s) sin lang="es"');

console.log(`Accesibilidad básica — ${paginas.length} páginas\n`);
ok.forEach((o) => console.log(`  ✓ ${o}`));
fallos.forEach((f) => console.log(`  ✗ ${f}`));
console.log(fallos.length ? `\n✗ ${fallos.length} casos fallaron` : '\n✓ Todos los casos pasaron');
process.exit(fallos.length ? 1 : 0);
