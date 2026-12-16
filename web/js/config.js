/* ============================================================================
   SIBOL Licitaciones · web/js/config.js
   Constantes. El panel es abierto (sin usuario): la clave pública solo deja
   leer las tablas lc_* y escribir en lc_seguimiento (sql/005_acceso_abierto.sql).
   El resto del Supabase del CRM sigue cerrado para ella.
   ========================================================================= */
export const SUPABASE_URL = 'https://hjohwgratesdywyycaai.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhqb2h3Z3JhdGVzZHl3eXljYWFpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUwMDQ1MTgsImV4cCI6MjA5MDU4MDUxOH0.HMo8X8ywCCuKCrXCJlUlfsfEJN_GjIXHKnjvUQV-YBs';

export const FAMILIAS = {
  respiratoria: 'Respiratoria', ocular: 'Ocular', auditiva: 'Auditiva', cabeza: 'Cabeza',
  manos: 'Manos', deteccion: 'Detección', soldadura: 'Soldadura', servicios: 'Servicios', epi: 'EPI general',
};
export const ESTADOS = {
  previo: 'Anuncio previo', en_plazo: 'En plazo', evaluacion: 'En evaluación', adjudicada: 'Adjudicada',
  resuelta: 'Formalizada', anulada: 'Anulada', otro: 'Otro',
};
export const SEGUIMIENTO = {
  nueva: 'Sin decidir', interesa: 'Interesa', preparando: 'Preparando', presentada: 'Presentada',
  ganada: 'Ganada', perdida: 'Perdida', descartada: 'Descartada',
};
export const DECISION = { presentarse: 'Presentarse', estudiar: 'Estudiar', no_ir: 'No ir' };
