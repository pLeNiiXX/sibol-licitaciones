// ============================================================================
// SIBOL Licitaciones · webs propias de órganos que NO publican en PLACSP
//
// Cámara de Comercio de Gijón, Cámara de Comercio de Madrid y Fundación ONCE
// contratan por derecho privado y solo anuncian en su propia web. Se revisan una
// vez por semana (lo pidió Xabi el 21-oct-2026): se leen sus listados, se pasa
// cada licitación por el mismo filtro EPI que el resto y solo se guarda lo que
// es EPI. Casi nunca compran EPI, así que lo normal es «0 EPI».
//
// Si una web cambia de diseño y no se lee ninguna licitación, la pasada lo apunta
// como error (se ve en la cabecera del panel) en vez de callarse.
// ============================================================================
import { puntuar, horaMadridAISO, analizar, debeResumirse } from './nucleo.js';

const ENT = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ordm: 'º', ordf: 'ª', euro: '€', middot: '·',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í',
  Oacute: 'Ó', Uacute: 'Ú', ntilde: 'ñ', Ntilde: 'Ñ', uuml: 'ü', Uuml: 'Ü', iexcl: '¡', iquest: '¿',
  ccedil: 'ç', Ccedil: 'Ç', agrave: 'à', egrave: 'è', ograve: 'ò', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
};
/** HTML → texto plano de una línea (o con saltos si `lineas`). */
export function textoPlano(html, lineas = false) {
  let t = String(html || '')
    .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d|div|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-zA-Z]+);/g, (m, e) => ENT[e] ?? m)
    .replace(/\u00a0/g, ' ');
  t = t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return lineas ? t : t.replace(/\n/g, ' ');
}

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const dos = (n) => String(n).padStart(2, '0');
/** '19-01-2026' o '19/01/2026' → '2026-01-19' */
function fechaDMY(s) {
  const m = /(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s || '');
  return m ? `${m[3]}-${dos(m[2])}-${dos(m[1])}` : null;
}
/** '20 Octubre, 2026' → '2026-10-20' */
function fechaLarga(s) {
  const m = /(\d{1,2})\s+([a-záéíóú]+),?\s+(\d{4})/i.exec(s || '');
  const mes = m && MESES[m[2].toLowerCase()];
  return mes ? `${m[3]}-${dos(mes)}-${dos(m[1])}` : null;
}
function importe(s) {
  const m = /([\d.]+,\d{2}|[\d.]{4,})\s*€?/.exec(s || '');
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
/** Clave corta y estable para webs sin número de expediente (FNV-1a). */
function huella(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const absoluta = (href, base) => { try { return new URL(href.replace(/^\/\//, 'https://'), base).href; } catch { return null; } };

// ── Lectores: HTML de un listado → anuncios {clave, titulo, descripcion, …} ──
/** Cámara de Gijón: cada licitación es una «caja-descarga» con título y una ficha de campos. */
export function leerGijon(html, pagina, { enCurso }) {
  return html.split(/<div class="caja-descarga/).slice(1).map((trozo) => {
    const clase = /^[^"]*/.exec(trozo)[0];
    const titulo = textoPlano((/<h[23][^>]*>([\s\S]*?)<\/h[23]>/.exec(trozo) || [])[1]);
    const ficha = textoPlano(trozo, true);
    const campo = (re) => (re.exec(ficha) || [])[1]?.trim() || null;
    const expediente = campo(/N\s*[ºo°]\s*Expediente\s*:\s*([^\n]+)/i);
    const fin = /Fecha fin presentaci[oó]n[^:]*:\s*(\d{1,2}-\d{1,2}-\d{4})(?:\D{0,12}(\d{1,2}:\d{2}))?/i.exec(ficha);
    const adjudicatario = campo(/Adjudicatario\s*:\s*([^\n]+)/i);
    const docs = [...trozo.matchAll(/<a class="documento" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
      .map((m) => ({ tipo: 'Pliegos', nombre: textoPlano(m[2]), url: absoluta(m[1], pagina) })).filter((d) => d.url);
    let estado = enCurso ? 'en_plazo' : (adjudicatario ? 'adjudicada' : 'resuelta');
    if (/anulad/.test(clase)) estado = 'anulada';
    const rotulo = /anulad/.test(clase) ? 'Anulada' : /rectificad/.test(clase) ? 'Rectificada' : enCurso ? 'Vigente' : 'Finalizada';
    return {
      clave: expediente || huella(titulo), titulo, expediente,
      descripcion: [campo(/Naturaleza de contrato\s*:\s*([^\n]+)/i), campo(/Procedimiento\s*:\s*([^\n]+)/i)].filter(Boolean).join(' · ') || null,
      publicada: fechaDMY(campo(/Fecha publicaci[oó]n\s*:\s*([^\n]+)/i)),
      plazo: fin ? horaMadridAISO(fechaDMY(fin[1]), fin[2] ? dos(fin[2].split(':')[0]) + ':' + fin[2].split(':')[1] + ':00' : null) : null,
      estado, estado_fuente: rotulo, url: pagina, documentos: docs,
      presupuesto: importe(campo(/(?:Presupuesto[^:]*|Valor estimado[^:]*)\s*:\s*([^\n]+)/i)),
      adjudicatario, importe_adjudicacion: importe(campo(/Cuant[ií]a[^:]*:\s*([^\n]+)/i)),
      fecha_adjudicacion: fechaDMY(campo(/Fecha de adjudicaci[oó]n\s*:?\s*([^\n]+)/i)),
    };
  }).filter((a) => a.titulo);
}

/** Cámara de Madrid: tabla con enlace a ficha.php?idlic=N y celdas «Día: dd/mm/aaaa · Hora: hh:mm». */
export function leerMadrid(html, pagina, { tipo }) {
  const base = 'https://servicios.camaramadrid.es/contrataciones/';
  const filas = html.split(/<tr>/).filter((f) => /ficha\.php\?idlic=\d+/.test(f));
  return filas.map((f) => {
    const id = /ficha\.php\?idlic=(\d+)/.exec(f)[1];
    const titulo = textoPlano((/idlic=\d+"[^>]*>([\s\S]*?)<\/a>/.exec(f) || [])[1]);
    const celda = (n) => (new RegExp(`contenido_listado${n}[^>]*>([\\s\\S]*?)(?=<td|</tr>|$)`).exec(f) || [])[1] || '';
    const fechaCelda = (n) => {
      const t = textoPlano(celda(n));
      const d = fechaDMY(t); const h = /(\d{1,2}):(\d{2})/.exec(t.replace(/^.*Hora/i, ''));
      return d ? { dia: d, iso: horaMadridAISO(d, h ? `${dos(h[1])}:${h[2]}:00` : null) } : null;
    };
    const fin = tipo === 1 ? fechaCelda(5) : null;
    return {
      clave: id, titulo, expediente: textoPlano(celda(2)) || null, descripcion: null,
      publicada: tipo === 1 ? fechaCelda(3)?.dia || null : null,
      plazo: fin?.iso || null,
      estado: tipo === 1 ? 'en_plazo' : tipo === 2 ? 'evaluacion' : 'adjudicada',
      estado_fuente: tipo === 4 ? textoPlano(celda(4)) || 'Adjudicado' : null,
      url: base + 'ficha.php?idlic=' + id, documentos: [],
      fecha_adjudicacion: tipo === 4 ? fechaCelda(3)?.dia || null : null,
    };
  }).filter((a) => a.titulo);
}

/** Fundación ONCE: tarjetas con fecha en la cabecera, texto, «Abierta/Cerrada» y documentos. */
export function leerOnce(html, pagina) {
  return html.split(/<li class="contrataciones-item/).slice(1).map((trozo) => {
    const fecha = fechaLarga(textoPlano((/card-header[^>]*>([\s\S]*?)<\/h2>/.exec(trozo) || [])[1]));
    const cuerpo = textoPlano((/<p class="card-text mb-3">([\s\S]*?)<\/p>/.exec(trozo) || [])[1], true);
    const [primera, ...resto] = cuerpo.split('\n');
    const abierta = /badge[^>]*>\s*Abierta/i.test(trozo);
    const docs = [...trozo.matchAll(/<li class="list-group-item">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
      .map((m) => ({ tipo: 'Pliegos', nombre: textoPlano(m[2]), url: absoluta(m[1], pagina) })).filter((d) => d.url);
    const titulo = (primera || '').slice(0, 400);
    return {
      clave: huella(`${fecha}|${titulo}`), titulo, expediente: null,
      descripcion: resto.join(' ').replace(/\S+@\S+/g, '').slice(0, 800) || null,
      publicada: fecha, plazo: null,
      estado: abierta ? 'en_plazo' : 'evaluacion', estado_fuente: abierta ? 'Abierta' : 'Cerrada',
      url: pagina, documentos: docs,
    };
  }).filter((a) => a.titulo);
}

// ── Qué se revisa ───────────────────────────────────────────────────────────
export const SITIOS = [
  {
    clave: 'camara_gijon', organo: 'Cámara Oficial de Comercio, Industria, Servicios y Navegación de Gijón', provincia: 'Asturias',
    perfil: 'https://www.camaragijon.es/es/perfil-del-contratante/',
    paginas: [
      { url: 'https://www.camaragijon.es/es/perfil-del-contratante/licitaciones-en-curso/', leer: (h, u) => leerGijon(h, u, { enCurso: true }) },
      { url: 'https://www.camaragijon.es/es/perfil-del-contratante/licitaciones-finalizadas/', leer: (h, u) => leerGijon(h, u, { enCurso: false }) },
    ],
  },
  {
    clave: 'camara_madrid', organo: 'Cámara Oficial de Comercio, Industria y Servicios de Madrid', provincia: 'Madrid',
    perfil: 'https://servicios.camaramadrid.es/contrataciones/index.php?elem=1316',
    paginas: [1, 2, 4].map((tipo) => ({ url: `https://servicios.camaramadrid.es/contrataciones/index.php?tipo=${tipo}`, leer: (h, u) => leerMadrid(h, u, { tipo }) })),
  },
  {
    clave: 'fundacion_once', organo: 'Fundación ONCE', provincia: 'España',
    perfil: 'https://www.fundaciononce.es/es/contrataciones/perfil-del-contratante',
    paginas: [{ url: 'https://www.fundaciononce.es/es/contrataciones/contrataciones-programas-operativos-fse-y-otras-contrataciones', leer: leerOnce }],
  },
];
export const NOMBRE_WEB = Object.fromEntries(SITIOS.map((s) => ['web_' + s.clave, s.organo]));

/** Anuncio leído de una web → fila de lc_licitaciones (o null si no es EPI). */
export function filaWeb(sitio, a, ahora = new Date()) {
  const nota = puntuar({ cpv: [], titulo: a.titulo, descripcion: a.descripcion || '', plazo: a.plazo, ahora });
  if (!nota.esEpi) return null;
  // Estas webs no ponen código CPV: si el título ya dice EPI o nombra producto nuestro, vale
  // lo que valdría el CPV (sin esto nunca llegarían a encaje alto).
  if (nota.motivos.some((m) => /^El título (nombra producto SIBOL|habla de EPI)/.test(m))) {
    nota.encaje = Math.min(100, nota.encaje + 25);
    nota.nivel = nota.encaje >= 60 ? 'alta' : nota.encaje >= 35 ? 'media' : 'baja';
    nota.motivos = [...nota.motivos, 'Web propia sin código CPV: cuenta el título'];
  }
  const fuente = 'web_' + sitio.clave;
  // «En curso» con el plazo ya vencido: la web aún no la ha pasado a finalizadas.
  const estado = a.estado === 'en_plazo' && a.plazo && new Date(a.plazo) < ahora ? 'evaluacion' : a.estado;
  const fila = {
    id: `${fuente}:${a.clave}`, fuente, expediente: a.expediente, titulo: a.titulo, descripcion: a.descripcion,
    organo: sitio.organo, organo_nif: null, contacto: { web: sitio.perfil, perfil: sitio.perfil },
    pais: 'ES', provincia: sitio.provincia, nuts: null, tipo_contrato: 'otro', procedimiento: 'Normas internas (derecho privado)',
    estado, estado_fuente: a.estado_fuente, es_previo: false,
    presupuesto_sin_iva: a.presupuesto ?? null, valor_estimado: null, moneda: 'EUR', cpv: [],
    familias: nota.familias, encaje: nota.encaje, encaje_nivel: nota.nivel, encaje_motivos: nota.motivos,
    plazo_presentacion: a.plazo, duracion_meses: null, fecha_publicacion: a.publicada,
    actualizado_fuente: ahora.toISOString(), url: a.url, documentos: a.documentos || [],
    datos: {
      lotes: [], criterios: [], garantias: [],
      adjudicaciones: a.adjudicatario ? [{ ganador: a.adjudicatario, importe: a.importe_adjudicacion ?? null, fecha: a.fecha_adjudicacion ?? null }] : [],
      web_propia: true,
    },
    adjudicatario: a.adjudicatario || null, importe_adjudicacion: a.importe_adjudicacion ?? null,
    fecha_adjudicacion: a.fecha_adjudicacion || null, vence_estimado: null,
    resumen_estado: debeResumirse(nota.nivel, estado, (a.documentos || []).length),
  };
  return { ...fila, ...analizar(fila, ahora) };
}

/** Baja una página respetando su juego de caracteres (la de Madrid va en latin-1). */
export async function bajarWeb(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (SIBOL-Licitaciones; radar EPI; marketing@sibol.es)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const cab = r.headers.get('content-type') || '';
  const meta = new TextDecoder('latin1').decode(bytes.slice(0, 3000));
  const cs = (/charset=["']?([\w-]+)/i.exec(cab) || /charset=["']?([\w-]+)/i.exec(meta) || [])[1] || 'utf-8';
  return new TextDecoder(/8859|latin|1252/i.test(cs) ? 'windows-1252' : 'utf-8').decode(bytes);
}
