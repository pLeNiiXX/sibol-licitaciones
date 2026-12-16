// Sube un resumen (ver docs/RESUMEN_PLIEGOS.md):
//   node scripts/guardar-resumen.mjs trabajo/<carpeta>
//   node scripts/guardar-resumen.mjs trabajo/<carpeta> --error "Pliegos escaneados sin texto"
//   node scripts/guardar-resumen.mjs trabajo/<carpeta> --solo-validar   (comprueba sin subir)
import fs from 'node:fs';
import path from 'node:path';
import { rest } from './servicio.mjs';

const dir = process.argv[2];
if (!dir) { console.error('Uso: node scripts/guardar-resumen.mjs trabajo/<carpeta> [--error "motivo"]'); process.exit(2); }
const ficha = JSON.parse(fs.readFileSync(path.join(dir, 'ficha.json'), 'utf8'));
const iErr = process.argv.indexOf('--error');

let cambio;
if (iErr > 0) {
  cambio = { resumen_estado: 'error', resumen: { error: process.argv[iErr + 1] || 'sin motivo' }, resumen_fecha: new Date().toISOString() };
} else {
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'resumen.json'), 'utf8'));
  const fallos = [];
  for (const k of ['que_compran', 'documentacion', 'plazos', 'recomendacion', 'checklist', 'fuentes']) if (r[k] == null) fallos.push(`falta «${k}»`);
  if (r.recomendacion && !['presentarse', 'estudiar', 'no_ir'].includes(r.recomendacion.decision)) fallos.push('recomendacion.decision debe ser presentarse | estudiar | no_ir');
  if (r.documentacion && typeof r.documentacion !== 'object') fallos.push('documentacion debe ser un objeto con sobre_a/sobre_b/…');
  if (!Array.isArray(r.plazos)) fallos.push('plazos debe ser una lista');
  if (r.referencias != null) {
    if (!Array.isArray(r.referencias)) fallos.push('referencias debe ser una lista');
    else r.referencias.forEach((x, i) => {
      if (!x?.pide) fallos.push(`referencias[${i}] sin «pide»`);
      if (!['cumple', 'parcial', 'alternativa', 'no_cumple', 'no_tenemos'].includes(x?.encaje)) fallos.push(`referencias[${i}].encaje debe ser cumple | parcial | alternativa | no_cumple | no_tenemos`);
      if (x?.encaje !== 'no_tenemos' && !(x?.sibol || []).length) fallos.push(`referencias[${i}] dice «${x?.encaje}» pero no trae ninguna referencia SIBOL`);
      (x?.sibol || []).forEach((s, j) => { if (!s?.pn) fallos.push(`referencias[${i}].sibol[${j}] sin P/N`); });
      // Comprobación contra las fichas técnicas (datos/fichas_sibol.json)
      const comp = x?.comprobacion;
      if (comp != null && !Array.isArray(comp)) fallos.push(`referencias[${i}].comprobacion debe ser una lista`);
      (Array.isArray(comp) ? comp : []).forEach((c, j) => {
        if (!c?.exige) fallos.push(`referencias[${i}].comprobacion[${j}] sin «exige»`);
        if (!['cumple', 'no_cumple', 'no_consta', 'no_aplica'].includes(c?.estado)) fallos.push(`referencias[${i}].comprobacion[${j}].estado debe ser cumple | no_cumple | no_consta | no_aplica`);
        if (c?.estado === 'cumple' && !c?.ficha) fallos.push(`referencias[${i}].comprobacion[${j}] dice «cumple» sin citar la ficha`);
      });
      const est = new Set((Array.isArray(comp) ? comp : []).map((c) => c?.estado));
      if (x?.encaje === 'cumple' && (est.has('no_cumple') || est.has('no_consta'))) fallos.push(`referencias[${i}] dice «cumple» pero su comprobación tiene exigencias sin cumplir o sin constar (sería «parcial» o «no_cumple»)`);
      if (['cumple', 'parcial', 'alternativa'].includes(x?.encaje) && est.has('no_cumple')) console.warn(`⚠ referencias[${i}] «${x.pide}»: hay una exigencia no_cumple y el encaje es «${x.encaje}»; si es obligatoria, va «no_cumple»`);
      if ((x?.sibol || []).length && !(Array.isArray(comp) && comp.length)) console.warn(`⚠ referencias[${i}] «${x.pide}» sin «comprobacion» contra las fichas técnicas`);
    });
  }
  if (!Array.isArray(r.checklist) || !r.checklist.length) fallos.push('checklist vacío');
  // Cada dato con referencia: se comprueba en las listas principales.
  const sinRef = [];
  for (const [nombre, lista] of [['plazos', r.plazos], ['criterios', r.criterios], ['exigencias_tecnicas', r.exigencias_tecnicas],
    ...Object.entries(r.documentacion || {}).map(([k, v]) => [`documentacion.${k}`, v])]) {
    (Array.isArray(lista) ? lista : []).forEach((x, i) => { if (x && typeof x === 'object' && !x.ref) sinRef.push(`${nombre}[${i}]`); });
  }
  if (sinRef.length) fallos.push('sin «ref»: ' + sinRef.slice(0, 8).join(', ') + (sinRef.length > 8 ? '…' : ''));
  if (fallos.length) { console.error('✗ No se guarda:\n  - ' + fallos.join('\n  - ')); process.exit(1); }
  const catalogo = fs.readFileSync(new URL('../datos/catalogo_sibol_2026.tsv', import.meta.url), 'utf8');
  const conocidos = new Set(catalogo.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0].trim()));
  const raros = (r.referencias || []).flatMap((x) => (x.sibol || []).map((s) => s.pn)).filter((pn) => !conocidos.has(pn));
  if (raros.length) console.warn('⚠ P/N que no están en datos/catalogo_sibol_2026.tsv (revísalos):', raros.join(', '));
  if (process.argv.includes('--solo-validar')) { console.log(`✓ ${ficha.id}: resumen válido (no se ha subido)`); process.exit(0); }
  cambio = { resumen: { ...r, generado: new Date().toISOString() }, resumen_estado: 'hecho', resumen_fecha: new Date().toISOString() };
}

const filas = await rest(`lc_licitaciones?id=eq.${encodeURIComponent(ficha.id)}`, {
  method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(cambio),
});
if (!filas?.length) { console.error('✗ No existe la licitación', ficha.id); process.exit(1); }
console.log(`✓ ${ficha.id} → ${cambio.resumen_estado}`);
