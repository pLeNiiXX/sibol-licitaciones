/* ============================================================================
   SIBOL Licitaciones · web/js/db.js
   Todas las consultas del panel. El usuario solo LEE lc_licitaciones y
   lc_recolector; escribe en lc_seguimiento y puede pedir un resumen (RPC).
   ========================================================================= */
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// Panel abierto sin usuario (decisión de Xabi, 15-oct-2026; ver sql/005_acceso_abierto.sql):
// todo va con la clave pública y la base decide qué se puede leer y escribir.
let cliente = null;
export function configurar() {
  if (!window.supabase?.createClient) throw new Error('No se ha cargado vendor/supabase.js.');
  cliente ??= window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return cliente;
}

export class ErrorDatos extends Error {
  constructor(mensaje) { super(mensaje); }
}

function traducir(e) {
  const msg = String(e?.message || '');
  const estado = e?.status || e?.statusCode;
  if (estado === 403 || e?.code === '42501') return new ErrorDatos('No tienes permiso para hacer esto.');
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return new ErrorDatos('No hay conexión con el servidor. Comprueba tu red.');
  return new ErrorDatos('No se ha podido completar la operación. Vuelve a intentarlo.');
}

async function traer(consulta, contexto) {
  let r;
  try { r = await consulta; } catch (e) { console.error('[db]', contexto, e); throw traducir(e); }
  if (r?.error) { console.error('[db]', contexto, r.error); throw traducir(r.error); }
  return r?.data;
}

const CAMPOS_LISTA = [
  'id', 'fuente', 'titulo', 'organo', 'provincia', 'pais', 'estado', 'es_previo', 'tipo_contrato',
  'presupuesto_sin_iva', 'moneda', 'familias', 'encaje', 'encaje_nivel', 'plazo_presentacion',
  'fecha_publicacion', 'resumen_estado', 'adjudicatario', 'importe_adjudicacion', 'vence_estimado',
  'primera_vez', 'titulo_es:datos->>titulo_es', 'decision:resumen->recomendacion->>decision',
  'lotes_modo', 'n_lotes', 'importe_abordable', 'senales', 'expediente', 'organo_nif',
  'lotes:datos->lotes', 'refs_ia:resumen->referencias', 'lotes_ia:resumen->lotes',
].join(',');

/** Abiertas: en plazo (plazo futuro) o anuncio previo. Las de webs propias a veces no
 *  dicen la fecha fin en el listado (Fundación ONCE): cuentan mientras la web las dé por abiertas. */
export async function abiertas() {
  const ahora = new Date().toISOString();
  return traer(
    cliente.from('lc_licitaciones').select(CAMPOS_LISTA)
      .or(`plazo_presentacion.gt.${ahora},estado.eq.previo,and(fuente.like.web_*,estado.eq.en_plazo,plazo_presentacion.is.null)`)
      .in('estado', ['en_plazo', 'previo', 'evaluacion', 'otro'])
      .order('encaje', { ascending: false }).order('plazo_presentacion', { ascending: true, nullsFirst: false })
      .limit(2000),
    'abiertas');
}

/** Anuncios previos recientes (los de hace más de un año que nunca se convirtieron en licitación, fuera). */
export async function previos() {
  const hace = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  return traer(cliente.from('lc_licitaciones').select(CAMPOS_LISTA).eq('estado', 'previo').gte('fecha_publicacion', hace)
    .order('encaje', { ascending: false }).limit(1000), 'previos');
}

/** Radar de renovaciones: contratos de EPI adjudicados que vencen en los próximos 18 meses. */
export async function renovaciones() {
  const hoy = new Date();
  const hasta = new Date(hoy.getTime() + 548 * 86400000).toISOString().slice(0, 10);
  return traer(
    cliente.from('lc_licitaciones').select(CAMPOS_LISTA)
      .not('vence_estimado', 'is', null)
      .gte('vence_estimado', hoy.toISOString().slice(0, 10)).lte('vence_estimado', hasta)
      .order('vence_estimado', { ascending: true }).limit(2000),
    'renovaciones');
}

/** Panel de inicio: EPI publicadas en los últimos 30 días (solo lo justo para el gráfico).
 *  Los avisos de adjudicación de TED no cuentan como «publicadas»: no son licitaciones nuevas. */
export async function publicadasMes() {
  const desde = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  return traer(cliente.from('lc_licitaciones').select('fecha_publicacion,encaje_nivel')
    .gte('fecha_publicacion', desde).not('estado', 'in', '(adjudicada,resuelta,anulada)').limit(5000), 'publicadas mes');
}

/** Último parte diario «Mirar sí o sí» (lo escribe la tarea de cada mañana). */
export async function parteDiario() {
  const r = await traer(cliente.from('lc_parte_diario').select('*').order('fecha', { ascending: false }).limit(1), 'parte diario');
  return r?.[0] || null;
}

export async function porIds(ids) {
  if (!ids.length) return [];
  return traer(cliente.from('lc_licitaciones').select(CAMPOS_LISTA).in('id', ids).limit(2000), 'por ids');
}

/** Búsqueda amplia en el radar: cada palabra (o su sinónimo) tiene que salir; si no hay nada, vale con alguna. */
export async function buscar({ grupos, apodos = [] }) {
  const limpia = (x) => String(x).replace(/[%,()*."\\]/g, ' ').trim();
  const cond = (vs) => vs.map(limpia).filter((v) => v.length >= 3)
    .flatMap((v) => ['titulo', 'organo', 'adjudicatario', 'expediente'].map((c) => `${c}.ilike.%${v}%`)).join(',');
  const pedir = (conds) => {
    let q = cliente.from('lc_licitaciones').select(CAMPOS_LISTA);
    for (const c of conds) if (c) q = q.or(c);
    return traer(q.order('fecha_publicacion', { ascending: false, nullsFirst: false }).limit(500), 'buscar');
  };
  const vistas = new Map();
  const juntar = (filas) => filas.forEach((f) => vistas.set(f.id, f));
  juntar(await pedir(grupos.map(cond)));
  for (const a of apodos) juntar(await pedir(a.map((p) => cond([p]))));
  if (!vistas.size && grupos.length > 1) juntar(await pedir([cond(grupos.flat())]));
  return [...vistas.values()];
}

export async function licitacion(id) {
  return traer(cliente.from('lc_licitaciones').select('*').eq('id', id).single(), 'licitación');
}

export async function seguimientos() {
  return traer(cliente.from('lc_seguimiento').select('*'), 'seguimiento');
}

export async function guardarSeguimiento(fila) {
  return traer(cliente.from('lc_seguimiento').upsert(fila, { onConflict: 'licitacion_id' }).select('*').single(), 'guardar seguimiento');
}

export async function pedirResumen(id) {
  return traer(cliente.rpc('lc_pedir_resumen', { p_id: id }), 'pedir resumen');
}

export async function estadoRadar() {
  return traer(cliente.from('lc_recolector').select('fuente,ultima_pasada,ultima_ok,ultimo_error,stats'), 'radar');
}

/* ------------------------------------------------------------ v2: CPV, historial, competencia */

/** Códigos padre de un CPV (35113410 → 35113400 → 35113000 → 35110000 → 35100000 → 35000000). */
export function padresCpv(c) {
  const out = []; let d = String(c).slice(0, 8).split('');
  for (let i = 7; i >= 2; i--) {
    if (d[i] !== '0') { d = d.slice(); d[i] = '0'; out.push(d.join('')); }
  }
  return out;
}

export async function cpvInfo(codigos) {
  const todos = [...new Set(codigos.flatMap((c) => [c, ...padresCpv(c)]))];
  if (!todos.length) return { nombres: {}, mapa: [] };
  const [nombres, mapa] = await Promise.all([
    traer(cliente.from('lc_cpv').select('cpv,nombre').in('cpv', todos), 'cpv'),
    traer(cliente.from('lc_cpv_sibol').select('cpv,familia,grupo,refs').in('cpv', todos), 'cpv sibol'),
  ]);
  return { nombres: Object.fromEntries(nombres.map((x) => [x.cpv, x.nombre])), mapa };
}

/** Licitaciones de EPI anteriores del mismo órgano (por NIF si lo hay; si no, por nombre). */
export async function historialOrgano(l) {
  let q = cliente.from('lc_licitaciones').select('id,titulo,fecha_publicacion,estado,presupuesto_sin_iva,moneda,adjudicatario,importe_adjudicacion,fecha_adjudicacion,vence_estimado,encaje_nivel,adjudicaciones:datos->adjudicaciones,titulo_es:datos->>titulo_es')
    .neq('id', l.id).order('fecha_publicacion', { ascending: false, nullsFirst: false }).limit(40);
  if (l.organo_nif) q = q.eq('organo_nif', l.organo_nif);
  else if (l.organo) q = q.eq('organo', l.organo);
  else return [];
  return traer(q, 'historial');
}

export async function competencia({ buscar = null, familia = null, ambito = 'es' } = {}) {
  return traer(cliente.rpc('lc_competencia', { p_buscar: buscar || null, p_familia: familia || null, p_ambito: ambito }), 'competencia');
}

export async function adjudicacionesDe(empresa, nif) {
  let q = cliente.from('lc_v_adjudicaciones').select('*').order('fecha', { ascending: false, nullsFirst: false }).limit(300);
  q = nif ? q.eq('ganador_nif', nif) : q.ilike('ganador', empresa);
  return traer(q, 'adjudicaciones');
}
