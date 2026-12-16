// node --test tests/   (sin dependencias)
// Lectores de las webs propias (Cámaras de Gijón y Madrid, Fundación ONCE) con
// copias reales de sus páginas guardadas el 21-oct-2026 en tests/fixtures/web_*.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { leerGijon, leerMadrid, leerOnce, filaWeb, textoPlano, SITIOS } from '../supabase/functions/lc-recolector/webs.js';

const AHORA = new Date('2026-10-21T10:00:00Z');
const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const [GIJON, MADRID, ONCE] = SITIOS;

test('Gijón en curso: expediente, fecha fin con hora de Madrid y pliegos', () => {
  const [a] = leerGijon(fx('web_gijon_en_curso.html'), 'https://www.camaragijon.es/es/perfil-del-contratante/licitaciones-en-curso/', { enCurso: true });
  assert.equal(a.expediente, '394/2025');
  assert.equal(a.titulo, 'Servicio Redacción Proyecto Reforma y Adecuación Oficina Cámara');
  assert.equal(a.publicada, '2025-11-24');
  assert.equal(a.plazo, '2026-01-19T13:00:00.000Z'); // 14:00 en Madrid (invierno)
  assert.equal(a.estado_fuente, 'Vigente');
  assert.ok(a.documentos[0].url.startsWith('https://www.camaragijon.es/recursos/doc/'));
});

test('Gijón finalizadas: adjudicatario e importe', () => {
  const l = leerGijon(fx('web_gijon_finalizadas.html'), 'https://www.camaragijon.es/', { enCurso: false });
  assert.ok(l.length > 50);
  assert.equal(l[0].adjudicatario, 'A3J Sistemas, S.C. Astur');
  assert.equal(l[0].importe_adjudicacion, 46800);
  assert.equal(l[0].estado, 'adjudicada');
});

test('Madrid: en curso (latin-1 ya convertido) y adjudicados', () => {
  const [a] = leerMadrid(fx('web_madrid_en_curso.html'), '', { tipo: 1 });
  assert.equal(a.clave, '404');
  assert.equal(a.expediente, '6/500/2022');
  assert.equal(a.plazo, '2022-09-07T12:00:00.000Z');
  assert.match(a.url, /ficha\.php\?idlic=404$/);
  const adj = leerMadrid(fx('web_madrid_adjudicados.html'), '', { tipo: 4 });
  assert.ok(adj.length >= 5);
  assert.equal(adj[0].estado_fuente, 'Adj. Definitiva');
  assert.equal(adj[0].fecha_adjudicacion, '2026-08-06');
});

test('Fundación ONCE: fecha larga, abierta/cerrada y sin correos en la descripción', () => {
  const l = leerOnce(fx('web_once.html'), 'https://www.fundaciononce.es/es/contrataciones/x');
  assert.ok(l.length > 100);
  assert.equal(l[0].publicada, '2026-10-20');
  assert.equal(l[0].estado_fuente, 'Abierta');
  assert.equal(l[1].estado_fuente, 'Cerrada');
  assert.doesNotMatch(l[0].descripcion, /@/);
  assert.ok(l[0].documentos.length >= 4);
});

test('lo que publican hoy no es EPI: no se guarda nada', () => {
  const todas = [
    ...leerGijon(fx('web_gijon_finalizadas.html'), 'https://x/', { enCurso: false }).map((a) => filaWeb(GIJON, a, AHORA)),
    ...leerMadrid(fx('web_madrid_adjudicados.html'), '', { tipo: 4 }).map((a) => filaWeb(MADRID, a, AHORA)),
    ...leerOnce(fx('web_once.html'), 'https://x/').map((a) => filaWeb(ONCE, a, AHORA)),
  ];
  assert.deepEqual(todas.filter(Boolean).map((f) => f.titulo), []);
});

test('si una de esas webs saca EPI, entra con su fuente, plazo y señales', () => {
  const a = { clave: '77/2026', titulo: 'Suministro de equipos de protección individual (guantes y gafas de seguridad)', expediente: '77/2026',
    publicada: '2026-10-20', plazo: '2026-11-15T13:00:00.000Z', estado: 'en_plazo', estado_fuente: 'Vigente', url: 'https://x/', documentos: [{ tipo: 'Pliegos', url: 'https://x/p.pdf' }] };
  const f = filaWeb(GIJON, a, AHORA);
  assert.equal(f.id, 'web_camara_gijon:77/2026');
  assert.equal(f.fuente, 'web_camara_gijon');
  assert.equal(f.encaje_nivel, 'alta');
  assert.equal(f.resumen_estado, 'pendiente');
  assert.ok(f.senales.includes('Lote único'));
  // Plazo vencido y la web aún la tiene «en curso» → en evaluación, no abierta
  assert.equal(filaWeb(GIJON, { ...a, plazo: '2026-10-01T10:00:00Z' }, AHORA).estado, 'evaluacion');
});

test('texto plano: entidades y comentarios HTML', () => {
  assert.equal(textoPlano('Adj. Definitiva </td><!-- <td>&nbsp;Público</td>'), 'Adj. Definitiva');
  assert.equal(textoPlano('N&ordm; Expediente: Cami&oacute;n'), 'Nº Expediente: Camión');
});
