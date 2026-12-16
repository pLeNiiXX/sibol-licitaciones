/* ============================================================================
   SIBOL Licitaciones · web/js/interes.js
   Regla «Nos interesa» (Xabi, 22-oct-2026). Módulo puro: lo usan el panel
   (app.js) y la tarea diaria (scripts/candidatos-parte.mjs) para que digan lo mismo.
   - Por lotes y se puede ir solo a algunos → interesa si encaja al menos un lote.
   - Entera (lote único o hay que ir a todos) → solo si encaja TODO: todos los lotes y,
     si el resumen IA listó los artículos, referencia nuestra para todos.
   Manda el resumen IA (lotes y artículos) cuando existe; si no, la nota de encaje por lote.
   ========================================================================= */
const LOTE_IA_OK = new Set(['alto', 'medio']);
const REF_OK = new Set(['cumple', 'parcial', 'alternativa']);
export function interesSibol(l) {
  if (!l || l.encaje_nivel === 'baja') return { si: false, motivo: 'Encaje bajo con lo que vendemos' };
  const lotesIa = Array.isArray(l.lotes_ia) ? l.lotes_ia : (l.resumen?.lotes || []);
  const lotes = Array.isArray(l.lotes) ? l.lotes : (l.datos?.lotes || []);
  const refs = Array.isArray(l.refs_ia) ? l.refs_ia : (l.resumen?.referencias || []);
  const encajaLote = (x, i) => {
    const ia = lotesIa.find((y) => String(y.lote) === String(x?.id ?? x?.lote)) || (lotesIa.length === lotes.length ? lotesIa[i] : null);
    return ia ? LOTE_IA_OK.has(ia.encaje) : (x?.nivel ? x.nivel !== 'baja' : false);
  };
  const n = Math.max(lotes.length, lotesIa.length);
  const lista = lotes.length ? lotes : lotesIa;
  const buenos = lista.filter(encajaLote).length;
  const faltan = refs.filter((r) => !REF_OK.has(r.encaje)).length;
  const modo = l.lotes_modo || (n > 1 ? 'varios' : 'unico');
  const segun = lotesIa.length ? ', según el resumen de los pliegos,' : '';
  if (modo === 'varios' || modo === 'uno') {
    if (buenos) return { si: true, motivo: `Se puede ir solo a una parte: ${buenos} de ${n} lote${n === 1 ? '' : 's'} encaja${buenos === 1 ? '' : 'n'} con lo nuestro` };
    return { si: false, motivo: `Va por lotes pero${segun} ninguno de los ${n} es de lo nuestro` };
  }
  if (modo === 'todos' && n > 1 && buenos < n) return { si: false, motivo: `Hay que ir a los ${n} lotes y${segun} ${n - buenos} no son de lo nuestro` };
  if (refs.length && faltan) return { si: false, motivo: `Es entera y de los ${refs.length} artículos hay ${faltan} que no tenemos` };
  if (refs.length) return { si: true, motivo: (refs.length === 1 ? 'Es entera y tenemos referencia para el artículo que piden' : `Es entera y tenemos referencia para los ${refs.length} artículos`) };
  if (modo === 'todos') return { si: true, motivo: `Hay que ir a los ${n} lotes y todos encajan con lo nuestro` };
  return l.encaje_nivel === 'alta'
    ? { si: true, motivo: 'Lote único y encaje alto (falta el resumen IA para confirmar artículo a artículo)' }
    : { si: false, motivo: 'Lote único con encaje medio: hay que mirar si tenemos todo lo que piden' };
}
