#!/usr/bin/env node
/**
 * Medcompara — Título, descripción y canonical de cada página publicada
 * ---------------------------------------------------------------------------
 * Lo que Google muestra en el resultado sale de tres etiquetas que nadie ve al
 * revisar un PR. Un generador que arme una descripción de 190 caracteres, o un
 * `og:url` que se quedó con la URL vieja al renombrar un artículo, pasan todos
 * los demás tests.
 *
 * No se vigila el largo del título: recortar títulos a ciegas cuesta
 * posiciones, y esa decisión se toma con datos de Search Console.
 *
 *   node scripts/test-meta.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib/rutas');

/** Google corta la descripción alrededor de aquí; más largo es texto perdido. */
const MAX_DESC = 155;
const fallos = [];
const ok = [];

// pages/index.html es un archivo viejo que ya no se sirve (/pages/* redirige).
const paginas = [
  'index.html',
  ...fs.readdirSync(path.join(ROOT, 'pages')).filter((f) => f.endsWith('.html') && f !== 'index.html').map((f) => `pages/${f}`),
  ...fs.readdirSync(path.join(ROOT, 'blog')).filter((f) => f.endsWith('.html')).map((f) => `blog/${f}`),
];

const dec = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"');
const toma = (html, re) => { const m = html.match(re); return m ? dec(m[1]).trim() : null; };

const casos = { sinDesc: [], larga: [], repetido: [], sinCanonical: [], ogDistinta: [], sinImagen: [], sinLlms: [] };
const titulos = new Map();
const descs = new Map();

for (const rel of paginas) {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const titulo = toma(html, /<title>([\s\S]*?)<\/title>/) || '';
  const desc = toma(html, /<meta name="description" content="([^"]*)"/);
  const canonical = toma(html, /<link rel="canonical" href="([^"]+)"/);
  const ogUrl = toma(html, /<meta property="og:url" content="([^"]+)"/);

  if (!desc) casos.sinDesc.push(rel);
  else if (desc.length > MAX_DESC) casos.larga.push(`${rel} (${desc.length})`);
  const partes = titulo.split('|').map((p) => p.trim());
  if (new Set(partes).size !== partes.length) casos.repetido.push(rel);
  if (!canonical) casos.sinCanonical.push(rel);
  if (canonical && ogUrl !== canonical) casos.ogDistinta.push(rel);
  if (!/<meta property="og:image" content="https:\/\/medcompara\.com\.mx\//.test(html)) casos.sinImagen.push(rel);
  if (!html.includes('<link rel="describedby" type="text/plain" href="/llms.txt"/>')) casos.sinLlms.push(rel);

  if (titulo) titulos.set(titulo, [...(titulos.get(titulo) || []), rel]);
  if (desc) descs.set(desc, [...(descs.get(desc) || []), rel]);
}

const reporta = (lista, bien, mal) => {
  if (lista.length) fallos.push(`${lista.length} ${mal}: ${lista.slice(0, 4).join(' · ')}`);
  else ok.push(bien);
};
reporta(casos.sinDesc, 'todas las páginas tienen meta description', 'página(s) sin meta description');
reporta(casos.larga, `ninguna descripción pasa de ${MAX_DESC} caracteres`, `descripción(es) de más de ${MAX_DESC} caracteres`);
reporta(casos.repetido, 'ningún título repite su sufijo', 'título(s) con una parte repetida («| Medcompara | Medcompara»)');
reporta(casos.sinCanonical, 'todas declaran canonical', 'página(s) sin canonical');
reporta(casos.ogDistinta, 'og:url coincide con el canonical', 'página(s) cuyo og:url no coincide con el canonical');
reporta(casos.sinImagen, 'todas tienen imagen para compartir', 'página(s) sin og:image');
reporta(casos.sinLlms, 'todas enlazan /llms.txt con rel="describedby"', 'página(s) sin el enlace a /llms.txt');

const dobles = (m) => [...m.values()].filter((v) => v.length > 1);
reporta(dobles(titulos).map((v) => v.join(' = ')), 'ningún título se repite entre páginas', 'título(s) compartidos por más de una página');
reporta(dobles(descs).map((v) => v.join(' = ')), 'ninguna descripción se repite entre páginas', 'descripción(es) compartidas por más de una página');

console.log(`Título, descripción y canonical — ${paginas.length} páginas\n`);
ok.forEach((o) => console.log(`  ✓ ${o}`));
fallos.forEach((f) => console.log(`  ✗ ${f}`));
console.log(fallos.length ? `\n✗ ${fallos.length} casos fallaron` : '\n✓ Todos los casos pasaron');
process.exit(fallos.length ? 1 : 0);
