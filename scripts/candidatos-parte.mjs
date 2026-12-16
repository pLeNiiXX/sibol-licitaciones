// Parte diario «Mirar sí o sí» · paso 1: elige las candidatas (ver docs/RESUMEN_PLIEGOS.md §Parte diario).
//   node scripts/candidatos-parte.mjs            → escribe trabajo/parte/candidatas.json y lo resume en pantalla
// Junta lo abierto que encaja, lo que seguimos, anuncios previos y contratos que vencen pronto,
// les pone una nota de urgencia (no es IA: reglas fijas) y deja las 25 mejores para que la tarea
// diaria escriba el parte con sus palabras.
import fs from 'node:fs';
import { rest } from './servicio.mjs';
import { interesSibol } from '../web/js/interes.js';

const DIA = 86400000;
const ahora = Date.now();
const hoyISO = new Date(ahora).toISOString();
const CAMPOS = [
  'id', 'fuente', 'titulo', 'organo', 'provincia', 'pais', 'estado', 'es_previo', 'presupuesto_sin_iva', 'importe_abordable',
  'moneda', 'familias', 'encaje', 'encaje_nivel', 'plazo_presentacion', 'fecha_publicacion', 'primera_vez', 'vence_estimado',
  'adjudicatario', 'lotes_modo', 'n_lotes', 'senales', 'resumen_estado', 'lotes:datos->lotes', 'lotes_ia:resumen->lotes',
  'refs_ia:resumen->referencias', 'recomendacion:resumen->recomendacion', 'que_compran:resumen->>que_compran',
  'banderas:resumen->banderas_rojas', 'muestras:resumen->muestras',
].join(',');
const sel = `select=${encodeURIComponent(CAMPOS)}`;

const [abiertas, previos, renov, segs] = await Promise.all([
  rest(`lc_licitaciones?${sel}&encaje_nivel=in.(alta,media)&plazo_presentacion=gt.${hoyISO}&estado=in.(en_plazo,evaluacion,otro)&limit=2000`),
  rest(`lc_licitaciones?${sel}&encaje_nivel=in.(alta,media)&estado=eq.previo&fecha_publicacion=gte.${new Date(ahora - 120 * DIA).toISOString().slice(0, 10)}&limit=500`),
  rest(`lc_licitaciones?${sel}&encaje_nivel=in.(alta,media)&vence_estimado=gte.${hoyISO.slice(0, 10)}&vence_estimado=lte.${new Date(ahora + 120 * DIA).toISOString().slice(0, 10)}&limit=500`),
  rest('lc_seguimiento?select=licitacion_id,estado,responsable,fecha_interna,notas'),
]);
const seg = new Map(segs.map((s) => [s.licitacion_id, s]));

function nota(l, tipo) {
  const s = seg.get(l.id);
  if (s?.estado === 'descartada' || s?.estado === 'perdida' || s?.estado === 'ganada') return null;
  const i = interesSibol(l);
  const dec = l.recomendacion?.decision;
  const motivos = [];
  let p = 0;
  if (i.si) { p += 40; motivos.push(i.motivo); }
  if (dec === 'presentarse') { p += 30; motivos.push('Resumen IA: presentarse'); }
  else if (dec === 'estudiar') { p += 10; motivos.push('Resumen IA: estudiar'); }
  else if (dec === 'no_ir') { p -= 50; motivos.push('Resumen IA: no ir'); }
  if (['interesa', 'preparando', 'presentada'].includes(s?.estado)) { p += 25; motivos.push(`La seguimos: ${s.estado}`); }
  if (tipo === 'abierta' && l.plazo_presentacion) {
    const d = (new Date(l.plazo_presentacion) - ahora) / DIA;
    if (d <= 3) { p += 25; motivos.push('Cierra en 3 días o menos'); } else if (d <= 7) { p += 15; motivos.push('Cierra esta semana'); }
  }
  if (tipo === 'previo') { p += 10; motivos.push('Anuncio previo: llegar antes que nadie'); }
  if (tipo === 'renovacion') { p += 5; motivos.push(`Vence el ${l.vence_estimado}: volverá a salir`); }
  if (l.primera_vez && ahora - new Date(l.primera_vez) < 36 * 3600 * 1000) { p += 10; motivos.push('Nueva (últimas 36 h)'); }
  const eur = (l.moneda && l.moneda !== 'EUR') ? 0 : (l.importe_abordable ?? l.presupuesto_sin_iva ?? 0);
  if (eur > 0) p += Math.min(15, Math.round(Math.log10(eur) * 3) - 9);
  if (l.encaje_nivel === 'alta') p += 10;
  return { p, motivos, interesa: i.si };
}

const filas = [];
for (const [lista, tipo] of [[abiertas.filter((l) => !l.es_previo), 'abierta'], [previos, 'previo'], [renov, 'renovacion']]) {
  for (const l of lista) {
    const n = nota(l, tipo);
    if (!n || n.p < 20) continue;
    filas.push({
      licitacion_id: l.id, tipo, puntos: n.p, interesa: n.interesa, motivos: n.motivos,
      titulo: l.titulo, organo: l.organo, lugar: l.pais && l.pais !== 'ES' ? l.provincia || l.pais : l.provincia,
      presupuesto: l.presupuesto_sin_iva, nuestro: l.importe_abordable, moneda: l.moneda, cierra: l.plazo_presentacion,
      vence: l.vence_estimado, lo_tiene: l.adjudicatario, encaje: l.encaje, senales: l.senales,
      seguimiento: seg.get(l.id)?.estado || null, responsable: seg.get(l.id)?.responsable || null,
      resumen_ia: l.resumen_estado === 'hecho' ? { decision: l.recomendacion?.decision, porque: l.recomendacion?.porque, que_compran: l.que_compran,
        banderas_rojas: (l.banderas || []).map((b) => b.texto).slice(0, 3), muestras: l.muestras?.exigidas ?? null,
        articulos: (l.refs_ia || []).reduce((a, r) => (a[r.encaje] = (a[r.encaje] || 0) + 1, a), {}) } : null,
    });
  }
}
const unicas = [...new Map(filas.sort((a, b) => b.puntos - a.puntos).map((f) => [f.licitacion_id, f])).values()].slice(0, 25);
fs.mkdirSync('trabajo/parte', { recursive: true });
fs.writeFileSync('trabajo/parte/candidatas.json', JSON.stringify({ generado: hoyISO, candidatas: unicas }, null, 1));
console.log(`${unicas.length} candidatas → trabajo/parte/candidatas.json`);
for (const f of unicas.slice(0, 12)) console.log(`${String(f.puntos).padStart(3)}  ${f.tipo.padEnd(10)} ${f.titulo.slice(0, 80)} · ${f.cierra?.slice(0, 10) || f.vence || ''}`);
