#!/usr/bin/env node
/**
 * Medcompara — Test del cargador de precios del comparador
 * --------------------------------------------------------
 * `cargarPrecios()` es la pieza que decide si el sitio muestra precios frescos
 * o el snapshot embebido. Si falla mal, el comparador se queda a medias sin
 * avisar. Este test extrae la función REAL del comparador (no una copia) y la
 * corre contra un DOM mínimo y varios feeds:
 *
 *   1. feed bueno            → adopta los precios nuevos y actualiza el footer
 *   2. feed corto            → lo rechaza y conserva RAW_DATA
 *   3. feed sin precios      → lo rechaza y conserva RAW_DATA
 *   4. HTTP 500 / red caída  → lo rechaza y conserva RAW_DATA
 *   5. timeout               → lo rechaza y conserva RAW_DATA
 *
 *   node scripts/test-feed.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { COMPARADOR_LAB } = require('./lib/rutas');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(COMPARADOR_LAB, 'utf8');

// ── extraer del comparador: RAW_DATA, LABS y el bloque del feed ──────────────
function trozo(desde, hasta) {
  const i = html.indexOf(desde);
  const j = html.indexOf(hasta, i);
  if (i < 0 || j < 0) throw new Error(`No se encontró el bloque: ${desde}`);
  return html.slice(i, j);
}

const fuente = [
  trozo('const RAW_DATA = [', '\n];') + '\n];',
  trozo("const LABS = ['Labbe'", '\n'),
  'let ESTUDIOS = RAW_DATA;',
  'let preciosActualizados = null;',
  trozo('const FEED_URL', '// ── SUPABASE'),
].join('\n');

// ── DOM mínimo ───────────────────────────────────────────────────────────────
function nuevoEntorno(fetchImpl) {
  const footer = { textContent: 'original' };
  const ctx = {
    console: { warn: (...a) => ctx.__warns.push(a.join(' ')), log: () => {} },
    __warns: [],
    fetch: fetchImpl,
    AbortController,
    setTimeout,
    clearTimeout,
    document: {
      querySelector: (sel) => (sel === '.footer-disc' ? footer : null),
    },
    $: () => null,
    renderList: () => { ctx.__render = (ctx.__render || 0) + 1; },
    __footer: footer,
  };
  vm.createContext(ctx);
  vm.runInContext(fuente, ctx);
  // `let`/`const` no se cuelgan del objeto de contexto: se leen evaluando.
  ctx.leer = (expr) => vm.runInContext(expr, ctx);
  return ctx;
}

const feedBueno = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'precios.json'), 'utf8'));
const ok = (body) => async () => ({ ok: true, status: 200, json: async () => body });

const casos = [
  {
    nombre: 'feed bueno → adopta precios frescos',
    fetch: ok(feedBueno),
    espera: (c) => c.leer('ESTUDIOS.length') === feedBueno.estudios.length && c.__warns.length === 0
      && c.__footer.textContent.includes('Precios actualizados'),
  },
  {
    nombre: 'feed corto → conserva RAW_DATA',
    fetch: ok({ generado: '2026-01-01', estudios: feedBueno.estudios.slice(0, 10) }),
    espera: (c) => c.leer('ESTUDIOS === RAW_DATA') && c.__warns.length === 1,
  },
  {
    nombre: 'feed sin precios usables → conserva RAW_DATA',
    fetch: ok({ generado: '2026-01-01', estudios: feedBueno.estudios.map((e) => ({ name: e.name })) }),
    espera: (c) => c.leer('ESTUDIOS === RAW_DATA') && c.__warns.length === 1,
  },
  {
    nombre: 'HTTP 500 → conserva RAW_DATA',
    fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    espera: (c) => c.leer('ESTUDIOS === RAW_DATA') && c.__warns.length === 1,
  },
  {
    nombre: 'red caída → conserva RAW_DATA',
    fetch: async () => { throw new Error('ECONNREFUSED'); },
    espera: (c) => c.leer('ESTUDIOS === RAW_DATA') && c.__warns.length === 1,
  },
  {
    nombre: 'JSON corrupto → conserva RAW_DATA',
    fetch: async () => ({ ok: true, status: 200, json: async () => { throw new Error('Unexpected token'); } }),
    espera: (c) => c.leer('ESTUDIOS === RAW_DATA') && c.__warns.length === 1,
  },
];

// ── las cifras publicadas no deben quedarse atrás del catálogo ──────────────
// El "más de 64 estudios" sobrevivió a dos ampliaciones (64 → 124 → 620) en
// siete lugares distintos, porque está escrito a mano en el copy. Este chequeo
// no lo arregla solo, pero lo delata antes de publicarlo.
function revisarCifras() {
  const feed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'precios.json'), 'utf8'));
  const real = feed.estudios.length;
  const archivos = ['index.html', ...fs.readdirSync(path.join(ROOT, 'pages'))
    .filter((f) => f.endsWith('.html')).map((f) => path.join('pages', f))];
  const malas = [];
  for (const rel of archivos) {
    const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const m of txt.matchAll(/(?:más de|Más de|M&#xe1;s de)\s+(\d{2,4})\s+(?:estudios|pruebas)/g)) {
      const n = Number(m[1]);
      // Debe ser una afirmación cierta y no quedarse corta por más de una centena.
      if (n > real || real - n >= 100) malas.push(`${rel}: "más de ${n}" contra ${real} reales`);
    }
    // Los contadores del hero dicen lo mismo con otra forma —"64+" encima de
    // "Estudios disponibles"— y por eso el chequeo anterior no los veía: ese
    // "64+" siguió publicado dos ampliaciones después de dejar de ser cierto.
    for (const m of txt.matchAll(/>(\d{2,4})\+?<\/div>\s*<div[^>]*>\s*(?:Estudios|Pruebas)[^<]*</gi)) {
      const n = Number(m[1]);
      if (n > real || real - n >= 100) malas.push(`${rel}: contador "${n}+" contra ${real} reales`);
    }
  }
  // El hero de GLP-1 promete un ahorro máximo ("hasta por 35% menos"). Es una
  // cifra a mano sobre datos que cambian cada semana: si el scan deja de
  // sostenerla, la promesa se vuelve falsa sin que nadie se entere. Aquí se
  // revienta el test antes de que eso llegue a producción.
  const glp1 = path.join(ROOT, 'data', 'medicamentos', 'prices.json');
  if (fs.existsSync(glp1)) {
    const FARMACIAS = ['Ahorro', 'Guadalajara', 'Benavides', 'SanPablo'];
    const precios = JSON.parse(fs.readFileSync(glp1, 'utf8')).prices;
    let ahorroMax = 0;
    for (const v of Object.values(precios)) {
      const vs = FARMACIAS.map((f) => v.sources?.[f]?.price).filter((x) => x > 0);
      if (vs.length < 2) continue;
      const min = Math.min(...vs), max = Math.max(...vs);
      ahorroMax = Math.max(ahorroMax, Math.round(((max - min) / max) * 100));
    }
    const txt = fs.readFileSync(path.join(ROOT, 'pages', 'medicamentos.html'), 'utf8');
    for (const m of txt.matchAll(/hasta (?:por )?(\d{1,2})% menos/g)) {
      const n = Number(m[1]);
      if (n > ahorroMax) malas.push(`pages/medicamentos.html: promete "hasta ${n}%" y el ahorro máximo real es ${ahorroMax}%`);
    }
  }

  // Las tres tarjetas del landing publican un conteo por vertical
  // ("620 estudios comparados de 6 laboratorios"). Son cifras a mano sobre
  // catálogos que crecen, y así se colaron los "200 medicamentos" cuando el
  // catálogo real tenía 180.
  //
  // El chequeo sólo revienta cuando el sitio **promete de más**. Quedarse corto
  // no falla: si fallara, cada ampliación del catálogo tumbaría la corrida del
  // domingo y con ella el refresco de precios, que importa más que redondear
  // una cifra de mercadotecnia.
  {
    const medFeed = path.join(ROOT, 'data', 'medicinas', 'prices.json');
    const glpFeed = path.join(ROOT, 'data', 'medicamentos', 'prices.json');
    const reales = { estudios: real, laboratorios: (feed.labs || []).length };

    if (fs.existsSync(medFeed)) {
      const m = JSON.parse(fs.readFileSync(medFeed, 'utf8'));
      reales.medicamentos = new Set([
        ...m.presentaciones.map((x) => x.medicamento),
        ...(m.sueltas || []).map((x) => x.medicamento).filter(Boolean),
      ]).size;
    }
    if (fs.existsSync(glpFeed)) {
      const p = JSON.parse(fs.readFileSync(glpFeed, 'utf8')).prices;
      const claves = Object.keys(p);
      reales.presentaciones = claves.length;
      // Por familia del catálogo, no por la primera palabra: «Wegovy tableta»
      // y «Wegovy» son dos tratamientos en el comparador, y contando palabras
      // la tarjeta que lo dice parecería prometer de más.
      const familiaDe = new Map(require('./verticales/farmacias-catalogo.json').products.map((x) => [x.name, x.family]));
      reales.tratamientos = new Set(claves.map((k) => familiaDe.get(k) || k.split(' ')[0])).size;
    }

    const landing = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

    // El bloque de guías de la portada cierra con «Ver las N guías». Es una
    // cifra a mano sobre un directorio que crece, igual que las tarjetas, y se
    // mide contra el mismo directorio que lee generate-sitemaps.js.
    {
      const enDisco = fs.readdirSync(path.join(ROOT, 'blog'))
        .filter((f) => f.endsWith('.html') && f !== 'index.html').length;
      for (const g of landing.matchAll(/Ver las (\d{1,4}) gu[ií]as/g)) {
        const n = Number(g[1]);
        if (n > enDisco) malas.push(`index.html: dice "${n} guías" y hay ${enDisco} artículos`);
      }
    }

    for (const m of landing.matchAll(/<p class="card-mini">([^<]*)<\/p>/g)) {
      for (const c of m[1].matchAll(/(\d{1,4})\s+(estudios|laboratorios|presentaciones|tratamientos|medicamentos)/g)) {
        const n = Number(c[1]), real2 = reales[c[2]];
        if (real2 != null && n > real2) {
          malas.push(`index.html: la tarjeta dice "${n} ${c[2]}" y hay ${real2}`);
        }
      }
    }
  }

  // La tabla de precios de /glp1 es el único lugar donde el comparador publica
  // cifras en HTML estático. La escribe tabla-precios-glp1.js desde el scan: si
  // alguien la edita a mano, o el generador se cae del ciclo semanal, la tabla
  // se queda con precios viejos junto a un comparador que muestra los nuevos.
  {
    const T = require('./tabla-precios-glp1');
    const hoy = T.publicado(), debe = T.bloque();
    if (!hoy) malas.push('pages/medicamentos.html: faltan los marcadores tabla-precios');
    else if (debe && hoy !== debe) malas.push('pages/medicamentos.html: la tabla de precios no coincide con el scan (npm run glp1:tabla:apply)');
  }

  return malas;
}

(async () => {
  let fallos = 0;
  console.log('Cargador de precios del comparador\n');
  for (const caso of casos) {
    const ctx = nuevoEntorno(caso.fetch);
    await vm.runInContext('cargarPrecios()', ctx);
    const pasa = caso.espera(ctx);
    if (!pasa) fallos++;
    console.log(`  ${pasa ? '✓' : '✗'} ${caso.nombre}`);
    if (!pasa) console.log(`      estudios=${ctx.leer('ESTUDIOS.length')} warns=${JSON.stringify(ctx.__warns)}`);
  }
  const cifras = revisarCifras();
  console.log('\nCifras publicadas al día:');
  if (cifras.length) { fallos += cifras.length; cifras.forEach((c) => console.log(`  ✗ ${c}`)); }
  else console.log('  ✓ ninguna cifra del copy se quedó atrás del catálogo');

  console.log(fallos ? `\n✗ ${fallos} casos fallaron` : '\n✓ Todos los casos pasaron');
  process.exit(fallos ? 1 : 0);
})();
