/* ============================================================================
   SIBOL Licitaciones · web/js/app.js
   Panel: inicio (dashboard), listas (abiertas, previos, renovaciones, seguimiento, buscar) y ficha.
   Todo lo que viene de las fuentes públicas se escapa antes de pintarse (h()).
   ========================================================================= */
import * as db from './db.js';
import { FAMILIAS, ESTADOS, SEGUIMIENTO, DECISION } from './config.js';
import { interesSibol } from './interes.js';
import { crearBuscador, crearCorrector, variantesServidor, palabras } from './busqueda.js';

const $ = (s, r = document) => r.querySelector(s);
const vista = $('#vista');

/* ------------------------------------------------------------ utilidades */
function h(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function urlSegura(u) { return /^https?:\/\//i.test(String(u || '')) ? h(u) : '#'; }
const fmtEur = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
function dinero(n, moneda = 'EUR') {
  if (n == null) return '—';
  return fmtEur.format(n) + (moneda && moneda !== 'EUR' ? ` ${moneda}` : ' €');
}
function fecha(iso, conHora = false) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return h(iso);
  const f = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' });
  if (!conHora) return f;
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
  return hora === '23:59' ? f : `${f}, ${hora}`;
}
function diasHasta(iso) { return iso ? Math.floor((new Date(iso) - Date.now()) / 86400000) : null; }
function cuentaAtras(iso) {
  const d = diasHasta(iso);
  if (d == null) return '<span class="plazo plazo-nada">Sin plazo</span>';
  if (d < 0) return '<span class="plazo plazo-pasado">Cerrado</span>';
  const clase = d < 3 ? 'plazo-rojo' : d < 10 ? 'plazo-ambar' : '';
  const txt = d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : `${d} días`;
  return `<span class="plazo ${clase}" title="${h(fecha(iso, true))}">${txt}</span>`;
}
function lugar(l) { return l.pais && l.pais !== 'ES' ? (l.provincia || l.pais) : (l.provincia || 'España'); }
function bandera(l) {
  if (l.fuente === 'ted') return '<span class="chip chip-ue" title="Diario Oficial de la UE (TED)">UE</span>';
  if (String(l.fuente).startsWith('web_')) return '<span class="chip chip-web" title="Solo se publica en la web del propio órgano; se revisa una vez por semana">Web propia</span>';
  return '';
}
function nivel(l) { return `<span class="nivel nivel-${h(l.encaje_nivel)}" title="Encaje ${h(l.encaje)}/100">${h(l.encaje)}</span>`; }
function chipsFamilia(f = []) { return f.map((x) => `<span class="chip">${h(FAMILIAS[x] || x)}</span>`).join(''); }
function tituloDe(l) { return l.titulo_es ? l.titulo_es.split(' – ').slice(2).join(' – ') || l.titulo : l.titulo; }
/** En TED el título va en el idioma del país; el aviso trae la categoría CPV en español. */
function categoriaEs(l) { return l.titulo_es ? l.titulo_es.split(' – ')[1] || '' : ''; }
function avisar(msg, tipo = '') {
  const b = $('#aviso');
  b.textContent = msg; b.className = `aviso ${tipo}`; b.hidden = false;
  clearTimeout(avisar.t); avisar.t = setTimeout(() => { b.hidden = true; }, 5000);
}

/* ------------------------------------------------------------ estado */
let segs = new Map();      // licitacion_id → fila de seguimiento
const filtros = { ambito: 'todo', nivel: 'alta_media', familia: '', texto: '' };
// El orden se guarda como «orden2»: el 15-oct el orden por defecto pasó de encaje a fecha de fin
// y así nadie se queda con el antiguo guardado en su navegador.
try { const g = JSON.parse(localStorage.getItem('lc_filtros') || '{}'); Object.assign(filtros, { ambito: g.ambito ?? filtros.ambito, nivel: g.nivel ?? filtros.nivel, familia: g.familia ?? filtros.familia, orden: g.orden2 }); } catch { /* da igual */ }
function guardarFiltros() { try { localStorage.setItem('lc_filtros', JSON.stringify({ ambito: filtros.ambito, nivel: filtros.nivel, familia: filtros.familia, orden2: filtros.orden })); } catch { /* da igual */ } }

async function cargarSeguimientos() {
  segs = new Map((await db.seguimientos()).map((s) => [s.licitacion_id, s]));
}


/* ------------------------------------------------------------ «nos interesa» (regla en interes.js) */
const chipInteres = (l) => { const r = interesSibol(l); return r.si ? `<span class="chip chip-interesa" title="${h(r.motivo)}">★ Nos interesa</span>` : ''; };

/* ------------------------------------------------------------ listas */
const textoLicitacion = (l) => `${l.titulo} ${l.titulo_es || ''} ${l.organo || ''} ${l.provincia || ''} ${l.adjudicatario || ''} ${l.expediente || ''}`;
const buscadores = new WeakMap();
/** Busca sin palabra exacta dentro de una lista ya cargada (ordenado por parecido). */
function buscarEn(lista, texto, textoDe) {
  if (!buscadores.has(lista)) buscadores.set(lista, crearBuscador(lista, textoDe));
  return buscadores.get(lista)(texto);
}
/** ¿Se puede presentar oferta ahora? (radar) */
function radarAbierta(l) {
  if (!['en_plazo', 'otro', 'evaluacion'].includes(l.estado)) return false;
  if (l.plazo_presentacion) return new Date(l.plazo_presentacion) > Date.now();
  return String(l.fuente || '').startsWith('web_') && l.estado === 'en_plazo';
}
const pasaEstado = (abierta, previo, est) => est === 'todas' || (est === 'abiertas' ? abierta : !abierta && !previo);
function botonesEstado(est, { todas = 'Todas', abiertas = 'Abiertas', cerradas = 'Cerradas', id = 'estado-b' } = {}) {
  return `<div class="segmentos filtro-estado" role="group" aria-label="Abiertas o cerradas" id="${id}">
    <button type="button" data-est="todas" aria-pressed="${est === 'todas'}">${todas}</button><button type="button" data-est="abiertas" aria-pressed="${est === 'abiertas'}">${abiertas}</button><button type="button" data-est="cerradas" aria-pressed="${est === 'cerradas'}">${cerradas}</button></div>`;
}
function engancharEstado(id, alCambiar) {
  $(`#${id}`)?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-est]'); if (!b) return;
    $(`#${id}`).querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    alCambiar(b.dataset.est);
  });
}
let estadoBusqueda = 'todas';
let correctorCache = null;
const PALABRAS_EPI = 'guantes mascarillas mascarilla autofiltrantes respiradores filtros gafas protección ocular auditiva tapones orejeras cascos calzado seguridad vestuario uniformes ropa trabajo equipos respiración autónoma arneses anticaídas detectores gases botiquines desfibriladores extintores nitrilo pantallas faciales';
async function corrector() {
  if (!correctorCache) {
    let nombres = [];
    try { nombres = (await cargarIndice()).filas.map((o) => o.nombre); } catch { /* sin archivo: solo palabras de EPI */ }
    correctorCache = crearCorrector([...Array(50).fill(PALABRAS_EPI), ...nombres]); // las de EPI mandan en caso de empate
  }
  return correctorCache;
}

function filtrar(lista, { usarNivel = true } = {}) {
  const t = filtros.texto.trim();
  const orden = t ? buscarEn(lista, t, textoLicitacion) : null;
  const base = orden ? orden.resultados.map((r) => r.doc) : lista;
  return base.filter((l) => {
    if (filtros.ambito === 'es' && l.fuente === 'ted') return false;
    if (filtros.ambito === 'ue' && l.fuente !== 'ted') return false;
    if (usarNivel && filtros.nivel === 'alta' && l.encaje_nivel !== 'alta') return false;
    if (usarNivel && filtros.nivel === 'alta_media' && l.encaje_nivel === 'baja') return false;
    if (usarNivel && filtros.nivel === 'interesa' && !interesSibol(l).si) return false;
    if (filtros.familia && !(l.familias || []).includes(filtros.familia)) return false;
    if ((segs.get(l.id)?.estado === 'descartada') && !location.hash.startsWith('#/seguimiento')) return false;
    return true;
  });
}

function barraFiltros({ conNivel = true } = {}) {
  const opt = (v, txt, act) => `<option value="${v}"${act === v ? ' selected' : ''}>${txt}</option>`;
  return `<form class="filtros" id="filtros" role="search">
    <input type="search" id="f-texto" placeholder="Buscar en la lista: título, órgano, provincia…" value="${h(filtros.texto)}" aria-label="Buscar en la lista">
    <select id="f-ambito" aria-label="Ámbito">${opt('todo', 'España + UE', filtros.ambito)}${opt('es', 'Solo España', filtros.ambito)}${opt('ue', 'Solo UE', filtros.ambito)}</select>
    ${conNivel ? `<select id="f-nivel" aria-label="Encaje">${opt('interesa', '★ Solo las que nos interesan', filtros.nivel)}${opt('alta', 'Encaje alto', filtros.nivel)}${opt('alta_media', 'Encaje alto y medio', filtros.nivel)}${opt('todas', 'Todo el EPI', filtros.nivel)}</select>` : ''}
    <select id="f-familia" aria-label="Familia">${opt('', 'Todas las familias', filtros.familia)}${Object.entries(FAMILIAS).map(([k, v]) => opt(k, v, filtros.familia)).join('')}</select>
  </form>`;
}
function engancharFiltros(repintar) {
  const f = $('#filtros'); if (!f) return;
  f.addEventListener('submit', (e) => e.preventDefault());
  f.addEventListener('input', () => {
    filtros.texto = $('#f-texto').value;
    filtros.ambito = $('#f-ambito').value;
    if ($('#f-nivel')) filtros.nivel = $('#f-nivel').value;
    filtros.familia = $('#f-familia').value;
    guardarFiltros(); repintar();
  });
}

function filaLicitacion(l, modo = 'plazo') {
  const s = segs.get(l.id);
  const nueva = l.primera_vez && (Date.now() - new Date(l.primera_vez)) < 36 * 3600 * 1000;
  const derecha = modo === 'renovacion'
    ? `<span class="fecha-fin">Vence: <strong>${fecha(l.vence_estimado)}</strong></span>`
    : `${l.plazo_presentacion ? `<span class="fecha-fin">Fin: <strong>${fecha(l.plazo_presentacion, true)}</strong></span>` : ''}${cuentaAtras(l.plazo_presentacion)}`;
  const dinero1 = modo === 'renovacion' ? dinero(l.importe_adjudicacion ?? l.presupuesto_sin_iva, l.moneda) : dinero(l.presupuesto_sin_iva, l.moneda);
  const marcas = [
    chipInteres(l),
    nueva ? '<span class="chip chip-nuevo">Nuevo</span>' : '',
    l.es_previo ? '<span class="chip chip-previo">Anuncio previo</span>' : '',
    l.resumen_estado === 'hecho' ? `<span class="chip chip-resumen">Resumen IA${l.decision ? ' · ' + h(DECISION[l.decision] || l.decision) : ''}</span>` : '',
    l.resumen_estado === 'pedido' ? '<span class="chip">Resumen pedido</span>' : '',
    s && s.estado !== 'nueva' ? `<span class="chip chip-seg chip-seg-${h(s.estado)}">${h(SEGUIMIENTO[s.estado])}</span>` : '',
    ...(l.senales || []).slice(0, 3).map((x) => `<span class="chip chip-senal${/ir a todos/.test(x) ? ' chip-alerta' : ''}">${h(x)}</span>`),
  ].join('');
  const parcial = l.importe_abordable != null && l.presupuesto_sin_iva && l.importe_abordable < l.presupuesto_sin_iva * 0.98 && l.importe_abordable > 0;
  return `<li><a class="fila" href="#/l/${encodeURIComponent(l.id)}">
    ${nivel(l)}
    <div class="fila-cuerpo">
      <p class="fila-titulo">${h(tituloDe(l))}</p>
      <p class="fila-meta">${bandera(l)}${categoriaEs(l) ? `<span class="cat">${h(categoriaEs(l))}</span><span class="sep">·</span>` : ''}<span>${h(l.organo || '—')}</span><span class="sep">·</span><span>${h(lugar(l))}</span>${modo === 'renovacion' && l.adjudicatario ? `<span class="sep">·</span><span>Lo tiene: <strong>${h(l.adjudicatario)}</strong></span>` : ''}</p>
      <p class="fila-chips">${marcas}${chipsFamilia(l.familias)}</p>
    </div>
    <div class="fila-cifras"><span class="importe">${dinero1}</span>${parcial && modo !== 'renovacion' ? `<span class="abordable" title="Suma de los lotes que nos encajan">nuestro: ${dinero(l.importe_abordable, l.moneda)}</span>` : ''}${derecha}</div>
  </a>${botonSeguir(l.id)}</li>`;
}

/** Estrella para meter una licitación en Seguimiento sin abrirla («Interesa»); otra pulsación la quita. */
function botonSeguir(id) {
  const s = segs.get(id);
  const dentro = s && s.estado !== 'nueva';
  const texto = !dentro ? 'Guardar en seguimiento' : s.estado === 'interesa' ? 'Quitar de seguimiento' : `En seguimiento: ${SEGUIMIENTO[s.estado]}`;
  return `<button type="button" class="fila-seguir" data-seguir="${h(id)}" aria-pressed="${!!dentro}" title="${h(texto)}" aria-label="${h(texto)}">${dentro ? '★' : '☆'}</button>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-seguir]'); if (!b) return;
  e.preventDefault();
  const id = b.dataset.seguir, s = segs.get(id);
  if (s && !['nueva', 'interesa'].includes(s.estado)) { location.hash = `#/l/${encodeURIComponent(id)}`; return; } // ya va más allá: se gestiona en la ficha
  const estado = s?.estado === 'interesa' ? 'nueva' : 'interesa';
  b.disabled = true;
  try {
    const r = await db.guardarSeguimiento({ licitacion_id: id, estado });
    segs.set(id, r);
    b.outerHTML = botonSeguir(id);
    avisar(estado === 'interesa' ? 'Guardada en Seguimiento.' : 'Quitada de Seguimiento.', 'ok');
  } catch (err) { b.disabled = false; avisar(err.message, 'error'); }
});

function lista(titulo, intro, filas, modo, vacio) {
  return `<header class="cab-vista"><h1>${titulo}</h1><p class="tenue">${intro}</p></header>
    ${filas.length ? `<p class="contador-lista">${filas.length} licitacion${filas.length === 1 ? '' : 'es'}</p><ul class="filas">${filas.map((l) => filaLicitacion(l, modo)).join('')}</ul>`
      : `<p class="vacio">${vacio}</p>`}`;
}

function ordenar(filas) {
  const o = filtros.orden || 'plazo';
  const val = { encaje: (l) => -l.encaje, plazo: (l) => new Date(l.plazo_presentacion || 8e15).getTime(),
    abordable: (l) => -(l.importe_abordable ?? l.presupuesto_sin_iva ?? 0), importe: (l) => -(l.presupuesto_sin_iva ?? 0) }[o] || ((l) => -l.encaje);
  return [...filas].sort((a, b) => val(a) - val(b));
}

/** Descarga la lista filtrada como CSV (se abre en Excel). */
function exportarCsv(filas, nombre) {
  const col = ['Encaje', 'Título', 'Órgano', 'Lugar', 'Presupuesto (sin IVA)', 'Importe que nos encaja', 'Fin de plazo', 'Lotes', 'Señales', 'Familias', 'Expediente', 'Enlace'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lineas = filas.map((l) => [l.encaje, tituloDe(l), l.organo, lugar(l), l.presupuesto_sin_iva, l.importe_abordable, l.plazo_presentacion ? new Date(l.plazo_presentacion).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '',
    l.n_lotes, (l.senales || []).join(' | '), (l.familias || []).map((f) => FAMILIAS[f] || f).join(', '), l.expediente, `${location.origin}/#/l/${encodeURIComponent(l.id)}`].map(esc).join(';'));
  const blob = new Blob(['\ufeff' + [col.map(esc).join(';'), ...lineas].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; a.click(); URL.revokeObjectURL(a.href);
}

function barraLista(n) {
  const opt = (v, t) => `<option value="${v}"${(filtros.orden || 'plazo') === v ? ' selected' : ''}>${t}</option>`;
  return `<div class="barra-lista"><p class="contador-lista">${n} licitacion${n === 1 ? '' : 'es'}</p>
    <label class="orden">Ordenar <select id="orden">${opt('plazo', 'por fecha de fin (lo que antes cierra)')}${opt('encaje', 'por encaje')}${opt('abordable', 'por importe que nos encaja')}${opt('importe', 'por presupuesto')}</select></label>
    <button class="boton boton-peq" id="exportar" type="button">Descargar Excel</button></div>`;
}

async function vistaAbiertas(soloPrevios = false) {
  vista.innerHTML = '<p class="cargando">Cargando…</p>';
  const todas = soloPrevios ? await db.previos() : await db.abiertas();
  const pintar = () => {
    const base = soloPrevios ? todas : todas.filter((l) => !l.es_previo);
    const filas = ordenar(filtrar(base, { usarNivel: !soloPrevios }));
    $('#lista').innerHTML = soloPrevios
      ? lista('Anuncios previos', 'Licitaciones que se han anunciado pero aún no han salido. Es el momento de presentarse al órgano, ofrecer muestras y preguntar qué necesitan.', filas, 'plazo', 'No hay anuncios previos con estos filtros.')
      : lista('Licitaciones abiertas', 'EPI en plazo de presentación. «Nuevo» = entró en las últimas 36 h. «nuestro» = la parte (lotes) que encaja con SIBOL.', filas, 'plazo', 'No hay licitaciones abiertas con estos filtros. Prueba a bajar el nivel de encaje.');
    const cont = $('#lista .contador-lista'); if (cont) cont.outerHTML = barraLista(filas.length);
    $('#orden')?.addEventListener('change', (e) => { filtros.orden = e.target.value; guardarFiltros(); pintar(); });
    $('#exportar')?.addEventListener('click', () => exportarCsv(filas, `licitaciones_EPI_${new Date().toISOString().slice(0, 10)}.csv`));
  };
  vista.innerHTML = barraFiltros({ conNivel: !soloPrevios }) + '<div id="lista"></div>';
  engancharFiltros(pintar); pintar();
}

async function vistaRenovaciones() {
  vista.innerHTML = '<p class="cargando">Cargando…</p>';
  const todas = await db.renovaciones();
  const pintar = () => {
    $('#lista').innerHTML = lista('Radar de renovaciones',
      'Contratos de EPI ya adjudicados y cuándo vencen (estimado con la fecha de adjudicación y la duración). Saldrán otra vez a licitación: es la ventana para visitar al órgano antes que nadie. Crece cada día a medida que se adjudican contratos.',
      filtrar(todas, { usarNivel: false }), 'renovacion', 'Todavía no hay contratos con vencimiento en los próximos 18 meses.');
  };
  vista.innerHTML = barraFiltros({ conNivel: false }) + '<div id="lista"></div>';
  engancharFiltros(pintar); pintar();
}

async function vistaSeguimiento() {
  vista.innerHTML = '<p class="cargando">Cargando…</p>';
  const ids = [...segs.values()].filter((s) => s.estado !== 'nueva').map((s) => s.licitacion_id);
  const filas = await db.porIds(ids);
  const orden = ['preparando', 'interesa', 'presentada', 'ganada', 'perdida', 'descartada'];
  const grupos = orden.map((e) => {
    const g = filas.filter((l) => segs.get(l.id)?.estado === e)
      .sort((a, b) => new Date(a.plazo_presentacion || 8e15) - new Date(b.plazo_presentacion || 8e15));
    return g.length ? `<section class="grupo"><h2>${h(SEGUIMIENTO[e])} <span class="tenue">${g.length}</span></h2><ul class="filas">${g.map((l) => filaLicitacion(l)).join('')}</ul></section>` : '';
  }).join('');
  vista.innerHTML = `<header class="cab-vista"><h1>Nuestro seguimiento</h1><p class="tenue">Las licitaciones que alguien ha marcado. Se cambia el estado desde la ficha.</p></header>
    ${grupos || '<p class="vacio">Aún no habéis marcado ninguna. Abre una licitación y elige «Interesa» o «Descartar».</p>'}`;
}

/* ------------------------------------------------------------ archivo de organismos (suministros) */
// Historial de SUMINISTROS de todos los organismos públicos (no solo EPI), desde ene-2023.
// No está en la base de datos (no cabría): son ficheros que genera scripts/archivo_construir.mjs
// cada noche: /archivo/indice.json (organismos) y /archivo/o/<clave>.json (historial de cada uno).
const ESTADO_CODICE = { PRE: 'Anuncio previo', PUB: 'En plazo', EV: 'En evaluación', ADJ: 'Adjudicada', RES: 'Formalizada', ANUL: 'Anulada' };
let indiceArchivo = null;
async function cargarIndice() {
  if (!indiceArchivo) {
    const r = await fetch('/archivo/indice.json');
    if (!r.ok) throw new Error('El archivo de organismos todavía no está disponible.');
    const d = await r.json();
    indiceArchivo = { ...d, filas: d.organos.map((o) => ({ k: o[0], nombre: o[1], otros: o[2], nif: o[3], provincia: o[4], n: o[5], importe: o[6], epi: o[7], ultima: o[8],
      plazos: o[9] ? o[9].split(',') : [] })) };
  }
  return indiceArchivo;
}
const mesTexto = (m) => mayuscula(new Date(`${m.slice(0, 4)}-${m.slice(4)}-15T12:00:00`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));

async function vistaBuscar() {
  const modo = location.hash.includes('modo=epi') ? 'epi' : 'organismos';
  vista.innerHTML = `<header class="cab-vista"><h1>Buscar histórico</h1>
      <p>${modo === 'organismos' ? 'Busca cualquier organismo público y mira todo lo que ha comprado por suministro desde 2023: qué, cuánto, a quién se lo adjudicó y qué tiene abierto. Lo que es EPI sale marcado.' : 'Busca en las licitaciones de EPI del radar, incluidas cerradas y adjudicadas.'}</p></header>
    <div class="segmentos buscar-modos" role="group" aria-label="Qué buscar">
      <a class="seg-enlace" href="#/buscar" aria-current="${modo === 'organismos'}">Organismos (todos los suministros)</a>
      <a class="seg-enlace" href="#/buscar?modo=epi" aria-current="${modo === 'epi'}">Licitaciones de EPI</a>
    </div>
    <form class="filtros" id="buscar"><input type="search" id="b-texto" placeholder="${modo === 'organismos' ? 'Organismo, CIF o provincia: Osakidetza, ayto Bilbao, casa de la moneda…' : 'Órgano, producto, adjudicatario, expediente…'}" aria-label="Buscar" autofocus>
      <button class="boton boton-primario">Buscar</button></form>
    <div class="barra-estado">${modo === 'organismos'
    ? botonesEstado(estadoBusqueda, { todas: 'Todos', abiertas: 'Con licitaciones abiertas', cerradas: 'Sin nada abierto' })
    : botonesEstado(estadoBusqueda)}
      <p class="tenue pequeno">No hace falta la palabra exacta: entiende plurales, palabras a medias, erratas y sinónimos.</p></div>
    <div id="lista"></div>`;
  if (modo === 'epi') {
    let ultimos = null, consulta = '';
    const pintarEpi = () => {
      if (!ultimos) return;
      const orden = buscarEn(ultimos, consulta, textoLicitacion);
      const r = (orden ? orden.resultados.map((x) => x.doc) : ultimos).filter((l) => pasaEstado(radarAbierta(l), l.estado === 'previo', estadoBusqueda));
      $('#lista').innerHTML = r.length ? `<p class="contador-lista">${r.length} resultado${r.length === 1 ? '' : 's'}${ultimos.length >= 500 ? ' (de las 500 más recientes; añade una palabra para afinar)' : ''}${orden?.aproximado ? ' · incluye parecidos a lo que has escrito' : ''}</p><ul class="filas">${r.map((l) => filaLicitacion(l)).join('')}</ul>`
        : `<p class="vacio">${ultimos.length && estadoBusqueda !== 'todas' ? `Hay ${ultimos.length} con ese texto, pero ninguna ${estadoBusqueda === 'abiertas' ? 'abierta' : 'cerrada'}.` : 'Nada con ese texto. Prueba con otra palabra.'}</p>`;
    };
    engancharEstado('estado-b', (v) => { estadoBusqueda = v; pintarEpi(); });
    $('#buscar').addEventListener('submit', async (e) => {
      e.preventDefault();
      consulta = $('#b-texto').value.trim();
      if (consulta.length < 3) { avisar('Escribe al menos 3 letras.'); return; }
      $('#lista').innerHTML = '<p class="cargando">Buscando…</p>';
      try {
        ultimos = await db.buscar(variantesServidor(consulta));
        if (!ultimos.length) { // ¿errata? se corrige con los nombres de organismos del archivo y se vuelve a pedir
          const corregida = (await corrector())(consulta);
          if (corregida !== palabras(consulta).join(' ')) { ultimos = await db.buscar(variantesServidor(corregida)); consulta = corregida; }
        }
        pintarEpi();
      }
      catch (err) { $('#lista').innerHTML = `<p class="vacio">${h(err.message)}</p>`; }
    });
    return;
  }
  $('#lista').innerHTML = '<p class="cargando">Cargando la lista de organismos…</p>';
  let ind;
  try { ind = await cargarIndice(); } catch (err) { $('#lista').innerHTML = `<p class="vacio">${h(err.message)}</p>`; return; }
  const abiertasDe = (o) => o.plazos.filter((p) => new Date(p) > Date.now()).length;
  const pintar = () => {
    const texto = $('#b-texto').value.trim();
    const orden = texto ? buscarEn(ind.filas, texto, (o) => `${o.nombre} ${o.otros} ${o.nif} ${o.provincia}`) : null;
    const r = (orden ? orden.resultados.map((x) => x.doc) : ind.filas).filter((o) => pasaEstado(abiertasDe(o) > 0, false, estadoBusqueda));
    const vistos = r.slice(0, 60);
    const que = estadoBusqueda === 'abiertas' ? ' con algo abierto ahora' : estadoBusqueda === 'cerradas' ? ' sin nada abierto' : '';
    $('#lista').innerHTML = `<p class="contador-lista">${texto ? `${r.length.toLocaleString('es-ES')} organismo${r.length === 1 ? '' : 's'}${que}${orden.aproximado ? ' · incluye parecidos a lo que has escrito' : ''}` : `${r.length.toLocaleString('es-ES')} organismos${que} · los que más compran`}${r.length > 60 ? ' (se ven los 60 primeros; afina la búsqueda)' : ''} · datos de ${h(mesTexto(ind.meses[0]))} a ${h(mesTexto(ind.meses[ind.meses.length - 1]))}</p>
      ${vistos.length ? `<ul class="filas">${vistos.map((o) => `<li><a class="fila fila-organo" href="#/organismo/${encodeURIComponent(o.k)}">
        <span class="org-ini" aria-hidden="true">${h((o.nombre || '?').replace(/^(el|la|los|las)\s+/i, '').charAt(0).toUpperCase())}</span>
        <div class="fila-cuerpo"><p class="fila-titulo">${h(o.nombre)}</p>
          <p class="fila-meta">${o.provincia ? `<span>${h(o.provincia)}</span>` : ''}${o.nif ? `<span class="sep">·</span><span>${h(o.nif)}</span>` : ''}${o.otros ? `<span class="sep">·</span><span class="org-otros">También: ${h(o.otros)}</span>` : ''}</p>
          ${o.epi || abiertasDe(o) ? `<p class="fila-chips">${abiertasDe(o) ? `<span class="chip chip-nuevo">${abiertasDe(o)} abierta${abiertasDe(o) === 1 ? '' : 's'} ahora</span>` : ''}${o.epi ? `<span class="chip chip-interesa">${o.epi} de EPI</span>` : ''}</p>` : ''}</div>
        <div class="fila-cifras"><span class="importe">${o.n.toLocaleString('es-ES')} suministros</span><span class="fecha-fin">${dineroCorto(o.importe)}</span>${o.ultima ? `<span class="fecha-fin">Último: <strong>${fecha(o.ultima)}</strong></span>` : ''}</div>
      </a></li>`).join('')}</ul>` : '<p class="vacio">Ningún organismo con ese nombre. Prueba con menos palabras o con su CIF.</p>'}`;
  };
  engancharEstado('estado-b', (v) => { estadoBusqueda = v; pintar(); });
  let t; $('#buscar').addEventListener('input', () => { clearTimeout(t); t = setTimeout(pintar, 150); });
  $('#buscar').addEventListener('submit', (e) => { e.preventDefault(); pintar(); });
  pintar();
}

/** Clave del organismo en el archivo (su NIF limpio), si la licitación lo trae. */
function claveOrgano(l) {
  const x = String(l?.organo_nif || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]\d{7}[A-Z0-9]$|^\d{8}[A-Z]$/.test(x) ? x.toLowerCase() : null;
}
async function vistaOrganismo(k) {
  vista.innerHTML = '<p class="cargando">Cargando el historial…</p>';
  const r = await fetch(`/archivo/o/${encodeURIComponent(k)}.json`);
  if (!r.ok) { vista.innerHTML = '<p class="vacio">No encuentro ese organismo en el archivo.</p>'; return; }
  const o = await r.json();
  const ahora = Date.now();
  const abiertas = o.items.filter((x) => x.es === 'PUB' && x.pl && new Date(x.pl) > ahora);
  const total = o.items.reduce((s, x) => s + (x.im || 0), 0);
  const epi = o.items.filter((x) => x.epi);
  const porAno = {};
  for (const x of o.items) { const a = (x.f || '').slice(0, 4); if (!a) continue; porAno[a] = porAno[a] || { n: 0, im: 0, epi: 0 }; porAno[a].n++; porAno[a].im += x.im || 0; if (x.epi) porAno[a].epi++; }
  const anos = Object.keys(porAno).sort();
  const maxIm = Math.max(1, ...anos.map((a) => porAno[a].im));
  const ganadores = {};
  for (const x of o.items) for (const g of x.a || []) { const n = g[0]; ganadores[n] = ganadores[n] || { n: 0, im: 0, epi: 0 }; ganadores[n].n++; ganadores[n].im += g[2] || 0; if (x.epi) ganadores[n].epi++; }
  const topGan = Object.entries(ganadores).sort((a, b) => b[1].im - a[1].im).slice(0, 8);
  const c = o.contacto || {};
  vista.innerHTML = `<header class="ficha-cab">
      <a class="volver" href="#/buscar">← Buscar organismos</a>
      <h1>${h(o.nombre)}</h1>
      <p class="tenue">${[o.provincia, o.nif].filter(Boolean).map(h).join(' · ')}${o.otros?.length ? ` · también publica como: ${h(o.otros.slice(0, 5).join(', '))}${o.otros.length > 5 ? '…' : ''}` : ''}</p>
      ${c.email || c.telefono || c.web ? `<p class="org-contacto">${c.email ? `<a href="mailto:${h(c.email)}">${h(c.email)}</a>` : ''}${c.telefono ? `<span>${h(c.telefono)}</span>` : ''}${c.web ? `<a href="${urlSegura(c.web)}" target="_blank" rel="noopener noreferrer">Web ↗</a>` : ''}</p>` : ''}
    </header>
    <section class="kpis" aria-label="Resumen">
      <div class="kpi kpi-azul"><span class="kpi-titulo">Suministros en el archivo</span><strong class="kpi-cifra">${o.items.length.toLocaleString('es-ES')}</strong><span class="kpi-pie">${dineroCorto(total)} presupuestados</span></div>
      <div class="kpi kpi-verde"><span class="kpi-titulo">De EPI</span><strong class="kpi-cifra">${epi.length}</strong><span class="kpi-pie">${dineroCorto(epi.reduce((s, x) => s + (x.im || 0), 0))}</span></div>
      <div class="kpi kpi-ambar"><span class="kpi-titulo">Abiertas ahora</span><strong class="kpi-cifra">${abiertas.length}</strong><span class="kpi-pie">${abiertas.filter((x) => x.epi).length} de EPI</span></div>
      <div class="kpi kpi-neutro"><span class="kpi-titulo">Proveedores distintos</span><strong class="kpi-cifra">${Object.keys(ganadores).length}</strong><span class="kpi-pie">a los que ha adjudicado</span></div>
    </section>
    <div class="dash-rejilla org-rejilla">
      <section class="tarjeta"><header class="tarjeta-cab"><div><h2>Por año</h2><p>Presupuesto de sus suministros</p></div></header>
        <ul class="estados-graf">${anos.map((a) => `<li><span>${a}</span><span class="eg-barra"><i class="eg-presentada" data-ancho="${(100 * porAno[a].im / maxIm).toFixed(0)}"></i></span><b>${porAno[a].n}</b></li>`).join('')}</ul>
        <p class="tenue pequeno org-nota">El número es cuántos suministros; la barra, cuánto dinero.</p></section>
      <section class="tarjeta tarjeta-ancha"><header class="tarjeta-cab"><div><h2>A quién compra</h2><p>Proveedores con más importe adjudicado</p></div></header>
        ${topGan.length ? `<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Proveedor</th><th class="num">Contratos</th><th class="num">Importe</th><th class="num">De EPI</th></tr></thead><tbody>${topGan.map(([n, g]) => `<tr><td>${h(n)}</td><td class="num">${g.n}</td><td class="num">${g.im ? dinero(g.im) : '—'}</td><td class="num">${g.epi || ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">Sin adjudicaciones publicadas todavía.</p>'}</section>
    </div>
    <section class="grupo">
      <div class="barra-lista"><h2 class="org-h2">Historial</h2>
        ${botonesEstado('todas', { id: 'org-est' })}
        <form class="org-filtros" id="org-f" role="search"><input type="search" id="org-t" placeholder="Filtrar: guantes, mascarillas, vestuario…" aria-label="Filtrar historial">
          <label class="org-check"><input type="checkbox" id="org-epi"> Solo EPI</label>
          <select id="org-ano" aria-label="Año"><option value="">Todos los años</option>${anos.slice().reverse().map((a) => `<option>${a}</option>`).join('')}</select></form></div>
      <div id="org-lista"></div>
    </section>`;
  vista.querySelectorAll('[data-ancho]').forEach((el) => { el.style.width = el.dataset.ancho + '%'; });
  let cuantos = 100, est = 'todas';
  const abiertaX = (x) => x.es === 'PUB' && x.pl && new Date(x.pl) > ahora;
  const pintar = () => {
    const texto = $('#org-t').value.trim();
    const soloEpi = $('#org-epi').checked, ano = $('#org-ano').value;
    const orden = texto ? buscarEn(o.items, texto, (x) => `${x.t} ${x.e} ${x.o || ''} ${(x.a || []).map((g) => g[0]).join(' ')}`) : null;
    const r = (orden ? orden.resultados.map((x) => x.doc) : o.items).filter((x) => (!soloEpi || x.epi) && (!ano || (x.f || '').startsWith(ano)) && pasaEstado(abiertaX(x), x.es === 'PRE', est));
    $('#org-lista').innerHTML = `<p class="contador-lista">${r.length.toLocaleString('es-ES')} suministro${r.length === 1 ? '' : 's'}${est === 'abiertas' ? ' abiertos' : est === 'cerradas' ? ' cerrados' : ''} · ${dineroCorto(r.reduce((s, x) => s + (x.im || 0), 0))}${orden?.aproximado ? ' · incluye parecidos a lo que has escrito' : ''}</p>
      ${r.length ? `<ul class="filas">${r.slice(0, cuantos).map((x) => {
        const abierta = abiertaX(x);
        const enlace = x.r ? `#/l/${encodeURIComponent(x.i)}` : urlSegura(x.u);
        const gan = (x.a || []).slice(0, 3).map((g) => `${h(g[0])}${g[2] ? ` (${dinero(g[2])})` : ''}`).join(' · ') + ((x.a || []).length > 3 ? ` y ${x.a.length - 3} más` : '');
        return `<li><a class="fila fila-hist" href="${enlace}"${x.r ? '' : ' target="_blank" rel="noopener noreferrer"'}>
          <div class="fila-cuerpo"><p class="fila-titulo">${h(x.t)}</p>
            <p class="fila-meta"><span>${x.f ? fecha(x.f) : 'Sin fecha'}</span>${x.e ? `<span class="sep">·</span><span>${h(x.e)}</span>` : ''}${x.o ? `<span class="sep">·</span><span>${h(x.o)}</span>` : ''}</p>
            <p class="fila-chips">${x.epi ? '<span class="chip chip-interesa">EPI</span>' : ''}<span class="chip${abierta ? ' chip-nuevo' : ''}">${h(x.es === 'PUB' && !abierta && x.pl ? 'Plazo vencido' : ESTADO_CODICE[x.es] || x.es || '—')}</span>${gan ? `<span class="chip chip-senal">Ganó: ${gan}</span>` : ''}${x.r ? '' : '<span class="chip">Ficha oficial ↗</span>'}</p></div>
          <div class="fila-cifras"><span class="importe">${dinero(x.im)}</span>${abierta ? pildoraCierre(x.pl) : ''}</div></a></li>`;
      }).join('')}</ul>${r.length > cuantos ? `<p class="org-mas"><button type="button" class="boton" id="org-mas">Ver ${Math.min(100, r.length - cuantos)} más</button></p>` : ''}` : '<p class="vacio">Nada con esos filtros.</p>'}`;
    $('#org-mas')?.addEventListener('click', () => { cuantos += 100; pintar(); });
  };
  engancharEstado('org-est', (v) => { est = v; cuantos = 100; pintar(); });
  let espera; $('#org-f').addEventListener('input', () => { cuantos = 100; clearTimeout(espera); espera = setTimeout(pintar, 150); });
  $('#org-f').addEventListener('submit', (e) => e.preventDefault());
  pintar();
}

async function vistaCompetencia() {
  const opt = (v, t, act) => `<option value="${v}"${act === v ? ' selected' : ''}>${t}</option>`;
  vista.innerHTML = `<header class="cab-vista"><h1>Competencia</h1><p class="tenue">Quién gana las licitaciones de EPI (encaje alto y medio), con su baja media sobre el presupuesto y cuántas ofertas suele haber. Crece a medida que se carga el histórico desde 2023.</p></header>
    <form class="filtros" id="f-comp"><input type="search" id="c-buscar" placeholder="Buscar empresa o NIF…" aria-label="Buscar empresa">
      <select id="c-ambito" aria-label="Ámbito">${opt('es', 'España', 'es')}${opt('ue', 'UE', '')}${opt('todo', 'España + UE', '')}</select>
      <select id="c-familia" aria-label="Familia">${opt('', 'Todas las familias', '')}${Object.entries(FAMILIAS).map(([k, v]) => opt(k, v, '')).join('')}</select><span></span></form>
    <div id="lista"><p class="cargando">Cargando…</p></div>`;
  const pintar = async () => {
    try {
      const r = await db.competencia({ buscar: $('#c-buscar').value.trim(), familia: $('#c-familia').value, ambito: $('#c-ambito').value });
      $('#lista').innerHTML = r.length ? `<div class="tabla-scroll"><table class="tabla tabla-comp"><thead><tr><th>Empresa</th><th>Contratos</th><th>Importe adjudicado</th><th>Baja media</th><th>Ofertas/licitación</th><th>Órganos</th><th>Dónde</th><th>Última</th></tr></thead><tbody>${r.map((x) => `<tr>
        <td><a href="#/empresa/${encodeURIComponent(x.nif || x.empresa)}"><strong>${h(x.empresa)}</strong></a>${x.nif ? `<br><span class="tenue pequeno">${h(x.nif)}</span>` : ''}</td>
        <td class="num">${h(x.contratos)}</td><td class="num">${x.importe ? dinero(Number(x.importe)) : '—'}</td><td class="num">${x.baja_media != null ? h(x.baja_media) + ' %' : '—'}</td>
        <td class="num">${x.ofertas_media ?? '—'}</td><td class="num">${h(x.organos)}</td><td class="pequeno">${h((x.provincias || []).join(', '))}</td><td>${fecha(x.ultima)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">Sin resultados.</p>';
    } catch (e) { $('#lista').innerHTML = `<p class="vacio">${h(e.message)}</p>`; }
  };
  let t; $('#f-comp').addEventListener('input', () => { clearTimeout(t); t = setTimeout(pintar, 350); });
  $('#f-comp').addEventListener('submit', (e) => e.preventDefault());
  pintar();
}

async function vistaEmpresa(clave) {
  vista.innerHTML = '<p class="cargando">Cargando…</p>';
  const esNif = /^[A-Z]\d{7}[A-Z0-9]$|^\d{8}[A-Z]$/i.test(clave);
  const r = await db.adjudicacionesDe(clave, esNif ? clave : null);
  const nombre = r[0]?.ganador || clave;
  const total = r.reduce((s, x) => s + (Number(x.importe) || 0), 0);
  vista.innerHTML = `<header class="cab-vista"><a class="volver" href="#/competencia">← Competencia</a><h1>${h(nombre)}</h1>
    <p class="tenue">${r.length} adjudicaciones de EPI en el histórico${total ? ` · ${dinero(total)} en total` : ''}${esNif ? ` · NIF ${h(clave)}` : ''}</p></header>
    ${r.length ? `<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Fecha</th><th>Licitación</th><th>Órgano</th><th>Importe</th><th>Baja</th><th>Ofertas</th></tr></thead><tbody>${r.map((x) => {
      const baja = x.importe && x.presupuesto_ref && Number(x.importe) <= Number(x.presupuesto_ref) * 1.05 ? Math.round(100 * (1 - x.importe / x.presupuesto_ref)) + ' %' : '—';
      return `<tr><td>${fecha(x.fecha)}</td><td><a href="#/l/${encodeURIComponent(x.licitacion_id)}">${h(x.titulo)}</a>${x.lote ? ` <span class="tenue pequeno">(lote ${h(x.lote)})</span>` : ''}</td><td>${h(x.organo || '')}<br><span class="tenue pequeno">${h(x.provincia || '')}</span></td><td class="num">${x.importe ? dinero(Number(x.importe)) : '—'}</td><td class="num">${baja}</td><td class="num">${x.ofertas ?? '—'}</td></tr>`;
    }).join('')}</tbody></table></div>` : '<p class="vacio">No hay adjudicaciones con ese nombre.</p>'}`;
}

/* ------------------------------------------------------------ inicio (panel principal) */
// Inspirado en el «Dashboard» de TenderYou (cuatro cifras, lo que vence pronto, estados,
// publicadas por día, calendario y actividad) más lo nuestro: llegar antes (anuncios
// previos y contratos que vencen), nuevas por familia y el estado de cada fuente.
const DIA = 86400000;
const ACTIVOS = ['interesa', 'preparando', 'presentada'];
const FUENTES_RADAR = { pscp: 'Cataluña (PSCP, al momento)', placsp: 'Plataforma del Estado', placsp_agregada: 'Plataformas autonómicas', ted: 'Diario Oficial UE (TED)', webs: 'Webs propias (Cámaras y ONCE)' };
const diasHastaExacto = (iso) => (new Date(iso) - Date.now()) / DIA;
/** 'YYYY-MM-DD' del día en Madrid. */
const claveDia = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
function hace(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const d = Math.round(horas / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}
function pildoraCierre(iso) {
  const d = Math.floor(diasHastaExacto(iso));
  const clase = d < 3 ? 'plazo-rojo' : d < 10 ? 'plazo-ambar' : '';
  const txt = d <= 0 ? 'Cierra hoy' : d === 1 ? 'Cierra mañana' : `Cierra en ${d} días`;
  return `<span class="plazo ${clase}" title="${h(fecha(iso, true))}">${txt}</span>`;
}
function dineroCorto(n) {
  if (!n) return '0 €';
  if (n >= 1e6) return (n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: n >= 1e7 ? 1 : 2 }) + ' M€';
  if (n >= 1e4) return Math.round(n / 1e3).toLocaleString('es-ES') + ' mil €';
  return dinero(n);
}
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const unicas = (filas) => [...new Map(filas.map((l) => [l.id, l])).values()];

function kpi(titulo, cifra, pie, enlace, tono) {
  return `<a class="kpi kpi-${tono}" href="${enlace}"><span class="kpi-titulo">${titulo}</span><strong class="kpi-cifra">${cifra}</strong><span class="kpi-pie">${pie}</span></a>`;
}
function tarjeta(titulo, sub, cuerpo, { ancha = false, enlace = null, extra = '' } = {}) {
  return `<section class="tarjeta${ancha ? ' tarjeta-ancha' : ''}">
    <header class="tarjeta-cab"><div><h2>${titulo}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${extra}${enlace ? `<a class="tarjeta-ver" href="${enlace[0]}">${enlace[1]} →</a>` : ''}</header>
    ${cuerpo}</section>`;
}
function filaMini(l, derecha) {
  const seguida = ACTIVOS.includes(segs.get(l.id)?.estado);
  return `<li><a class="mini" href="#/l/${encodeURIComponent(l.id)}">
    <div class="mini-cuerpo"><p class="mini-titulo">${seguida ? '<span class="mini-seg" title="La seguimos">●</span>' : ''}${interesSibol(l).si ? '<span class="mini-interes" title="Nos interesa">★</span>' : ''}${h(tituloDe(l))}</p>
    <p class="mini-meta">${bandera(l)}<span>${h(l.organo || '—')}</span><span class="sep">·</span><span>${dinero(l.importe_abordable ?? l.presupuesto_sin_iva, l.moneda)}</span></p></div>
    ${derecha}</a></li>`;
}

/** Barras de las licitaciones de EPI publicadas cada día (30 días), con las que nos encajan resaltadas. */
function graficoDias(filas) {
  const dias = [];
  for (let i = 29; i >= 0; i--) dias.push(claveDia(Date.now() - i * DIA));
  const cuenta = Object.fromEntries(dias.map((d) => [d, { total: 0, nos: 0 }]));
  for (const f of filas) {
    const c = cuenta[String(f.fecha_publicacion).slice(0, 10)];
    if (c) { c.total++; if (f.encaje_nivel !== 'baja') c.nos++; }
  }
  const valores = dias.map((d) => cuenta[d]);
  const max = Math.max(1, ...valores.map((v) => v.total));
  const total = valores.reduce((s, v) => s + v.total, 0);
  const nosTotal = valores.reduce((s, v) => s + v.nos, 0);
  const W = 600, H = 150, paso = W / dias.length, ancho = paso * 0.62;
  const barras = valores.map((v, i) => {
    const x = i * paso + (paso - ancho) / 2;
    const hT = (v.total / max) * (H - 8), hN = (v.nos / max) * (H - 8);
    const etiqueta = `${new Date(dias[i] + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}: ${v.total} de EPI, ${v.nos} nos encajan`;
    return `<g><title>${h(etiqueta)}</title><rect class="b-total" x="${x.toFixed(1)}" y="${(H - hT).toFixed(1)}" width="${ancho.toFixed(1)}" height="${Math.max(hT, v.total ? 2 : 0).toFixed(1)}" rx="2"/>`
      + `<rect class="b-nos" x="${x.toFixed(1)}" y="${(H - hN).toFixed(1)}" width="${ancho.toFixed(1)}" height="${Math.max(hN, v.nos ? 2 : 0).toFixed(1)}" rx="2"/></g>`;
  }).join('');
  const marcas = [0, 7, 14, 21, 29].map((i) => `<span data-izq="${((i + 0.5) / dias.length * 100).toFixed(2)}">${new Date(dias[i] + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span>`).join('');
  return `<div class="grafico"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Licitaciones de EPI publicadas cada día en los últimos 30 días">
      <defs><linearGradient id="g-oro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2BE3A"/><stop offset="1" stop-color="#FFDF7D" stop-opacity=".8"/></linearGradient></defs>
      ${[0.25, 0.5, 0.75].map((f) => `<line class="g-guia" x1="0" y1="${(H * f).toFixed(1)}" x2="${W}" y2="${(H * f).toFixed(1)}"/>`).join('')}
      <line class="g-eje" x1="0" y1="${H}" x2="${W}" y2="${H}"/>${barras}</svg>
    <div class="g-marcas" aria-hidden="true">${marcas}</div></div>
    <div class="g-leyenda"><span><i class="l-nos"></i>Nos encajan</span><span><i class="l-total"></i>Resto de EPI</span></div>
    <dl class="g-cifras"><div><dt>Total</dt><dd>${total}</dd></div><div><dt>Nos encajan</dt><dd>${nosTotal}</dd></div><div><dt>Media al día</dt><dd>${(total / 30).toLocaleString('es-ES', { maximumFractionDigits: 1 })}</dd></div><div><dt>Día con más</dt><dd>${max === 1 && !total ? 0 : max}</dd></div></dl>`;
}

/** Calendario mensual de fechas límite; al pulsar un día se listan las que cierran. */
function montarCalendario(caja, conPlazo) {
  const porDia = new Map();
  for (const l of conPlazo) {
    const k = claveDia(l.plazo_presentacion);
    porDia.set(k, [...(porDia.get(k) || []), l]);
  }
  const hoy = claveDia(Date.now());
  let mes = new Date(hoy.slice(0, 7) + '-01T12:00:00');
  // Se abre en el primer día con cierres (hoy o después); si no hay ninguno, hoy.
  let elegido = [...porDia.keys()].filter((k) => k >= hoy).sort()[0] || hoy;
  if (elegido.slice(0, 7) !== hoy.slice(0, 7)) mes = new Date(elegido.slice(0, 7) + '-01T12:00:00');
  const pintar = () => {
    const y = mes.getFullYear(), m = mes.getMonth();
    const primero = new Date(y, m, 1, 12);
    const desfase = (primero.getDay() + 6) % 7; // lunes = 0
    const diasMes = new Date(y, m + 1, 0).getDate();
    const celdas = [];
    for (let i = 0; i < desfase; i++) celdas.push('<span class="cal-vacio"></span>');
    for (let d = 1; d <= diasMes; d++) {
      const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const n = (porDia.get(k) || []).length;
      celdas.push(`<button type="button" class="cal-dia${k === hoy ? ' cal-hoy' : ''}${k === elegido ? ' cal-elegido' : ''}${n ? ' cal-con' : ''}" data-dia="${k}" aria-label="${d}${n ? `: cierran ${n}` : ''}">${d}${n ? `<b>${n}</b>` : ''}</button>`);
    }
    const lista = (porDia.get(elegido) || []).sort((a, b) => new Date(a.plazo_presentacion) - new Date(b.plazo_presentacion));
    const nombreDia = mayuscula(new Date(elegido + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
    caja.innerHTML = `<div class="cal-cab"><button type="button" class="enlace" data-mover="-1" aria-label="Mes anterior">‹</button>
        <strong>${h(mayuscula(primero.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })))}</strong>
        <button type="button" class="enlace" data-mover="1" aria-label="Mes siguiente">›</button></div>
      <div class="cal-sem" aria-hidden="true"><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
      <div class="cal-rejilla">${celdas.join('')}</div>
      <p class="cal-titulo">${h(nombreDia)}</p>
      ${lista.length ? `<ul class="minis minis-cal">${lista.map((l) => filaMini(l, `<span class="plazo">${h(fecha(l.plazo_presentacion, true).split(', ')[1] || '23:59')}</span>`)).join('')}</ul>` : '<p class="tenue pequeno">Ese día no cierra ninguna de las nuestras.</p>'}`;
  };
  caja.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mover) mes = new Date(mes.getFullYear(), mes.getMonth() + Number(b.dataset.mover), 1, 12);
    if (b.dataset.dia) elegido = b.dataset.dia;
    pintar();
  });
  pintar();
}

async function vistaInicio() {
  vista.innerHTML = '<p class="cargando">Cargando el panel…</p>';
  const idsSeg = [...segs.values()].filter((s) => s.estado !== 'nueva').map((s) => s.licitacion_id);
  const [abiertas, mes, renov, previos, seguidas, radar, parte] = await Promise.all([
    db.abiertas(), db.publicadasMes(), db.renovaciones(), db.previos(), db.porIds(idsSeg), db.estadoRadar().catch(() => []), db.parteDiario().catch(() => null),
  ]);
  // Las del parte que no estén ya cargadas (p. ej. contratos que vencen dentro de más de 18 meses)
  const yaCargadas = new Set([...abiertas, ...seguidas, ...renov, ...previos].map((l) => l.id));
  const delParte = parte ? await db.porIds(parte.items.map((i) => i.licitacion_id).filter((id) => !yaCargadas.has(id))).catch(() => []) : [];
  const ahora = Date.now();
  // Ámbito (el mismo que el de las listas): España, UE o todo
  const enAmbito = (l) => filtros.ambito === 'todo' || (filtros.ambito === 'ue' ? l.fuente === 'ted' : l.fuente !== 'ted');
  const descartada = (l) => segs.get(l.id)?.estado === 'descartada';
  const nos = abiertas.filter((l) => enAmbito(l) && !l.es_previo && l.encaje_nivel !== 'baja' && !descartada(l));
  // Solo se suman euros (TED trae coronas, lei, zlotys…)
  const importeEur = (l) => (l.moneda && l.moneda !== 'EUR' ? 0 : l.importe_abordable ?? l.presupuesto_sin_iva ?? 0);
  const interesan = nos.filter((l) => interesSibol(l).si);
  const nuevas36 = nos.filter((l) => l.primera_vez && ahora - new Date(l.primera_vez) < 36 * 3600 * 1000);
  const enJuego = nos.reduce((s, l) => s + importeEur(l), 0);
  const seguidasActivas = seguidas.filter((l) => ACTIVOS.includes(segs.get(l.id)?.estado));
  const enJuegoSeg = seguidasActivas.reduce((s, l) => s + importeEur(l), 0);
  const nEstado = (e) => [...segs.values()].filter((s) => s.estado === e).length;
  const ganadas = nEstado('ganada'), perdidas = nEstado('perdida');
  const tasa = ganadas + perdidas ? Math.round((100 * ganadas) / (ganadas + perdidas)) : null;
  const conPlazo = unicas([...nos, ...seguidasActivas]).filter((l) => l.plazo_presentacion && new Date(l.plazo_presentacion) > ahora)
    .sort((a, b) => new Date(a.plazo_presentacion) - new Date(b.plazo_presentacion));
  const urgentes = conPlazo.filter((l) => diasHastaExacto(l.plazo_presentacion) <= 7);

  // Nuevas de la semana por familia
  // Por fecha de publicación (la de detección engaña: el 15-oct se cargó todo el histórico de golpe)
  const semana = nos.filter((l) => { const f = l.fecha_publicacion || l.primera_vez; return f && ahora - new Date(f) < 7 * DIA; });
  const porFamilia = Object.keys(FAMILIAS).map((f) => [f, semana.filter((l) => (l.familias || []).includes(f)).length]).filter(([, n]) => n);
  const destacadas = [...semana].sort((a, b) => b.encaje - a.encaje || new Date(a.plazo_presentacion || 8e15) - new Date(b.plazo_presentacion || 8e15)).slice(0, 3);

  // Llegar antes
  const previosNos = previos.filter((l) => enAmbito(l) && l.encaje_nivel !== 'baja' && new Date(l.fecha_publicacion || 0) > ahora - 120 * DIA);
  const renov90 = renov.filter((l) => enAmbito(l) && l.encaje_nivel !== 'baja' && new Date(l.vence_estimado) - ahora < 90 * DIA);

  // Actividad (cambios de seguimiento) y fuentes
  const titulos = new Map(seguidas.map((l) => [l.id, l]));
  const actividad = [...segs.values()].filter((s) => s.estado !== 'nueva' && titulos.has(s.licitacion_id))
    .sort((a, b) => new Date(b.actualizado) - new Date(a.actualizado)).slice(0, 6);

  const hoyLargo = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });
  const ESTADOS_GRAF = ['interesa', 'preparando', 'presentada', 'ganada', 'perdida', 'descartada'];
  const maxEstado = Math.max(1, ...ESTADOS_GRAF.map(nEstado));

  vista.innerHTML = `
    <header class="dash-cab">
      <div><p class="dash-hoy">${h(mayuscula(hoyLargo))}</p>
      <h1>${nos.length} licitaciones<br><span class="resalte">para SIBOL</span></h1>
      <p>EPI de ${filtros.ambito === 'es' ? 'toda España' : filtros.ambito === 'ue' ? 'Europa' : 'España y Europa'} que encaja con lo que vendemos. ${urgentes.length ? `${urgentes.length} cierran esta semana.` : 'Ninguna cierra esta semana.'}</p></div>
      <div class="dash-acciones">
        <div class="segmentos" role="group" aria-label="Ámbito">${[['es', 'España'], ['ue', 'Europa'], ['todo', 'Todo']].map(([v, t]) => `<button type="button" data-ambito="${v}" aria-pressed="${filtros.ambito === v}">${t}</button>`).join('')}</div>
        <a class="boton boton-primario" href="#/abiertas">Ver las ${nos.length} abiertas</a>
      </div>
    </header>

    ${bloqueParte(parte, [...abiertas, ...seguidas, ...renov, ...previos, ...delParte])}
    <section class="kpis" aria-label="Resumen">
      ${kpi('Nos interesan', interesan.length, `de ${nos.length} abiertas que encajan · ${nuevas36.length} nueva${nuevas36.length === 1 ? '' : 's'} en 36 h`, '#/abiertas', 'azul')}
      ${kpi('En juego', dineroCorto(enJuego), seguidasActivas.length ? `${dineroCorto(enJuegoSeg)} en las ${seguidasActivas.length} que seguimos` : 'Lo que nos encaja de las abiertas, sin IVA', '#/abiertas', 'verde')}
      ${kpi('Tasa de éxito', tasa == null ? '—' : tasa + ' %', tasa == null ? 'Aún sin ganadas ni perdidas' : `${ganadas} ganadas de ${ganadas + perdidas} resueltas`, '#/seguimiento', 'ambar')}
      ${kpi('Plazos urgentes', urgentes.length, 'Cierran en 7 días o menos', '#/abiertas', 'rojo')}
    </section>

    <div class="dash-rejilla">
      ${tarjeta('Vencen pronto', 'Las que nos encajan y las que seguimos, por fecha de cierre',
        conPlazo.length ? `<ul class="minis">${conPlazo.slice(0, 7).map((l) => filaMini(l, pildoraCierre(l.plazo_presentacion))).join('')}</ul>` : '<p class="vacio">Nada con plazo abierto ahora mismo.</p>',
        { ancha: true, enlace: ['#/abiertas', 'Todas'] })}
      ${tarjeta('Nuestro seguimiento', 'Licitaciones por estado',
        [...segs.values()].some((s) => s.estado !== 'nueva')
          ? `<ul class="estados-graf">${ESTADOS_GRAF.map((e) => `<li><span>${SEGUIMIENTO[e]}</span><span class="eg-barra"><i class="eg-${e}" data-ancho="${(100 * nEstado(e) / maxEstado).toFixed(0)}"></i></span><b>${nEstado(e)}</b></li>`).join('')}</ul>`
          : '<p class="vacio">Aún no seguís ninguna. Abre una licitación y marca «Interesa» o «Preparando».</p>',
        { enlace: ['#/seguimiento', 'Ver'] })}
      ${tarjeta('Publicadas cada día', 'Licitaciones de EPI que han salido en los últimos 30 días', graficoDias(mes), { ancha: true })}
      ${tarjeta('Calendario de plazos', 'Pulsa un día para ver qué cierra', '<div id="calendario"></div>')}
      ${tarjeta('Nuevas esta semana', `${semana.length} que nos encajan, por familia`,
        (porFamilia.length ? `<div class="fam-chips">${porFamilia.map(([f, n]) => `<button type="button" class="fam-chip" data-fam="${f}">${h(FAMILIAS[f])}<b>${n}</b></button>`).join('')}</div>` : '')
        + (destacadas.length ? `<div class="destacadas">${destacadas.map((l) => `<a class="destacada" href="#/l/${encodeURIComponent(l.id)}">
            <span class="d-sup">${nivel(l)}${l.plazo_presentacion ? pildoraCierre(l.plazo_presentacion) : ''}</span>
            <strong>${h(tituloDe(l))}</strong><span class="tenue pequeno">${h(l.organo || '—')}</span>
            <span class="d-pie"><span><span class="etq">Presupuesto</span>${dinero(l.presupuesto_sin_iva, l.moneda)}</span><span><span class="etq">Cierra</span>${l.plazo_presentacion ? fecha(l.plazo_presentacion) : '—'}</span></span></a>`).join('')}</div>` : '<p class="vacio">Esta semana no ha entrado ninguna nueva que nos encaje.</p>'),
        { ancha: true, enlace: ['#/abiertas', 'Ver abiertas'] })}
      ${tarjeta('Llegar antes', 'Lo que todavía no ha salido a concurso',
        `<div class="antes"><a class="antes-bloque" href="#/previos"><strong>${previosNos.length}</strong><span>anuncios previos de los últimos 4 meses</span></a>
         <a class="antes-bloque" href="#/renovaciones"><strong>${renov90.length}</strong><span>contratos que vencen en 90 días</span></a></div>
         ${renov90.length ? `<ul class="minis">${renov90.slice(0, 3).map((l) => filaMini(l, `<span class="plazo" title="Vence (estimado)">${fecha(l.vence_estimado)}</span>`)).join('')}</ul>` : ''}`)}
      ${tarjeta('Actividad reciente', 'Lo último que se ha movido en el seguimiento',
        actividad.length ? `<ul class="actividad">${actividad.map((s) => `<li><i class="eg-${h(s.estado)}"></i><div><p><strong>${h(s.responsable || 'Alguien')}</strong> la marcó como «${h(SEGUIMIENTO[s.estado] || s.estado)}»</p>
            <p class="tenue pequeno"><a href="#/l/${encodeURIComponent(s.licitacion_id)}">${h(tituloDe(titulos.get(s.licitacion_id)))}</a> · ${hace(s.actualizado)}</p></div></li>`).join('')}</ul>`
          : '<p class="vacio">Sin movimientos todavía. Cuando alguien marque una licitación, aparecerá aquí.</p>',
        { ancha: true })}
      ${tarjeta('Fuentes del radar', 'Dónde se busca y cuándo fue la última vez',
        `<ul class="fuentes">${Object.entries(FUENTES_RADAR).map(([k, nombre]) => {
          const f = radar.find((r) => r.fuente === k);
          const mal = f?.ultimo_error && (!f.ultima_ok || new Date(f.ultima_pasada) > new Date(f.ultima_ok));
          return `<li class="${mal ? 'fuente-mal' : ''}"><i></i><span>${nombre}</span><span class="tenue pequeno">${f?.ultima_ok ? (mal ? 'con aviso' : hace(f.ultima_ok)) : '—'}</span></li>`;
        }).join('')}</ul>`)}
    </div>`;

  // La CSP del panel no deja estilos en línea: anchos y posiciones se ponen desde aquí.
  vista.querySelectorAll('[data-ancho]').forEach((el) => { el.style.width = el.dataset.ancho + '%'; });
  vista.querySelectorAll('[data-izq]').forEach((el) => { el.style.left = el.dataset.izq + '%'; });
  vista.querySelectorAll('[data-ambito]').forEach((b) => b.addEventListener('click', () => {
    filtros.ambito = b.dataset.ambito; guardarFiltros(); vistaInicio();
  }));
  montarCalendario($('#calendario'), conPlazo);
  vista.querySelectorAll('.fam-chip').forEach((b) => b.addEventListener('click', () => {
    filtros.familia = b.dataset.fam; guardarFiltros(); location.hash = '#/abiertas';
  }));
}


/* ------------------------------------------------------------ mirar sí o sí (parte diario) */
// Lo escribe cada mañana laborable la tarea programada de resúmenes (scripts/candidatos-parte.mjs
// elige candidatas con reglas fijas; Claude elige y explica; scripts/guardar-parte.mjs lo sube).
function fechaParte(f) {
  const d = new Date(f + 'T12:00:00');
  const hoy = claveDia(Date.now());
  const txt = mayuscula(d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
  return f === hoy ? `Hoy, ${txt.toLowerCase()}` : txt;
}
function itemParte(it, l, grande = false) {
  const cerrada = l?.plazo_presentacion && new Date(l.plazo_presentacion) < Date.now();
  const derecha = !l ? '' : l.plazo_presentacion && !cerrada ? pildoraCierre(l.plazo_presentacion)
    : l.vence_estimado ? `<span class="plazo" title="Vence (estimado)">Vence ${fecha(l.vence_estimado)}</span>` : cerrada ? '<span class="plazo plazo-pasado">Cerrada</span>' : '';
  return `<li class="parte-item${it.prioridad === 'imprescindible' ? ' parte-imprescindible' : ''}">
    <a class="parte-enlace" href="#/l/${encodeURIComponent(it.licitacion_id)}">
      <div class="parte-cab"><span class="parte-prio">${it.prioridad === 'imprescindible' ? 'Imprescindible' : 'Para mirar'}</span>${derecha}</div>
      <p class="parte-titulo">${h(l ? tituloDe(l) : it.licitacion_id)}</p>
      ${l ? `<p class="mini-meta">${bandera(l)}<span>${h(l.organo || '—')}</span><span class="sep">·</span><span>${dinero(l.presupuesto_sin_iva, l.moneda)}</span></p>` : ''}
      <p class="parte-porque">${h(it.por_que)}</p>
      ${grande ? `<p class="parte-hacer"><strong>Qué hacer:</strong> ${h(it.que_hacer)}</p>` : ''}
    </a></li>`;
}
function bloqueParte(parte, conocidas) {
  if (!parte) return '';
  const mapa = new Map(conocidas.map((l) => [l.id, l]));
  const top = parte.items.filter((i) => i.prioridad === 'imprescindible').slice(0, 3);
  const lista = (top.length ? top : parte.items.slice(0, 3));
  return `<section class="parte-portada" aria-label="Mirar sí o sí">
    <header class="tarjeta-cab"><div><p class="parte-fecha">${h(fechaParte(parte.fecha))} · Mirar sí o sí</p><h2>${h(parte.titular)}</h2></div>
      <a class="tarjeta-ver" href="#/hoy">Ver el parte (${parte.items.length}) →</a></header>
    <ul class="parte-lista parte-lista-portada">${lista.map((it) => itemParte(it, mapa.get(it.licitacion_id))).join('')}</ul>
  </section>`;
}
async function vistaHoy() {
  vista.innerHTML = '<p class="cargando">Cargando el parte…</p>';
  const parte = await db.parteDiario();
  if (!parte) {
    vista.innerHTML = `<header class="cab-vista"><h1>Mirar sí o sí</h1><p>Todavía no hay parte. Se escribe cada mañana laborable a las 8:00.</p></header>`;
    return;
  }
  const filas = await db.porIds(parte.items.map((i) => i.licitacion_id));
  const mapa = new Map(filas.map((l) => [l.id, l]));
  const imp = parte.items.filter((i) => i.prioridad === 'imprescindible');
  const resto = parte.items.filter((i) => i.prioridad !== 'imprescindible');
  const viejo = parte.fecha !== claveDia(Date.now());
  vista.innerHTML = `<header class="cab-vista"><p class="parte-fecha">${h(fechaParte(parte.fecha))}${viejo ? ' · el de hoy aún no está (se escribe a las 8:00 los laborables)' : ''}</p>
      <h1>Mirar sí o sí</h1><p class="parte-titular">${h(parte.titular)}</p>${parte.resumen ? `<p class="parte-resumen">${h(parte.resumen)}</p>` : ''}</header>
    ${imp.length ? `<section class="grupo"><h2>Imprescindibles <span class="tenue">${imp.length}</span></h2><ul class="parte-lista">${imp.map((it) => itemParte(it, mapa.get(it.licitacion_id), true)).join('')}</ul></section>` : ''}
    ${resto.length ? `<section class="grupo"><h2>Para mirar <span class="tenue">${resto.length}</span></h2><ul class="parte-lista">${resto.map((it) => itemParte(it, mapa.get(it.licitacion_id), true)).join('')}</ul></section>` : ''}
    <p class="tenue pequeno parte-nota">Lo elige cada mañana Claude entre las licitaciones abiertas que nos encajan, las que seguimos, los anuncios previos y los contratos que vencen pronto. Las fechas de vencimiento son estimadas.</p>`;
}

/* ------------------------------------------------------------ ficha */
function ref(x) { return x?.ref ? `<span class="ref">${h(x.ref)}</span>` : ''; }
function listaRef(items, campo = 'texto') {
  if (!items?.length) return '';
  return `<ul class="lista-ref">${items.map((x) => `<li>${h(typeof x === 'string' ? x : (x[campo] ?? x.documento ?? x.exigencia ?? ''))}${x.detalle ? `<span class="detalle">${h(x.detalle)}</span>` : ''}${ref(x)}</li>`).join('')}</ul>`;
}
function bloque(titulo, html) { return html ? `<section class="bloque"><h2>${titulo}</h2>${html}</section>` : ''; }

const ENCAJE_REF = { cumple: 'Cumple', parcial: 'A medias', alternativa: 'Alternativa', no_cumple: 'No cumple', no_tenemos: 'No lo tenemos' };
// Comprobación de cada exigencia del pliego contra nuestras fichas técnicas (datos/fichas_sibol.json).
const COMP_ICONO = { cumple: '✓', no_cumple: '✗', no_consta: '?', no_aplica: '·' };
function pintarComprobacion(comp) {
  if (!comp?.length) return '';
  return `<ul class="comp">${comp.map((c) => `<li class="comp-${h(c.estado)}"><span class="comp-icono" aria-hidden="true">${COMP_ICONO[c.estado] || '·'}</span><span>${h(c.exige)}${c.tenemos ? ` <span class="tenue">→ ${h(c.tenemos)}</span>` : ''}${c.ficha ? ` <span class="ref">ficha ${h(c.ficha)}</span>` : ''}</span></li>`).join('')}</ul>`;
}
const fmtPvp = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Tabla «lo que piden → nuestra referencia». El total usa la 1.ª referencia (la más barata que cumple) a PVP de tarifa. */
function pintarReferencias(refs) {
  if (!refs?.length) return '';
  const cuenta = (e) => refs.filter((x) => x.encaje === e).length;
  let total = 0;
  // La cita del pliego suele ser la misma en todas las filas: se dice una vez arriba.
  const citas = refs.map((x) => x.ref).filter(Boolean);
  const comun = citas.length && citas.every((c) => c === citas[0]) ? citas[0] : null;
  const filas = refs.map((x) => {
    const pvp = x.sibol?.[0]?.pvp;
    const linea = x.encaje !== 'no_tenemos' && pvp != null && x.cantidad_anual ? pvp * x.cantidad_anual : null;
    if (linea) total += linea;
    const nuestras = (x.sibol || []).map((r) => `<div class="ref-sibol"><code>${h(r.pn)}</code> ${h(r.descripcion)}${r.pvp != null ? ` <span class="tenue">· ${fmtPvp.format(r.pvp)} €</span>` : ''}</div>`).join('');
    return `<tr class="ref-${h(x.encaje)}">
      <td><span class="pide">${h(x.pide)}</span>${x.cantidad_anual != null ? `<span class="detalle">${h(x.cantidad_anual)} ${h(x.unidad || '')}/año</span>` : ''}${x.ref && !comun ? ref(x) : ''}</td>
      <td>${nuestras || '<span class="tenue">—</span>'}${x.nota ? `<div class="detalle">${h(x.nota)}</div>` : ''}${pintarComprobacion(x.comprobacion)}</td>
      <td><span class="encaje-ref encaje-ref-${h(x.encaje)}">${h(ENCAJE_REF[x.encaje] || x.encaje)}</span>${linea ? `<span class="detalle num">${dinero(linea)}/año</span>` : ''}</td>
    </tr>`;
  }).join('');
  return `<section class="bloque"><h2>Nuestras referencias por artículo</h2>
    <p class="resumen-refs"><strong>${refs.length} artículos:</strong> ${cuenta('cumple')} cumplimos · ${cuenta('parcial')} a medias · ${cuenta('alternativa')} con alternativa · ${cuenta('no_cumple') ? `<span class="rojo">${cuenta('no_cumple')} no cumple${cuenta('no_cumple') === 1 ? '' : 'n'}</span> · ` : ''}${cuenta('no_tenemos')} no los tenemos.
      ${total ? `<br>Lo que podemos ofrecer suma <strong>${dinero(total)}/año a precio de tarifa</strong> (orientativo: es PVP, no precio de oferta).` : ''}
      ${comun ? `<br><span class="tenue pequeno">Lista sacada de</span> ${ref({ ref: comun })}` : ''}</p>
    <div class="tabla-scroll"><table class="tabla tabla-refs"><thead><tr><th>Lo que piden</th><th>Referencia SIBOL</th><th>¿Encaja?</th></tr></thead><tbody>${filas}</tbody></table></div>
  </section>`;
}

function pintarResumen(l) {
  const r = l.resumen;
  if (l.resumen_estado !== 'hecho' || !r) {
    const txt = {
      pendiente: 'Pendiente: la IA lo leerá en la próxima pasada de la mañana.',
      pedido: 'Pedido: se resumirá el primero en la próxima pasada de la mañana.',
      sin_pliegos: 'La fuente no publica los pliegos en datos abiertos (suele pasar con plataformas autonómicas). Ábrela con el enlace oficial.',
      error: `No se pudo leer: ${h(r?.error || 'error')}`,
      no_aplica: 'No se resume de oficio (encaje bajo o ya cerrada).',
    }[l.resumen_estado] || '';
    const puede = ['no_aplica', 'error', 'sin_pliegos'].includes(l.resumen_estado);
    return `<section class="bloque bloque-ia"><h2>Resumen de pliegos (IA)</h2><p class="tenue">${txt}</p>
      ${puede ? '<button class="boton" id="pedir-resumen" type="button">Pedir resumen</button>' : ''}</section>`;
  }
  const d = r.recomendacion || {};
  const doc = r.documentacion || {};
  const sobres = [['sobre_a', 'Sobre A · administrativo'], ['sobre_b', 'Sobre B · juicio de valor'], ['sobre_c', 'Sobre C · fórmulas / precio'], ['solo_adjudicatario', 'Solo si ganamos']]
    .map(([k, t]) => doc[k]?.length ? `<h3>${t}</h3>${listaRef(doc[k], 'documento')}` : '').join('');
  const criterios = r.criterios?.length ? `<table class="tabla"><thead><tr><th>Criterio</th><th>Puntos</th><th>Cómo</th></tr></thead><tbody>${r.criterios.map((c) => `<tr><td>${h(c.criterio)}<br><span class="tenue">${h(c.tipo || '')}</span></td><td class="num">${h(c.puntos ?? '—')}</td><td>${h(c.como || '')}${ref(c)}</td></tr>`).join('')}</tbody></table>` : '';
  const plazos = r.plazos?.length ? `<ul class="lista-ref">${r.plazos.map((p) => `<li><strong>${h(p.hito)}:</strong> ${h(p.fecha)}${ref(p)}</li>`).join('')}</ul>` : '';
  const lotes = r.lotes?.length ? r.lotes.map((x) => `<div class="lote"><p><strong>Lote ${h(x.lote)}</strong> · ${dinero(x.importe)} · encaje ${h(x.encaje || '—')}</p><p>${h(x.descripcion || '')}${ref(x)}</p>${x.productos_sibol?.length ? `<p class="tenue">Nuestras referencias:</p><ul class="lista-ref">${x.productos_sibol.map((p) => `<li>${h(p)}</li>`).join('')}</ul>` : ''}</div>`).join('') : '';
  const sol = r.solvencia ? `<ul class="lista-ref">${r.solvencia.economica ? `<li><strong>Económica:</strong> ${h(r.solvencia.economica.texto)}${ref(r.solvencia.economica)}</li>` : ''}${r.solvencia.tecnica ? `<li><strong>Técnica:</strong> ${h(r.solvencia.tecnica.texto)}${ref(r.solvencia.tecnica)}</li>` : ''}</ul>${r.solvencia.comentario ? `<p class="nota">¿La cumplimos? <strong>${h(r.solvencia.cumple_sibol || '—')}</strong>. ${h(r.solvencia.comentario)}</p>` : ''}` : '';
  const gar = r.garantias ? `<p><strong>Provisional:</strong> ${h(r.garantias.provisional || '—')}<br><strong>Definitiva:</strong> ${h(r.garantias.definitiva || '—')}${ref(r.garantias)}</p>` : '';
  const mues = r.muestras ? `<p>${r.muestras.exigidas ? '<strong>Sí piden muestras.</strong> ' : 'No piden muestras. '}${h(r.muestras.detalle || '')} ${h(r.muestras.plazo || '')} ${h(r.muestras.lugar || '')}${ref(r.muestras)}</p>` : '';
  const ent = r.entrega ? `<p>${h(r.entrega.plazo || '')}. ${h(r.entrega.lugar || '')}${ref(r.entrega)}</p>` : '';
  const enc = r.encaje_sibol ? `${r.encaje_sibol.productos?.length ? `<h3>Lo que podemos ofrecer</h3><ul class="lista-ref">${r.encaje_sibol.productos.map((p) => `<li>${h(p)}</li>`).join('')}</ul>` : ''}${r.encaje_sibol.falta?.length ? `<h3>Lo que nos falta</h3><ul class="lista-ref">${r.encaje_sibol.falta.map((p) => `<li>${h(p)}</li>`).join('')}</ul>` : ''}${r.encaje_sibol.comentario ? `<p class="nota">${h(r.encaje_sibol.comentario)}</p>` : ''}` : '';
  const check = r.checklist?.length ? `<ul class="checklist">${r.checklist.map((c, i) => `<li><label><input type="checkbox" data-check="${i}"> ${h(c)}</label></li>`).join('')}</ul>` : '';

  return `<section class="bloque bloque-ia">
      <h2>Resumen de pliegos (IA)</h2>
      <div class="decision decision-${h(d.decision)}"><strong>${h(DECISION[d.decision] || d.decision || '—')}</strong><p>${h(d.porque || '')}</p></div>
      <p class="que">${h(r.que_compran || '')}</p>
      <p class="tenue pequeno">Resumen automático del ${fecha(l.resumen_fecha)}. Cada dato lleva su cláusula o página: compruébalo en el pliego antes de presentar.</p>
    </section>
    ${bloque('Participación por lotes (según el pliego)', r.participacion ? `<p>${h(r.participacion.texto || '')}${r.participacion.lotes_recomendados?.length ? ` <strong>Nos conviene: lote${r.participacion.lotes_recomendados.length > 1 ? 's' : ''} ${h(r.participacion.lotes_recomendados.join(', '))}.</strong>` : ''}${ref(r.participacion)}</p>` : '')}
    ${bloque('Marcas o modelos exigidos', r.marcas_exigidas?.length ? `<ul class="lista-ref">${r.marcas_exigidas.map((m) => `<li>${h(m.texto)} — ${m.admite_equivalente ? 'admite equivalente' : '<strong>sin equivalente</strong>'}${ref(m)}</li>`).join('')}</ul>` : '')}
    ${pintarReferencias(r.referencias)}
    ${bloque('Banderas rojas', listaRef(r.banderas_rojas))}
    ${bloque('Plazos', plazos)}
    ${bloque('Documentación a presentar', sobres)}
    ${bloque('Lotes y encaje', lotes)}
    ${bloque('Encaje con SIBOL', enc)}
    ${bloque('Criterios de adjudicación', criterios)}
    ${bloque('Solvencia', sol)}
    ${bloque('Garantías', gar)}
    ${bloque('Exigencias técnicas', listaRef(r.exigencias_tecnicas, 'exigencia'))}
    ${bloque('Muestras', mues)}
    ${bloque('Entrega', ent)}
    ${bloque('Duración', r.duracion ? `<p>${h(r.duracion.texto)}${ref(r.duracion)}</p>` : '')}
    ${bloque('Penalizaciones', listaRef(r.penalizaciones))}
    ${bloque('Checklist para presentarse', check)}
    ${bloque('No consta en los pliegos', r.no_consta?.length ? `<ul class="lista-ref">${r.no_consta.map((x) => `<li>${h(x)}</li>`).join('')}</ul>` : '')}`;
}

function pintarDatosOficiales(l) {
  const d = l.datos || {};
  const filas = [
    ['Órgano', h(l.organo || '—')], ['Lugar', h(lugar(l))], ['Expediente', h(l.expediente || '—')],
    ['Tipo', h(l.tipo_contrato || '—')], ['Procedimiento', h(l.procedimiento || '—')],
    ['Presupuesto (sin IVA)', dinero(l.presupuesto_sin_iva, l.moneda)], ['Valor estimado', dinero(l.valor_estimado, l.moneda)],
    ['Duración', l.duracion_meses ? `${h(l.duracion_meses)} meses` : '—'],
    ['Publicada', fecha(l.fecha_publicacion)], ['Fin de plazo', fecha(l.plazo_presentacion, true)],
    ['CPV', h((l.cpv || []).join(', ') || '—')],
  ];
  if (l.contacto?.email) filas.push(['Contacto', `<a href="mailto:${h(l.contacto.email)}">${h(l.contacto.email)}</a>${l.contacto.telefono ? ' · ' + h(l.contacto.telefono) : ''}`]);
  if (l.adjudicatario) filas.push(['Adjudicatario', `<strong>${h(l.adjudicatario)}</strong>${l.importe_adjudicacion ? ' · ' + dinero(l.importe_adjudicacion, l.moneda) : ''}`]);
  if (l.vence_estimado) filas.push(['Vence (estimado)', fecha(l.vence_estimado)]);
  const crit = d.criterios?.length ? `<table class="tabla"><thead><tr><th>Criterio</th><th>Peso</th></tr></thead><tbody>${d.criterios.map((c) => `<tr><td>${h(c.criterio)}${c.tipo ? ` <span class="tenue">(${h(c.tipo)})</span>` : ''}${c.nota ? `<br><span class="tenue pequeno">${h(c.nota)}</span>` : ''}</td><td class="num">${h(c.peso ?? '—')}</td></tr>`).join('')}</tbody></table>` : '';
  const gar = d.garantias?.length ? `<ul class="lista-ref">${d.garantias.map((g) => `<li>Garantía ${h(g.tipo)}: ${g.porcentaje != null ? h(g.porcentaje) + ' %' : ''}${g.importe ? ' · ' + dinero(g.importe) : ''}</li>`).join('')}</ul>` : '';
  const sol = [...(d.solvencia_economica || []).map((x) => `<li><strong>Económica:</strong> ${h(x)}</li>`), ...(d.solvencia_tecnica || []).map((x) => `<li><strong>Técnica:</strong> ${h(x)}</li>`)].join('');
  const lotes = '';
  const adj = d.adjudicaciones?.length ? `<table class="tabla"><thead><tr><th>Lote</th><th>Ganador</th><th>Importe</th><th>Ofertas</th></tr></thead><tbody>${d.adjudicaciones.map((a) => `<tr><td>${h(a.lote || '—')}</td><td>${h(a.ganador || '—')}</td><td class="num">${dinero(a.importe)}</td><td class="num">${h(a.ofertas ?? '—')}</td></tr>`).join('')}</tbody></table>` : '';
  const docs = (l.documentos || []).length ? `<ul class="docs">${l.documentos.map((x) => `<li><a href="${urlSegura(x.url)}" target="_blank" rel="noopener noreferrer"><span class="chip">${h(x.tipo)}</span> ${h(x.nombre || 'Documento')}</a></li>`).join('')}</ul>` : '<p class="tenue">Sin documentos en los datos abiertos: ábrelos desde la ficha oficial.</p>';
  return `<section class="bloque"><h2>Datos oficiales</h2><dl class="datos">${filas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></section>
    ${bloque('Pliegos y documentos', docs)}
    ${bloque('Lotes', lotes)}
    ${bloque('Criterios (datos oficiales)', crit)}
    ${bloque('Solvencia exigida (datos oficiales)', sol ? `<ul class="lista-ref">${sol}</ul>` : '')}
    ${bloque('Garantías (datos oficiales)', gar)}
    ${bloque('Adjudicación', adj)}
    ${bloque('Por qué tiene esta nota', (l.encaje_motivos || []).length ? `<ul class="lista-ref">${l.encaje_motivos.map((m) => `<li>${h(m)}</li>`).join('')}</ul>` : '')}`;
}

function pintarSeguimiento(l) {
  const s = segs.get(l.id) || { estado: 'nueva' };
  return `<form class="seguimiento" id="seg">
    <h2>Nuestro seguimiento</h2>
    <div class="estados" role="radiogroup" aria-label="Estado">
      ${Object.entries(SEGUIMIENTO).map(([k, v]) => `<label class="estado-op"><input type="radio" name="estado" value="${k}"${s.estado === k ? ' checked' : ''}><span>${v}</span></label>`).join('')}
    </div>
    <label for="seg-resp">Responsable</label><input id="seg-resp" value="${h(s.responsable || '')}" placeholder="Quién la lleva">
    <label for="seg-fecha">Fecha límite interna</label><input id="seg-fecha" type="date" value="${h(s.fecha_interna || '')}">
    <label for="seg-motivo" class="${s.estado === 'descartada' ? '' : 'oculto-suave'}">Motivo del descarte</label><input id="seg-motivo" class="${s.estado === 'descartada' ? '' : 'oculto-suave'}" value="${h(s.motivo_descarte || '')}">
    <label for="seg-notas">Notas</label><textarea id="seg-notas" rows="4">${h(s.notas || '')}</textarea>
    <button class="boton boton-primario" type="submit">Guardar</button>
    ${s.actualizado ? `<p class="tenue pequeno">Último cambio: ${fecha(s.actualizado, true)}</p>` : ''}
  </form>`;
}

const MODO_TXT = {
  unico: '<strong>Lote único:</strong> hay que ofertar todo el contrato (si incluye cosas que no vendemos, hay que comprarlas fuera o ir en UTE).',
  todos: '<strong>Por lotes, pero hay que ofertar a todos.</strong>',
  uno: '<strong>Por lotes: solo se puede ofertar a uno.</strong> Elegid el que más encaje.',
  varios: '<strong>Por lotes: se puede ir solo a los que nos interesen.</strong>',
};
function pintarLotes(l) {
  const d = l.datos || {}; const lotes = d.lotes || [];
  const limites = [d.max_lotes_oferta ? `máximo ${d.max_lotes_oferta} lotes por empresa` : '', d.max_lotes_adjudicables ? `máximo ${d.max_lotes_adjudicables} adjudicables a una misma empresa` : ''].filter(Boolean).join(' · ');
  const tabla = lotes.length > 1 ? `<table class="tabla"><thead><tr><th>Lote</th><th>Objeto</th><th>Importe</th><th>Encaje</th></tr></thead><tbody>${lotes.map((x) => `<tr class="${x.nivel === 'baja' ? 'tenue' : ''}"><td>${h(x.id)}</td><td>${h(x.nombre || '—')}${(x.familias || []).length ? `<br>${chipsFamilia(x.familias)}` : ''}</td><td class="num">${dinero(x.importe)}</td><td><span class="nivel nivel-${h(x.nivel || 'baja')} nivel-peq">${h(x.encaje ?? '—')}</span></td></tr>`).join('')}</tbody></table>` : '';
  const abordable = l.importe_abordable != null && lotes.length > 1 ? `<p class="nota">Lo que nos encaja: <strong>${dinero(l.importe_abordable, l.moneda)}</strong> de ${dinero(l.presupuesto_sin_iva, l.moneda)}.</p>` : '';
  return bloque('Lotes: ¿podemos ir a una parte?', `<p>${MODO_TXT[l.lotes_modo] || ''}${limites ? ` <span class="tenue">(${h(limites)})</span>` : ''}</p>${abordable}${tabla}`);
}

/** «Lo que podemos ofrecer por CPV»: tabla fija CPV europeo → referencias SIBOL (tarifa 2026). */
async function pintarCpv(l) {
  const lotes = (l.datos?.lotes || []);
  const codigos = [...new Set([...(l.cpv || []), ...lotes.flatMap((x) => x.cpv || [])])];
  if (!codigos.length) return '';
  const { nombres, mapa } = await db.cpvInfo(codigos);
  const filas = codigos.map((c) => {
    const cadena = [c, ...db.padresCpv(c)];
    const propio = mapa.filter((m) => m.cpv === c);
    const heredado = propio.length ? [] : mapa.filter((m) => cadena.includes(m.cpv));
    const grupos = propio.length ? propio : heredado.filter((m) => m.cpv === heredado[0]?.cpv);
    const nombre = nombres[c] || nombres[cadena.find((x) => nombres[x])] || '';
    const detalle = grupos.map((g) => `<details class="refs"><summary>${h(g.grupo)} <span class="tenue">· ${g.refs.length} ref.</span></summary><ul>${g.refs.map((r) => `<li><code>${h(r.pn)}</code> ${h(r.descripcion)}${r.pvp != null ? ` <span class="tenue">· ${r.pvp.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €</span>` : ''}</li>`).join('')}</ul></details>`).join('');
    return `<tr><td><code>${h(c)}</code></td><td>${h(nombre)}</td><td>${detalle || '<span class="tenue">Nada nuestro en este código</span>'}</td></tr>`;
  }).join('');
  return bloque('Lo que podemos ofrecer por código CPV', `<p class="tenue pequeno">Sale directamente de los códigos CPV oficiales de la licitación cruzados con la tarifa SIBOL 2026, sin leer pliegos. Es orientativo: el pliego manda.</p>
    <table class="tabla tabla-cpv"><thead><tr><th>CPV</th><th>Nombre oficial</th><th>Referencias SIBOL</th></tr></thead><tbody>${filas}</tbody></table>`);
}

/** «Antes en este órgano»: licitaciones de EPI anteriores, quién ganó, por cuánto y con qué baja. */
async function pintarHistorial(l) {
  const filas = await db.historialOrgano(l);
  if (!filas.length) return bloque('Antes en este órgano', '<p class="tenue">No hay licitaciones de EPI anteriores de este órgano en el histórico (se carga desde enero de 2023).</p>');
  const ganadores = new Map();
  const tr = filas.map((x) => {
    const adj = x.adjudicaciones || [];
    const ofertas = adj.map((a) => a.ofertas).filter((n) => n != null);
    const baja = x.importe_adjudicacion && x.presupuesto_sin_iva && x.importe_adjudicacion <= x.presupuesto_sin_iva * 1.05 ? Math.round(100 * (1 - x.importe_adjudicacion / x.presupuesto_sin_iva)) : null;
    for (const a of adj) if (a.ganador) ganadores.set(a.ganador, (ganadores.get(a.ganador) || 0) + 1);
    if (!adj.length && x.adjudicatario) for (const g of x.adjudicatario.split(' · ')) ganadores.set(g, (ganadores.get(g) || 0) + 1);
    return `<tr><td>${fecha(x.fecha_publicacion)}</td><td><a href="#/l/${encodeURIComponent(x.id)}">${h(tituloDe(x))}</a><br><span class="tenue pequeno">${h(ESTADOS[x.estado] || x.estado || '')}${x.vence_estimado ? ` · vence ${fecha(x.vence_estimado)}` : ''}</span></td>
      <td class="num">${dinero(x.presupuesto_sin_iva, x.moneda)}</td><td>${x.adjudicatario ? `<a href="#/empresa/${encodeURIComponent(x.adjudicatario.split(' · ')[0])}">${h(x.adjudicatario)}</a>` : '<span class="tenue">—</span>'}</td>
      <td class="num">${x.importe_adjudicacion ? dinero(x.importe_adjudicacion, x.moneda) : '—'}${baja != null ? `<br><span class="tenue pequeno">baja ${baja} %</span>` : ''}</td><td class="num">${ofertas.length ? Math.max(...ofertas) : '—'}</td></tr>`;
  }).join('');
  const top = [...ganadores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return bloque('Antes en este órgano', `${top.length ? `<p>Quién gana aquí: ${top.map(([g, n]) => `<a href="#/empresa/${encodeURIComponent(g)}"><strong>${h(g)}</strong></a> (${n})`).join(' · ')}</p>` : ''}
    <div class="tabla-scroll"><table class="tabla"><thead><tr><th>Publicada</th><th>Licitación</th><th>Presupuesto</th><th>Ganó</th><th>Por</th><th>Ofertas</th></tr></thead><tbody>${tr}</tbody></table></div>`);
}

/** Fin de plazo como evento de calendario (Outlook, Google, Apple). */
function descargarIcs(l) {
  if (!l.plazo_presentacion) return;
  const f = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const fin = new Date(l.plazo_presentacion); const ini = new Date(fin.getTime() - 3600000);
  const txt = (t) => String(t || '').replace(/[,;\\]/g, (m) => '\\' + m).replace(/\n/g, ' ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SIBOL//Licitaciones//ES', 'BEGIN:VEVENT', `UID:${l.id}@sibol-licitaciones`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(ini)}`, `DTEND:${f(fin)}`, `SUMMARY:${txt('FIN PLAZO · ' + tituloDe(l).slice(0, 120))}`,
    `DESCRIPTION:${txt(`${l.organo || ''} · ${location.origin}/#/l/${l.id}`)}`, 'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', 'DESCRIPTION:Quedan 3 días', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = `plazo_${l.expediente || l.id}.ics`.replace(/[^\w.-]/g, '_'); a.click();
}

async function vistaFicha(id) {
  vista.innerHTML = '<p class="cargando">Cargando…</p>';
  const l = await db.licitacion(id);
  const cab = `<header class="ficha-cab">
      <a class="volver" href="#/abiertas" id="volver">← Volver</a>
      <p class="ficha-sobre">${bandera(l)}${nivel(l)}<span class="chip">${h(ESTADOS[l.estado] || l.estado)}</span>${l.es_previo ? '<span class="chip chip-previo">Anuncio previo</span>' : ''}${chipsFamilia(l.familias)}</p>
      <h1>${h(tituloDe(l))}</h1>
      ${(() => { const r = interesSibol(l); return `<p class="interes-ficha ${r.si ? 'interes-si' : 'interes-no'}"><strong>${r.si ? '★ Nos interesa' : 'No la marcamos'}</strong><span>${h(r.motivo)}</span></p>`; })()}
      ${categoriaEs(l) ? `<p class="tenue">Categoría: ${h(categoriaEs(l))} · ${h(lugar(l))}</p>` : ''}
      <div class="ficha-cifras">
        <div><span class="etq">Presupuesto</span><strong>${dinero(l.presupuesto_sin_iva, l.moneda)}</strong></div>
        <div><span class="etq">Fin de plazo</span><strong>${fecha(l.plazo_presentacion, true)}</strong> ${cuentaAtras(l.plazo_presentacion)}</div>
        <div><span class="etq">Órgano</span><strong>${h(l.organo || '—')}</strong>${claveOrgano(l) ? `<a class="org-enlace" href="#/organismo/${encodeURIComponent(claveOrgano(l))}">Ver todo lo que compra →</a>` : ''}</div>
      </div>
      ${(l.senales || []).length ? `<p class="fila-chips ficha-senales">${l.senales.map((x) => `<span class="chip chip-senal${/ir a todos/.test(x) ? ' chip-alerta' : ''}">${h(x)}</span>`).join('')}</p>` : ''}
      <p class="acciones"><a class="boton" href="${urlSegura(l.url)}" target="_blank" rel="noopener noreferrer">Ficha oficial ↗</a>${l.plazo_presentacion && new Date(l.plazo_presentacion) > new Date() ? '<button class="boton" id="ics" type="button">Añadir plazo al calendario</button>' : ''}</p>
    </header>`;
  vista.innerHTML = `${cab}<div class="ficha-cuerpo"><div class="ficha-principal">${pintarLotes(l)}<div id="b-cpv"></div>${pintarResumen(l)}<div id="b-historial"><section class="bloque"><h2>Antes en este órgano</h2><p class="tenue">Cargando…</p></section></div>${pintarDatosOficiales(l)}</div><aside class="ficha-lado">${pintarSeguimiento(l)}</aside></div>`;
  $('#ics')?.addEventListener('click', () => descargarIcs(l));
  pintarCpv(l).then((html) => { const el = $('#b-cpv'); if (el) el.innerHTML = html; }).catch((e) => console.error(e));
  pintarHistorial(l).then((html) => { const el = $('#b-historial'); if (el) el.innerHTML = html; }).catch((e) => { const el = $('#b-historial'); if (el) el.innerHTML = ''; console.error(e); });
  if (l.descripcion) {
    $('.ficha-principal').insertAdjacentHTML('afterbegin', `<section class="bloque"><h2>Descripción</h2><p>${h(l.descripcion)}</p></section>`);
  }

  $('#volver').addEventListener('click', (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } });

  // Checklist: se recuerda en este navegador (es una ayuda personal, no un registro).
  const claveCheck = `lc_check_${l.id}`;
  let marcados = {}; try { marcados = JSON.parse(localStorage.getItem(claveCheck) || '{}'); } catch { /* nada */ }
  vista.querySelectorAll('[data-check]').forEach((c) => {
    c.checked = !!marcados[c.dataset.check];
    c.addEventListener('change', () => { marcados[c.dataset.check] = c.checked; try { localStorage.setItem(claveCheck, JSON.stringify(marcados)); } catch { /* nada */ } });
  });

  $('#pedir-resumen')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { await db.pedirResumen(l.id); avisar('Pedido. Se resumirá en la próxima pasada de la mañana.', 'ok'); e.target.textContent = 'Resumen pedido'; }
    catch (err) { avisar(err.message, 'error'); e.target.disabled = false; }
  });

  const form = $('#seg');
  form.addEventListener('change', (e) => {
    if (e.target.name === 'estado') {
      const desc = e.target.value === 'descartada';
      form.querySelectorAll('[for="seg-motivo"], #seg-motivo').forEach((x) => x.classList.toggle('oculto-suave', !desc));
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fila = {
      licitacion_id: l.id,
      estado: form.querySelector('[name="estado"]:checked')?.value || 'nueva',
      responsable: $('#seg-resp').value.trim() || null,
      fecha_interna: $('#seg-fecha').value || null,
      motivo_descarte: $('#seg-motivo').value.trim() || null,
      notas: $('#seg-notas').value.trim() || null,
    };
    try { const r = await db.guardarSeguimiento(fila); segs.set(l.id, r); avisar('Guardado.', 'ok'); }
    catch (err) { avisar(err.message, 'error'); }
  });
}

/* ------------------------------------------------------------ radar (cabecera) */
async function pintarRadar() {
  try {
    const filas = await db.estadoRadar();
    const ult = filas.map((f) => f.ultima_ok).filter(Boolean).sort().pop();
    const error = filas.find((f) => f.ultimo_error && (!f.ultima_ok || new Date(f.ultima_pasada) > new Date(f.ultima_ok)));
    const el = $('#radar');
    el.textContent = error ? (error.fuente === 'webs' ? 'Radar: aviso en las webs propias' : 'Radar: error en ' + error.fuente) : ult ? 'Radar al día · ' + new Date(ult).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '';
    el.className = 'radar' + (error ? ' radar-error' : '');
    el.title = error ? error.ultimo_error : 'Última búsqueda correcta en las fuentes oficiales (cada hora)';
  } catch { /* la cabecera no es crítica */ }
}

/* ------------------------------------------------------------ rutas */
async function ruta() {
  const hash = location.hash || '#/inicio';
  vista.classList.toggle('vista-inicio', !/^#\/(hoy|abiertas|previos|renovaciones|seguimiento|buscar|competencia|empresa|organismo|l)\b/.test(hash));
  document.querySelectorAll('[data-seccion]').forEach((a) => a.classList.toggle('activa', hash.startsWith('#/' + a.dataset.seccion)));
  try {
    if (hash.startsWith('#/l/')) await vistaFicha(decodeURIComponent(hash.slice(4)));
    else if (hash.startsWith('#/previos')) await vistaAbiertas(true);
    else if (hash.startsWith('#/renovaciones')) await vistaRenovaciones();
    else if (hash.startsWith('#/seguimiento')) { await cargarSeguimientos(); await vistaSeguimiento(); }
    else if (hash.startsWith('#/buscar')) await vistaBuscar();
    else if (hash.startsWith('#/competencia')) await vistaCompetencia();
    else if (hash.startsWith('#/empresa/')) await vistaEmpresa(decodeURIComponent(hash.slice(10)));
    else if (hash.startsWith('#/organismo/')) await vistaOrganismo(decodeURIComponent(hash.slice(12)));
    else if (hash.startsWith('#/hoy')) await vistaHoy();
    else if (hash.startsWith('#/abiertas')) await vistaAbiertas(false);
    else await vistaInicio();
    if (!hash.startsWith('#/l/')) window.scrollTo(0, 0);
  } catch (e) {
    vista.innerHTML = `<p class="vacio">${h(e.message)}</p>`;
  }
}

/* ------------------------------------------------------------ arranque */
// Sin usuario: se entra directamente.
async function arrancar() {
  db.configurar();
  try { await cargarSeguimientos(); } catch (e) { console.error(e); }
  pintarRadar();
  await ruta();
}
window.addEventListener('hashchange', ruta);
arrancar();
