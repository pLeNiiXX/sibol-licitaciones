// node --test tests/   (sin dependencias)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { puntuar, horaMadridAISO, leerPlacsp, leerTed, provinciaPorNuts, debeResumirse } from '../supabase/functions/lc-recolector/nucleo.js';

const AHORA = new Date('2026-10-15T10:00:00Z');
const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('EPI claro por título y CPV: encaje alto', () => {
  const r = puntuar({ cpv: ['18424300'], titulo: 'Suministro de guantes de nitrilo desechables', plazo: '2026-11-10T12:00:00Z', ahora: AHORA });
  assert.equal(r.esEpi, true);
  assert.equal(r.nivel, 'alta');
  assert.ok(r.familias.includes('manos'));
});

test('«suministro de EPIs» genérico: alto', () => {
  const r = puntuar({ cpv: ['18143000'], titulo: 'Suministro de EPIs para el servicio de limpieza', plazo: '2026-11-10T12:00:00Z', ahora: AHORA });
  assert.equal(r.nivel, 'alta');
});

test('falsos positivos: casco histórico, obras y vehículos no son EPI', () => {
  assert.equal(puntuar({ cpv: ['45000000'], titulo: 'Rehabilitación de fachadas del casco histórico' }).esEpi, false);
  assert.equal(puntuar({ cpv: ['34144200'], titulo: 'Suministro de dos vehículos todoterreno' }).esEpi, false);
});

test('solo calzado o ropa sin EPI que vendamos: no se guarda', () => {
  assert.equal(puntuar({ cpv: ['18830000'], titulo: 'Calzado de seguridad para operarios' }).esEpi, false);
  assert.equal(puntuar({ cpv: ['18830000'], titulo: 'Calzado y EPI para operarios' }).esEpi, true);
});

test('respiradores de UCI (33157400) no cuentan como EPI', () => {
  assert.equal(puntuar({ cpv: ['33157400'], titulo: 'Suministro de 35 respiradores de alta gama' }).esEpi, false);
});

test('cajón de sastre: el EPI perdido entre muchos CPV baja la nota', () => {
  const cpv = ['38543000', '43800000', '42413000', '34324100', '38548000', '38410000', '39717200', '42610000'];
  const r = puntuar({ cpv, titulo: 'Equipamiento de taller de automoción' });
  assert.equal(r.nivel, 'baja');
});

test('anuncio previo suma', () => {
  const a = puntuar({ cpv: ['33735100'], titulo: 'Gafas de protección', esPrevio: false });
  const b = puntuar({ cpv: ['33735100'], titulo: 'Gafas de protección', esPrevio: true });
  assert.equal(b.encaje - a.encaje, 10);
});

test('hora de Madrid a UTC respeta el horario de verano e invierno', () => {
  assert.equal(horaMadridAISO('2026-10-29', '13:00:00'), '2026-10-29T12:00:00.000Z'); // invierno (+1)
  assert.equal(horaMadridAISO('2026-07-01', '13:00:00'), '2026-07-01T11:00:00.000Z'); // verano (+2)
  assert.equal(horaMadridAISO('2026-07-01', null), '2026-07-01T21:59:00.000Z');       // sin hora → 23:59
});

test('PLACSP: lee la licitación de EPI con sus datos y descarta la de vehículos', () => {
  const r = leerPlacsp(fx('placsp_epi_lyma.xml'), 'placsp', AHORA);
  assert.ok(r);
  assert.match(r.id, /^placsp:\d+$/);
  assert.equal(r.cpv[0], '18143000');
  assert.ok(r.presupuesto_sin_iva > 0);
  assert.ok(r.documentos.length > 0);
  assert.equal(leerPlacsp(fx('placsp_vehiculos.xml'), 'placsp', AHORA), null);
});

test('TED: aviso de cascos en plazo', () => {
  const r = leerTed({
    'publication-number': '1-2026', 'notice-type': 'cn-standard', 'classification-cpv': ['18444200'],
    'notice-title': { spa: 'Polonia – Cascos de seguridad – Dostawa kasków' }, 'title-proc': { pol: 'Dostawa kasków' },
    'buyer-country': ['POL'], 'deadline-receipt-tender-date-lot': ['2026-11-20+01:00'], 'publication-date': '2026-10-10+02:00',
  }, AHORA);
  assert.equal(r.pais, 'PL');
  assert.equal(r.estado, 'en_plazo');
  assert.equal(r.encaje_nivel, 'alta');
  assert.equal(r.resumen_estado, 'pendiente');
});

test('NUTS → provincia', () => {
  assert.equal(provinciaPorNuts('ES213'), 'Bizkaia');
  assert.equal(provinciaPorNuts('ES51'), 'Cataluña');
  assert.equal(provinciaPorNuts('FR101'), null);
});

test('qué se resume', () => {
  assert.equal(debeResumirse('alta', 'en_plazo', 2), 'pendiente');
  assert.equal(debeResumirse('alta', 'en_plazo', 0), 'sin_pliegos');
  assert.equal(debeResumirse('baja', 'en_plazo', 2), 'no_aplica');
  assert.equal(debeResumirse('alta', 'adjudicada', 2), 'no_aplica');
});

test('lotes: único, por lotes y encaje por lote', async () => {
  const { analizar } = await import('../supabase/functions/lc-recolector/nucleo.js');
  const base = { cpv: ['18143000'], encaje_nivel: 'alta', presupuesto_sin_iva: 1000, procedimiento: 'Abierto simplificado' };
  const u = analizar({ ...base, datos: { lotes: [] } });
  assert.equal(u.lotes_modo, 'unico'); assert.ok(u.senales.includes('Lote único')); assert.equal(u.importe_abordable, 1000);
  assert.ok(u.senales.includes('Simplificado: exige ROLECE'));
  const v = analizar({ ...base, datos: { presentacion_lotes: '3', max_lotes_oferta: 1, lotes: [
    { id: '1', nombre: 'Guantes de nitrilo desechables', importe: 300, cpv: ['18424300'] },
    { id: '2', nombre: 'Calzado de seguridad', importe: 700, cpv: ['18830000'] }] } });
  assert.equal(v.lotes_modo, 'varios'); assert.equal(v.n_lotes, 2);
  assert.equal(v.datos.lotes[0].nivel, 'alta'); assert.equal(v.datos.lotes[1].nivel, 'baja');
  assert.equal(v.importe_abordable, 300);
  assert.ok(v.senales.includes('Máx. 1 lotes por empresa'));
  assert.ok(v.senales.includes('1 de 2 lotes nos encajan'));
  const c = analizar({ ...base, datos: { lotes: [], criterios: [
    { criterio: 'Oferta económica', tipo: 'fórmula', peso: 55 }, { criterio: 'Reducción del plazo de entrega', tipo: 'fórmula', peso: 25 },
    { criterio: 'Oferta técnica con muestras', tipo: 'juicio de valor', peso: 20 }] } });
  for (const x of ['Precio 55 %', 'Juicio de valor 20 %', 'Puntúa la rapidez de entrega', 'Muestras']) assert.ok(c.senales.includes(x), x);
});

test('el compresor de un lote de ERA no cuenta como nuestro', async () => {
  const { puntuar } = await import('../supabase/functions/lc-recolector/nucleo.js');
  assert.equal(puntuar({ cpv: ['35111100', '42123400'], titulo: 'Compresor de carga de botellas de aire respirable para equipos ERA' }).nivel, 'baja');
  assert.equal(puntuar({ cpv: ['35111100', '42123400'], titulo: 'Suministro de equipos de respiración autónomos (E.R.A.) y compresor de carga para ERA' }).nivel, 'alta');
});

test('catalán, gallego y euskera: las palabras de EPI también cuentan', () => {
  const casos = [
    ['Subministrament de guants de nitril d\'un sol ús', 'manos'],
    ['Adquisició de mascaretes FFP2 i màscares completes', 'respiratoria'],
    ['Subministrament d\'ulleres de protecció i pantalles facials', 'ocular'],
    ['Compra de cascs de seguretat per a la brigada', 'cabeza'],
    ['Protectors auditius i taps d\'escuma', 'auditiva'],
    ['Detectors portàtils de gas i explosímetres', 'deteccion'],
    ['Subministración de luvas de traballo e lentes de protección', 'manos'],
    ['Subministración de luvas de traballo e lentes de protección', 'ocular'],
    ['Segurtasun-kaskoak eta eskularruak erosteko kontratua', 'cabeza'],
    ['Segurtasun-kaskoak eta eskularruak erosteko kontratua', 'manos'],
  ];
  for (const [titulo, familia] of casos) {
    const r = puntuar({ cpv: [], titulo });
    assert.equal(r.esEpi, true, titulo);
    assert.ok(r.familias.includes(familia), `${titulo} → ${familia} (sale ${r.familias})`);
  }
  assert.equal(puntuar({ cpv: [], titulo: "Subministrament d'equips de protecció individual (EPI)" }).esEpi, true);
  assert.equal(puntuar({ cpv: [], titulo: 'Banakako babes-ekipamendua hornitzea' }).esEpi, true);
});

test('catalán: falsos positivos que no son EPI', () => {
  for (const t of ['Rehabilitació de façanes del casc antic', 'Obres al nucli antic i al casc urbà', 'Subministrament d\'ulleres graduades per a l\'alumnat', 'Servei de manteniment de la piscina']) {
    assert.equal(puntuar({ cpv: ['45000000'], titulo: t }).esEpi, false, t);
  }
});

test('señales con criterios en catalán (Preu, mostres)', async () => {
  const { analizar } = await import('../supabase/functions/lc-recolector/nucleo.js');
  const c = analizar({ cpv: ['18424300'], encaje_nivel: 'alta', presupuesto_sin_iva: 1000, datos: { lotes: [], criterios: [
    { criterio: 'Preu: Proposta econòmica', tipo: 'fórmula', peso: 70 }, { criterio: 'Lliurament de mostres', tipo: 'juicio de valor', peso: 30 }] } });
  for (const x of ['Precio 70 %', 'Juicio de valor 30 %', 'Muestras']) assert.ok(c.senales.includes(x), x);
});

test('PSCP: ficha de guantes del Consorci Sanitari Integral (CSI-2027-3)', async () => {
  const { leerPscp } = await import('../supabase/functions/lc-recolector/nucleo.js');
  const det = JSON.parse(fx('pscp_guants_csi.json'));
  const item = { id: 300912148, fasesVigents: { ANUNCI_EN_TERMINI: { dataPublicacio: '2026-10-21T10:02:14.000Z' } } };
  const r = leerPscp(det, item, AHORA);
  assert.equal(r.id, 'pscp:634eaeed-d90f-4eb4-afd2-0b60b9703c3d');
  assert.equal(r.fuente, 'pscp');
  assert.equal(r.expediente, 'CSI-2027-3');
  assert.equal(r.estado, 'en_plazo');
  assert.equal(r.presupuesto_sin_iva, 287261);
  assert.equal(r.plazo_presentacion, '2026-11-23T13:00:28.000Z');
  assert.equal(r.fecha_publicacion, '2026-10-21');
  assert.ok(r.cpv.includes('33141420'));
  assert.ok(r.familias.includes('manos'));
  assert.equal(r.n_lotes, 6);
  assert.equal(r.organo_nif, 'Q5856254G');
  assert.ok(r.documentos.some((d) => d.tipo === 'PCAP' && /\/portal-api\/descarrega-document\/\d+\/[0-9A-F]+$/.test(d.url)));
  assert.equal(r.resumen_estado, 'pendiente');
});

test('PSCP: EPI sin lotes, anuncio previo y obras', async () => {
  const { leerPscp } = await import('../supabase/functions/lc-recolector/nucleo.js');
  const epi = leerPscp(JSON.parse(fx('pscp_epi_sense_lots.json')), {}, AHORA);
  assert.equal(epi.lotes_modo, 'unico');
  assert.equal(epi.provincia, 'Girona');
  assert.ok(epi.senales.includes('Simplificado: exige ROLECE'));
  // El previo real de la PSCP es de balizas (no EPI); con un título de EPI sí entra, como previo.
  const previo = JSON.parse(fx('pscp_previ.json'));
  assert.equal(leerPscp(previo, { fasesVigents: { ANUNCI_PREVI: {} } }, AHORA), null);
  previo.titol = 'Subministrament de cascs de seguretat i guants de treball';
  const p = leerPscp(previo, { fasesVigents: { ANUNCI_PREVI: {} } }, AHORA);
  assert.equal(p.estado, 'previo'); assert.equal(p.es_previo, true);
  const obra = JSON.parse(fx('pscp_epi_sense_lots.json'));
  obra.dades.publicacio.dadesBasiquesPublicacio.tipusContracte = { id: 395, text: 'Obres' };
  assert.equal(leerPscp(obra, {}, AHORA), null);
});

test('PLACSP agregado: lo que viene de la PSCP va a la misma fila (pscp:<expediente>)', async () => {
  const { idPscpDeUrl } = await import('../supabase/functions/lc-recolector/nucleo.js');
  assert.equal(idPscpDeUrl('https://contractaciopublica.cat/ca/detall-publicacio/634EAEED-d90f-4eb4-afd2-0b60b9703c3d/300912148'), 'pscp:634eaeed-d90f-4eb4-afd2-0b60b9703c3d');
  assert.equal(idPscpDeUrl('https://contrataciondelestado.es/wps/poc?uri=deeplink:detalle_licitacion&idEvl=x'), null);
  const xml = fx('placsp_epi_lyma.xml').replace(/<link href="[^"]+"/, '<link href="https://contractaciopublica.cat/ca/detall-publicacio/634eaeed-d90f-4eb4-afd2-0b60b9703c3d/300912148"');
  assert.equal(leerPlacsp(xml, 'placsp_agregada', AHORA).id, 'pscp:634eaeed-d90f-4eb4-afd2-0b60b9703c3d');
  assert.match(leerPlacsp(fx('placsp_epi_lyma.xml'), 'placsp_agregada', AHORA).id, /^placsp_agregada:\d+$/);
});
