#!/usr/bin/env node
/**
 * Medcompara — Tabla de precios en el HTML de /glp1.
 *
 * El comparador carga todos sus precios con `fetch('/data/medicamentos/prices.json')`:
 * el HTML que recibe un rastreador no traía una sola cifra. La página que más
 * debería responder «cuánto cuesta Ozempic» era, para quien no ejecuta
 * JavaScript, un formulario sin precios.
 *
 * Este script escribe entre dos marcadores una tabla con el precio de entrada y
 * el de la dosis más alta de cada tratamiento, y enlaza la página de precio de
 * cada uno. Las cifras salen de `lib/glp1-blog.js → hechosTodas()`, el mismo
 * origen que los artículos: ninguna se escribe a mano.
 *
 * Corre en el ciclo semanal después del scan. Sin `--apply` es dry-run.
 * `bloque()` se exporta para que test-feed.js compruebe que lo publicado
 * coincide con el scan.
 */

'use strict';

const fs   = require('fs');
const path = require('path');
const G    = require('./lib/glp1-blog');

const PAGINA = path.join(__dirname, '..', 'pages', 'medicamentos.html');
const COPY   = require('./glp1-blog-copy.json');
const INICIO = '<!-- tabla-precios:inicio — la escribe scripts/tabla-precios-glp1.js, no editar a mano -->';
const FIN    = '<!-- tabla-precios:fin -->';

const mxn = n => '$' + Math.round(Number(n)).toLocaleString('es-MX');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rango = (a, b) => (a === b ? mxn(a) : `${mxn(a)} a ${mxn(b)}`);

/** Página de precio de cada familia: la primera del copy que la declare. */
const paginaDe = familia => {
  const c = COPY.find(x => x.familia === familia && x.tipo !== 'guia');
  return c && fs.existsSync(path.join(__dirname, '..', 'blog', c.slug + '.html')) ? `/blog/${c.slug}` : null;
};

function bloque(datos = G.cargar()) {
  const h = G.hechosTodas(datos);
  if (!h || !h.filas.length) return null;
  const fecha = new Date(datos.generated_at)
    .toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' });
  const td = 'padding:12px 8px;vertical-align:top;border-bottom:1px solid var(--gray-100);text-align:left;font-size:14px;color:var(--gray-600);';
  const th = 'padding:12px 8px;border-bottom:2px solid var(--gray-200);text-align:left;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--navy);';
  const filas = h.filas.map(f => {
    const url = paginaDe(f.familia);
    const nombre = url
      ? `<a href="${url}" style="color:var(--teal-dark);font-weight:700;">${esc(f.familia)}</a>`
      : `<strong style="color:var(--navy);">${esc(f.familia)}</strong>`;
    return `          <tr><td style="${td}">${nombre}<br/><span style="font-size:12px;">${esc(f.activo)} · ${esc(f.via)}</span></td>`
         + `<td style="${td}">${esc(f.inicioDosis)}<br/><strong style="color:var(--navy);">${rango(f.inicioMin, f.inicioMax)}</strong></td>`
         + `<td style="${td}">${esc(f.altaDosis)}<br/><strong style="color:var(--navy);">${rango(f.altaMin, f.altaMax)}</strong></td></tr>`;
  }).join('\n');
  return `${INICIO}
  <div id="sec-precios" style="background:white;padding:56px 24px;border-top:1px solid var(--gray-100);">
    <div style="max-width:920px;margin:0 auto;">
      <div class="sec-eyebrow" style="color:var(--teal-dark);text-align:center;">Precios de farmacia</div>
      <h2 class="sec-title" style="color:var(--navy);">Cu&#xe1;nto cuesta cada tratamiento GLP-1 en M&#xe9;xico</h2>
      <p class="sec-sub" style="color:var(--gray-600);max-width:640px;">Precio por mes en farmacia, de la m&#xe1;s barata a la m&#xe1;s cara, para la dosis de inicio y la m&#xe1;s alta de cada tratamiento.</p>
      <div style="overflow-x:auto;-webkit-overflow-scrolling:touch;margin-top:26px;">
        <table style="width:100%;border-collapse:collapse;">
          <thead><tr><th style="${th}">Tratamiento</th><th style="${th}">Dosis de inicio</th><th style="${th}">Dosis m&#xe1;s alta</th></tr></thead>
          <tbody>
${filas}
          </tbody>
        </table>
      </div>
      <p style="font-size:13px;color:var(--gray-400);margin-top:14px;text-align:center;">Precios verificados el ${fecha} en ${G.FARMACIAS.map(f => esc(G.NOMBRE[f])).join(', ')}. Todos requieren receta m&#xe9;dica. Se actualizan con cada scan semanal.</p>
    </div>
  </div>
  ${FIN}`;
}

/** El bloque publicado hoy en la página, o null si no tiene marcadores. */
function publicado(html = fs.readFileSync(PAGINA, 'utf8')) {
  const a = html.indexOf(INICIO), b = html.indexOf(FIN);
  return a >= 0 && b > a ? html.slice(a, b + FIN.length) : null;
}

module.exports = { bloque, publicado, INICIO, FIN };

if (require.main === module) {
  const APPLY = process.argv.includes('--apply');
  const html  = fs.readFileSync(PAGINA, 'utf8');
  const nuevo = bloque();
  const viejo = publicado(html);
  if (!nuevo) { console.error('✗ El scan no trae tratamientos comparables: no se escribió nada.'); process.exit(1); }
  if (!viejo) { console.error('✗ pages/medicamentos.html no tiene los marcadores tabla-precios.'); process.exit(1); }
  if (viejo === nuevo) { console.log('Tabla de precios de /glp1 al día.'); process.exit(0); }
  if (APPLY) fs.writeFileSync(PAGINA, html.replace(viejo, () => nuevo));
  console.log(APPLY ? '✓ Tabla de precios de /glp1 actualizada.' : 'La tabla de precios de /glp1 cambiaría (dry-run — usa --apply).');
}
