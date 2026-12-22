#!/usr/bin/env node
/**
 * Medcompara — Avisar a IndexNow de las páginas que cambiaron
 * ---------------------------------------------------------------------------
 * Bing, Copilot y Yandex no esperan a volver a rastrear el sitemap: aceptan
 * un aviso con las URLs que cambiaron (https://www.indexnow.org). El scan
 * semanal reescribe unas sesenta páginas de precio; sin aviso, esos buscadores
 * muestran el precio viejo hasta que vuelven por su cuenta.
 *
 * La clave no es un secreto: es el nombre del .txt de la raíz, y sólo prueba
 * que quien avisa controla el dominio.
 *
 * Recibe rutas de archivo (las que salen de `git diff --name-only`), por
 * argumento o por stdin, y las traduce a su URL pública.
 *
 *   git diff --name-only HEAD~1 HEAD | node scripts/indexnow.js           # dry-run
 *   git diff --name-only HEAD~1 HEAD | node scripts/indexnow.js --apply   # avisa
 */

'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { ROOT } = require('./lib/rutas');

const HOST = 'medcompara.com.mx';
const BASE = `https://${HOST}`;

/** La clave es el único <32 hex>.txt de la raíz. */
function clave() {
  const f = fs.readdirSync(ROOT).filter((x) => /^[0-9a-f]{32}\.txt$/.test(x));
  if (f.length !== 1) throw new Error(`se esperaba un archivo de clave en la raíz y hay ${f.length}`);
  const k = f[0].replace(/\.txt$/, '');
  if (fs.readFileSync(path.join(ROOT, f[0]), 'utf8').trim() !== k) throw new Error(`${f[0]} no contiene su propia clave`);
  return k;
}

/** Ruta de archivo → URL pública, o null si ese archivo no es una página. */
function urlDe(archivo, rewrites) {
  if (archivo === 'index.html') return `${BASE}/`;
  if (archivo === 'blog/index.html') return `${BASE}/blog`;
  const m = archivo.match(/^(blog|pages)\/([a-z0-9-]+)\.html$/);
  if (!m) return null;
  if (m[1] === 'blog') return `${BASE}/blog/${m[2]}`;
  const rw = rewrites.find((r) => r.destination === `/pages/${m[2]}`);
  return rw ? BASE + rw.source : null;
}

function urls(archivos) {
  const { rewrites = [] } = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  return [...new Set(archivos
    .filter((a) => fs.existsSync(path.join(ROOT, a)))
    .map((a) => urlDe(a, rewrites)).filter(Boolean))].sort();
}

module.exports = { urls, urlDe, clave };

if (require.main === module) {
  const APPLY = process.argv.includes('--apply');
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const entrada = args.length ? args : fs.readFileSync(0, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  const lista = urls(entrada);
  const k = clave();

  console.log(`IndexNow — ${lista.length} URL(s) de ${entrada.length} archivo(s)`);
  lista.slice(0, 8).forEach((u) => console.log(`  ${u}`));
  if (lista.length > 8) console.log(`  … y ${lista.length - 8} más`);
  if (!lista.length) process.exit(0);
  if (!APPLY) { console.log('\nDry-run. Usa --apply para avisar.'); process.exit(0); }

  const cuerpo = JSON.stringify({ host: HOST, key: k, keyLocation: `${BASE}/${k}.txt`, urlList: lista });
  const req = https.request({
    host: 'api.indexnow.org', path: '/indexnow', method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(cuerpo) },
  }, (res) => {
    res.resume();
    // 200 y 202 son éxito (202: clave recibida, validación pendiente).
    const bien = res.statusCode === 200 || res.statusCode === 202;
    console.log(`\n${bien ? '✓' : '✗'} IndexNow respondió ${res.statusCode}`);
    process.exit(bien ? 0 : 1);
  });
  req.on('error', (e) => { console.error(`\n✗ ${e.message}`); process.exit(1); });
  req.end(cuerpo);
}
