#!/usr/bin/env node
/**
 * Medcompara — Los espejos Markdown dicen lo mismo que su página
 * ---------------------------------------------------------------------------
 * `espejos/blog/<slug>.md` se deriva del HTML publicado. Si un generador
 * reescribe una página de precio y nadie regenera el espejo, el `.md` se queda
 * con el precio de la semana pasada, y es justo el archivo que leen los
 * asistentes de IA. Este test lo hace imposible de pasar por alto.
 *
 *   node scripts/test-espejos.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib/rutas');
const E = require('./generar-espejos-md');

const fallos = [];
const ok = [];
const ARREGLO = 'corre: npm run espejos:apply';

const esperados = E.todos();
const enDisco = E.publicados();

// 1 · cada artículo indexable tiene su espejo, y está al día
const faltan = [...esperados.keys()].filter((s) => !enDisco.has(s));
const viejos = [...esperados].filter(([s, md]) => enDisco.has(s) && enDisco.get(s) !== md).map(([s]) => s);
if (faltan.length) fallos.push(`${faltan.length} artículo(s) sin espejo (p. ej. ${faltan[0]}) — ${ARREGLO}`);
if (viejos.length) fallos.push(`${viejos.length} espejo(s) no coinciden con su página (p. ej. ${viejos[0]}) — ${ARREGLO}`);
if (!faltan.length && !viejos.length) ok.push(`los ${esperados.size} espejos coinciden con su página`);

// 2 · ningún espejo sobrevive a su artículo
const sobran = [...enDisco.keys()].filter((s) => !esperados.has(s));
if (sobran.length) fallos.push(`${sobran.length} espejo(s) de artículos que ya no existen (p. ej. ${sobran[0]}) — ${ARREGLO}`);
else ok.push('ningún espejo sobrevive a su artículo');

// 3 · un espejo corto o con HTML residual es un espejo roto
const cortos = [...esperados].filter(([, md]) => md.length < E.MINIMO).map(([s]) => s);
const conHtml = [...esperados].filter(([, md]) => /<\/?[a-z][^>]*>/i.test(md)).map(([s]) => s);
const sinTitulo = [...esperados].filter(([, md]) => (md.match(/^# /gm) || []).length !== 1).map(([s]) => s);
if (cortos.length) fallos.push(`${cortos.length} espejo(s) de menos de ${E.MINIMO} caracteres: ${cortos.slice(0, 3).join(' · ')}`);
if (conHtml.length) fallos.push(`${conHtml.length} espejo(s) con HTML sin convertir: ${conHtml.slice(0, 3).join(' · ')}`);
if (sinTitulo.length) fallos.push(`${sinTitulo.length} espejo(s) sin un único título de nivel 1: ${sinTitulo.slice(0, 3).join(' · ')}`);
if (!cortos.length && !conHtml.length && !sinTitulo.length) ok.push('todos traen un título, cuerpo y ningún HTML residual');

// 4 · cada página anuncia su espejo, y la ruta pública existe en vercel.json
const sinEnlace = [...esperados.keys()].filter((s) => {
  const html = fs.readFileSync(path.join(ROOT, 'blog', `${s}.html`), 'utf8');
  return !html.includes(`<link rel="alternate" type="text/markdown" href="https://medcompara.com.mx/blog/${s}.md"/>`);
});
if (sinEnlace.length) fallos.push(`${sinEnlace.length} artículo(s) no declaran su espejo en el <head> (p. ej. ${sinEnlace[0]})`);
else ok.push('cada artículo declara su espejo con rel="alternate"');

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
if (!(cfg.rewrites || []).some((r) => r.destination === '/espejos/blog/$1.md')) {
  fallos.push('vercel.json ya no sirve /blog/<slug>.md desde espejos/');
} else ok.push('vercel.json sirve /blog/<slug>.md desde espejos/');

// 5 · los espejos no entran al sitemap: Google indexaría un duplicado
const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap-blog.xml'), 'utf8');
if (/\.md<\/loc>/.test(sitemap)) fallos.push('sitemap-blog.xml lista archivos .md');
else ok.push('ningún .md en el sitemap');

console.log('Espejos Markdown\n');
ok.forEach((o) => console.log(`  ✓ ${o}`));
fallos.forEach((f) => console.log(`  ✗ ${f}`));
console.log(fallos.length ? `\n✗ ${fallos.length} casos fallaron` : '\n✓ Todos los casos pasaron');
process.exit(fallos.length ? 1 : 0);
