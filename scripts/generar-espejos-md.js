#!/usr/bin/env node
/**
 * Medcompara — Espejos Markdown de los artículos del blog
 * ---------------------------------------------------------------------------
 * Cada artículo de blog/ se publica también como texto plano en
 * `/blog/<slug>.md`. Un asistente de IA que llega a una página de precio lee
 * 30 KB de HTML, de los que 25 son CSS en línea; el espejo le entrega sólo el
 * contenido: título, tabla de precios, preguntas y respuestas.
 *
 * El espejo NO es una segunda fuente: se deriva del HTML ya publicado, así que
 * no puede decir un precio distinto al de la página. Por eso corre después de
 * todos los generadores, y `test-espejos.js` falla si alguno quedó viejo.
 *
 * Los archivos viven en espejos/ y vercel.json los sirve en la ruta pública
 * (`/blog/x.md` → `/espejos/blog/x.md`) con `X-Robots-Tag: noindex`, para que
 * Google no los indexe como duplicado de la página. No entran a los sitemaps.
 *
 *   node scripts/generar-espejos-md.js           # dry-run: qué cambiaría
 *   node scripts/generar-espejos-md.js --apply   # escribe espejos/
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib/rutas');

const BASE = 'https://medcompara.com.mx';
const BLOG = path.join(ROOT, 'blog');
const DESTINO = path.join(ROOT, 'espejos', 'blog');
/** Un espejo más corto que esto casi seguro perdió el cuerpo del artículo. */
const MINIMO = 400;

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  mdash: '—', ndash: '–', rsaquo: '›', laquo: '«', raquo: '»', iquest: '¿', iexcl: '¡',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', deg: '°', middot: '·' };

function decodificar(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => (n in ENTIDADES ? ENTIDADES[n] : m));
}

/** Texto en línea: conserva enlaces y negritas, tira el resto de las etiquetas. */
function enLinea(html) {
  let s = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, txt) => {
      const t = enLinea(txt);
      if (!t) return '';
      if (/^(#|javascript:)/.test(href)) return t;
      return `[${t}](${href.startsWith('/') ? BASE + href : href})`;
    })
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, t) => {
      const x = enLinea(t);
      return x ? `**${x}**` : '';
    })
    .replace(/<[^>]+>/g, '');
  return decodificar(s).replace(/\s+/g, ' ').trim();
}

function tabla(html) {
  const filas = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((f) => [...f[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map((c) => enLinea(c[1]).replace(/\|/g, '\\|') || ' '))
    .filter((f) => f.length);
  if (!filas.length) return '';
  const ancho = Math.max(...filas.map((f) => f.length));
  const linea = (f) => `| ${[...f, ...Array(ancho - f.length).fill(' ')].join(' | ')} |`;
  return [linea(filas[0]), `| ${Array(ancho).fill('---').join(' | ')} |`, ...filas.slice(1).map(linea)].join('\n');
}

/** El cuerpo del artículo: lo que hay entre el menú y el pie. */
function cuerpo(html) {
  const ini = html.indexOf('</nav>');
  const fin = html.lastIndexOf('<footer');
  const desde = ini === -1 ? html.indexOf('<body') : ini + '</nav>'.length;
  return html.slice(desde, fin === -1 ? undefined : fin);
}

function aMarkdown(html) {
  let s = cuerpo(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|noscript|form|select|button|iframe|template)\b[\s\S]*?<\/\1>/gi, '')
    // La miga de pan repite el título y dos enlaces que ya van en el encabezado.
    .replace(/<div class="breadcrumb">[\s\S]*?<\/div>/i, '')
    .replace(/<img\b[^>]*>/gi, '');

  const bloques = [];
  const guardar = (md) => { bloques.push(md); return `\n\n\u0000${bloques.length - 1}\u0000\n\n`; };

  s = s.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, t) => guardar(tabla(t)));
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => {
    const x = enLinea(t);
    return x ? guardar(`${'#'.repeat(Number(n))} ${x}`) : '';
  });
  s = s.replace(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, tipo, lista) => {
    const items = [...lista.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => enLinea(m[1])).filter(Boolean);
    if (!items.length) return '';
    return guardar(items.map((x, i) => (tipo.toLowerCase() === 'ol' ? `${i + 1}. ${x}` : `- ${x}`)).join('\n'));
  });
  s = s.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, t) => {
    const x = enLinea(t);
    return x ? guardar(x) : '';
  });
  // Bloques de enlaces sueltos (artículos relacionados): uno por renglón.
  s = s.replace(/<a\b[^>]*href="[^"]*"[^>]*>[\s\S]*?<\/a>/gi, (a) => {
    const x = enLinea(a);
    return x ? guardar(`- ${x}`) : '';
  });
  // Lo que quede fuera de un bloque es texto suelto dentro de un <div>.
  s = s.replace(/<\/?(div|section|article|span|main|header|aside)\b[^>]*>/gi, '\n\n');

  const partes = s.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = p.match(/^\u0000(\d+)\u0000$/);
    return m ? bloques[Number(m[1])] : enLinea(p.replace(/\u0000(\d+)\u0000/g, (_, i) => ` ${bloques[Number(i)]} `));
  }).filter(Boolean);

  // Renglones de lista consecutivos se pegan en una sola lista.
  const out = [];
  for (const p of partes) {
    const previa = out[out.length - 1];
    if (previa && /^- /.test(previa) && /^- /.test(p) && !previa.includes('\n\n')) out[out.length - 1] = `${previa}\n${p}`;
    else out.push(p);
  }
  return out.join('\n\n');
}

const meta = (html, re) => { const m = html.match(re); return m ? decodificar(m[1]).trim() : ''; };

/** El espejo completo de un artículo, o null si la página no es indexable. */
function espejo(slug) {
  const html = fs.readFileSync(path.join(BLOG, `${slug}.html`), 'utf8');
  if (/<meta name="robots" content="[^"]*noindex/i.test(html)) return null;
  const url = meta(html, /<link rel="canonical" href="([^"]+)"/) || `${BASE}/blog/${slug}`;
  const desc = meta(html, /<meta name="description" content="([^"]*)"/);
  // La fecha sale del marcado publicado, nunca del reloj: un espejo regenerado
  // sin cambios en el artículo tiene que salir byte por byte igual.
  const fecha = meta(html, /"dateModified":"([^"]+)"/);
  const cabecera = [
    `> Fuente: ${url}`,
    ...(fecha ? [`> Actualizado: ${fecha.slice(0, 10)}`] : []),
    ...(desc ? [`> ${desc}`] : []),
  ].join('\n');
  return `${aMarkdown(html)}\n\n---\n\n${cabecera}\n\nMedcompara compara precios; no vende medicamentos ni da consejo médico.\n`;
}

const slugs = () => fs.readdirSync(BLOG)
  .filter((f) => f.endsWith('.html') && f !== 'index.html')
  .map((f) => f.replace(/\.html$/, '')).sort();

/** { slug → markdown } de todo lo que debe tener espejo. */
function todos() {
  const out = new Map();
  for (const s of slugs()) { const md = espejo(s); if (md) out.set(s, md); }
  return out;
}

/** Lo que hoy hay en disco: { slug → markdown }. */
function publicados() {
  const out = new Map();
  if (!fs.existsSync(DESTINO)) return out;
  for (const f of fs.readdirSync(DESTINO).filter((x) => x.endsWith('.md'))) {
    out.set(f.replace(/\.md$/, ''), fs.readFileSync(path.join(DESTINO, f), 'utf8'));
  }
  return out;
}

module.exports = { todos, publicados, espejo, aMarkdown, MINIMO, DESTINO };

if (require.main === module) {
  const APPLY = process.argv.includes('--apply');
  const nuevos = todos();
  const viejos = publicados();
  const cambian = [...nuevos].filter(([s, md]) => viejos.get(s) !== md).map(([s]) => s);
  const sobran = [...viejos.keys()].filter((s) => !nuevos.has(s));
  const cortos = [...nuevos].filter(([, md]) => md.length < MINIMO).map(([s]) => s);

  console.log(`Espejos Markdown del blog — ${nuevos.size} artículos`);
  console.log(`  ${cambian.length} por escribir · ${sobran.length} por borrar`);
  cortos.forEach((s) => console.log(`  ⚠ ${s}: espejo de menos de ${MINIMO} caracteres`));

  if (!APPLY) {
    console.log(cambian.length || sobran.length ? '\nDry-run. Usa --apply para escribir.' : '\nAl día.');
    process.exit(0);
  }
  fs.mkdirSync(DESTINO, { recursive: true });
  cambian.forEach((s) => fs.writeFileSync(path.join(DESTINO, `${s}.md`), nuevos.get(s)));
  sobran.forEach((s) => fs.unlinkSync(path.join(DESTINO, `${s}.md`)));
  console.log(`\n✓ ${cambian.length} escritos, ${sobran.length} borrados`);
}
