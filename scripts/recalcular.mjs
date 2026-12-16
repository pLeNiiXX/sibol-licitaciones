// Recalcula lotes y señales (nucleo.analizar) de todo lo guardado, sin descargar nada.
//   node scripts/recalcular.mjs [--solo-sin]   (--solo-sin: solo filas sin lotes_modo)
// En PLACSP y PSCP también SUBE la nota de encaje cuando ahora se entiende un título o una
// descripción que antes no (p. ej. palabras nuevas en catalán, gallego o euskera). La nota se
// calcula con la fecha en que entró la licitación (primera_vez), como se hizo entonces. No baja
// notas: al recalcular todo cambiaban también filas viejas por detalles ajenos (CPV repetidos).
import { analizar, puntuar, debeResumirse } from '../supabase/functions/lc-recolector/nucleo.js';
import { rest } from './servicio.mjs';
const soloSin = process.argv.includes('--solo-sin');
const TEXTO = /^(El título (nombra producto SIBOL|habla de EPI)|La descripción menciona EPI)/;
const CON_NOTA = new Set(['placsp', 'placsp_agregada', 'pscp']);

/** Nota nueva si ahora se entiende texto que antes no y sube; si no, null. */
function notaNueva(f) {
  if (!CON_NOTA.has(f.fuente)) return null;
  const r = puntuar({ cpv: f.cpv, titulo: f.titulo, descripcion: f.descripcion || '', esPrevio: f.es_previo, plazo: f.plazo_presentacion, ahora: new Date(f.primera_vez) });
  const antes = (f.encaje_motivos || []).find((m) => TEXTO.test(m));
  const ahora = r.motivos.find((m) => TEXTO.test(m));
  if (!r.esEpi || !ahora || ahora === antes || r.encaje <= f.encaje) return null;
  return { familias: r.familias, encaje: r.encaje, encaje_nivel: r.nivel, encaje_motivos: r.motivos,
    resumen_estado: debeResumirse(r.nivel, f.estado, (f.documentos || []).length) };
}

let desde = '', total = 0, notas = 0;
for (;;) {
  const filas = await rest(`lc_licitaciones?select=id,fuente,titulo,descripcion,cpv,datos,es_previo,estado,documentos,primera_vez,encaje,encaje_nivel,encaje_motivos,presupuesto_sin_iva,procedimiento,plazo_presentacion&order=id&limit=500${desde ? `&id=gt.${encodeURIComponent(desde)}` : ''}${soloSin ? '&lotes_modo=is.null' : ''}`);
  if (!filas.length) break;
  const cambios = filas.map((f) => {
    const n = notaNueva(f);
    if (n) notas++;
    return { id: f.id, ...(n || {}), ...analizar({ ...f, ...(n || {}) }) };
  });
  total += await rest('rpc/lc_actualizar_derivados', { method: 'POST', body: JSON.stringify({ filas: cambios }) });
  desde = filas[filas.length - 1].id;
  process.stdout.write(`\r${total} recalculadas, ${notas} con nota nueva`);
}
console.log('\nhecho');
