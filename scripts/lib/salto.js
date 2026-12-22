/**
 * Medcompara — Enlace «Saltar al contenido»
 * ------------------------------------------------------------------
 * Primer elemento del <body> en todas las páginas: quien navega con teclado o
 * lector de pantalla salta el menú y cae en <main id="main-content">. Está
 * fuera de pantalla hasta que recibe el foco. Va con estilo en línea, igual
 * que en los comparadores, para no depender del CSS de cada plantilla.
 *
 * `test-accesibilidad.js` exige que cada página publicada lo traiga tal cual.
 */

'use strict';

const SALTO = `<a href="#main-content" style="position:absolute;left:-9999px;top:0;z-index:9999;padding:8px 16px;background:var(--teal,#00547c);color:white;font-family:'Montserrat',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-weight:600;border-radius:0 0 8px 0;" onfocus="this.style.left='0';" onblur="this.style.left='-9999px';">Saltar al contenido</a>`;

module.exports = { SALTO };
