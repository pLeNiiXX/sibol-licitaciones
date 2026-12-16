// Parte diario «Mirar sí o sí» · paso 2: valida y sube trabajo/parte/parte.json (ver docs/RESUMEN_PLIEGOS.md).
//   node scripts/guardar-parte.mjs [--solo-validar]
// Formato: { "fecha": "AAAA-MM-DD", "titular": "…", "resumen": "…",
//            "items": [ { "licitacion_id": "…", "prioridad": "imprescindible|mirar", "por_que": "…", "que_hacer": "…" } ] }
import fs from 'node:fs';
import { rest } from './servicio.mjs';

const p = JSON.parse(fs.readFileSync('trabajo/parte/parte.json', 'utf8'));
const cand = JSON.parse(fs.readFileSync('trabajo/parte/candidatas.json', 'utf8')).candidatas.map((c) => c.licitacion_id);
const fallos = [];
if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fecha || '')) fallos.push('fecha debe ser AAAA-MM-DD');
if (!p.titular || p.titular.length > 160) fallos.push('titular obligatorio y de 160 caracteres como mucho');
if (!Array.isArray(p.items) || !p.items.length) fallos.push('items debe ser una lista con al menos una licitación');
if ((p.items || []).length > 10) fallos.push('como mucho 10 licitaciones: si todo es importante, nada lo es');
(p.items || []).forEach((x, i) => {
  if (!cand.includes(x.licitacion_id)) fallos.push(`items[${i}] «${x.licitacion_id}» no está entre las candidatas (no inventes ids)`);
  if (!['imprescindible', 'mirar'].includes(x.prioridad)) fallos.push(`items[${i}].prioridad debe ser imprescindible | mirar`);
  if (!x.por_que || x.por_que.length < 20) fallos.push(`items[${i}] sin «por_que» claro`);
  if (!x.que_hacer || x.que_hacer.length < 10) fallos.push(`items[${i}] sin «que_hacer»`);
});
if (fallos.length) { console.error('No se sube. Corrige:\n- ' + fallos.join('\n- ')); process.exit(1); }
if (process.argv.includes('--solo-validar')) { console.log('Parte válido.'); process.exit(0); }
const fila = { fecha: p.fecha, titular: p.titular, resumen: p.resumen || null, items: p.items, generado_en: new Date().toISOString() };
await rest('lc_parte_diario?on_conflict=fecha', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(fila) });
console.log(`Parte del ${p.fecha} subido: ${p.items.length} licitaciones.`);
