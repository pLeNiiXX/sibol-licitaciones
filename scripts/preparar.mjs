// Prepara el trabajo de resúmenes (ver docs/RESUMEN_PLIEGOS.md):
//   node scripts/preparar.mjs [--max 12] [--id placsp:123]
// Elige licitaciones pendientes, baja sus pliegos a trabajo/<id>/ y los pasa a texto.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { rest } from './servicio.mjs';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TRABAJO = path.join(RAIZ, 'trabajo');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const MAX = Number(arg('max', 12));
const SOLO = arg('id', null);
const MAX_BYTES = 30 * 1024 * 1024;
// Plantillas genéricas que no aportan nada al resumen.
const SALTAR = /gu[ií]a (de )?licitaci[oó]n|manual|instrucciones de uso de la plataforma|deuc\.xml|espd/i;

const CAMPOS = 'id,fuente,expediente,titulo,descripcion,organo,organo_nif,provincia,pais,tipo_contrato,procedimiento,estado,es_previo,presupuesto_sin_iva,valor_estimado,moneda,cpv,familias,encaje,encaje_nivel,encaje_motivos,plazo_presentacion,duracion_meses,fecha_publicacion,url,documentos,datos,resumen_estado,lotes_modo,n_lotes,importe_abordable,senales';

/** Licitaciones de EPI anteriores del mismo órgano (para que el resumen diga quién ganó y por cuánto). */
async function historialOrgano(l) {
  const filtro = l.organo_nif ? `organo_nif=eq.${encodeURIComponent(l.organo_nif)}` : l.organo ? `organo=eq.${encodeURIComponent(l.organo)}` : null;
  if (!filtro) return [];
  return rest(`lc_licitaciones?${filtro}&id=neq.${encodeURIComponent(l.id)}&select=titulo,fecha_publicacion,presupuesto_sin_iva,adjudicatario,importe_adjudicacion,adjudicaciones:datos->adjudicaciones&order=fecha_publicacion.desc.nullslast&limit=15`);
}

async function elegir() {
  if (SOLO) return rest(`lc_licitaciones?id=eq.${encodeURIComponent(SOLO)}&select=${CAMPOS}`);
  const ahora = new Date().toISOString();
  const abiertas = `or=(plazo_presentacion.gt.${ahora},and(es_previo.eq.true,plazo_presentacion.is.null))`;
  const pedidas = await rest(`lc_licitaciones?resumen_estado=eq.pedido&select=${CAMPOS}&order=modificado.asc&limit=${MAX}`);
  const orden = `order=encaje.desc,plazo_presentacion.asc.nullslast&limit=${MAX}`;
  // España antes que la UE: es nuestro mercado y sus pliegos se pueden leer enteros.
  const espana = await rest(`lc_licitaciones?resumen_estado=eq.pendiente&fuente=neq.ted&${abiertas}&select=${CAMPOS}&${orden}`);
  const europa = await rest(`lc_licitaciones?resumen_estado=eq.pendiente&fuente=eq.ted&${abiertas}&select=${CAMPOS}&${orden}`);
  return [...pedidas, ...espana, ...europa].slice(0, MAX);
}

function tipoReal(buf) {
  const cab = buf.subarray(0, 8).toString('latin1');
  if (cab.startsWith('%PDF')) return 'pdf';
  if (cab.startsWith('PK')) return 'zip';           // docx, xlsx, odt o zip de verdad
  if (buf[0] === 0xd0 && buf[1] === 0xcf) return 'doc';
  if (/^\s*<(!doctype|html)/i.test(buf.subarray(0, 200).toString('latin1'))) return 'html';
  return 'otro';
}

function aTexto(fichero, tipo) {
  const txt = fichero.replace(/\.[^.]+$/, '') + '.txt';
  try {
    if (tipo === 'pdf') execFileSync('pdftotext', ['-layout', fichero, txt], { stdio: 'ignore' });
    else if (tipo === 'doc' || /\.(docx|odt|rtf)$/i.test(fichero)) execFileSync('textutil', ['-convert', 'txt', '-output', txt, fichero], { stdio: 'ignore' });
    else return null;
    const t = fs.readFileSync(txt, 'utf8');
    return { txt: path.basename(txt), caracteres: t.length, paginas: (t.match(/\f/g) || []).length + 1 };
  } catch { return null; }
}

function nombreSeguro(s, i) {
  const base = String(s || `documento_${i}`).replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 80);
  return `${String(i).padStart(2, '0')}_${base}`;
}

async function bajar(url, destino) {
  const r = await fetch(url, { headers: { 'User-Agent': process.env.LICITACIONES_UA || 'SIBOL-Licitaciones/1.0' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error(`demasiado grande (${(buf.length / 1e6).toFixed(0)} MB)`);
  const tipo = tipoReal(buf);
  let fichero = destino;
  if (tipo === 'pdf' && !/\.pdf$/i.test(fichero)) fichero += '.pdf';
  if (tipo === 'zip' && !/\.(docx|xlsx|odt|ods|zip)$/i.test(fichero)) fichero += '.zip';
  fs.writeFileSync(fichero, buf);
  return { fichero, tipo, bytes: buf.length };
}

const lista = await elegir();
if (!lista.length) { console.log('Nada pendiente.'); process.exit(0); }
fs.mkdirSync(TRABAJO, { recursive: true });

const salida = [];
for (const l of lista) {
  const dir = path.join(TRABAJO, l.id.replace(/[^\w-]/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const docs = [];
  if (l.fuente === 'ted') {
    // El anuncio en español (traducción oficial de TED) como PDF.
    const pub = l.expediente;
    try {
      const b = await bajar(`https://ted.europa.eu/es/notice/${pub}/pdf`, path.join(dir, '00_anuncio_es'));
      const t = aTexto(b.fichero, b.tipo);
      docs.push({ nombre: 'Anuncio TED (español)', ...b, fichero: path.basename(b.fichero), texto: t });
    } catch (e) { docs.push({ nombre: 'Anuncio TED', error: String(e.message || e) }); }
  } else {
    const orden = { PCAP: 0, PPT: 1, Anexo: 2 };
    const candidatos = [...(l.documentos || [])].sort((a, b) => (orden[a.tipo] ?? 3) - (orden[b.tipo] ?? 3)).slice(0, 10);
    let i = 1;
    for (const d of candidatos) {
      if (SALTAR.test(d.nombre || '')) { docs.push({ nombre: d.nombre, tipo_doc: d.tipo, saltado: 'plantilla genérica' }); continue; }
      try {
        const b = await bajar(d.url, path.join(dir, nombreSeguro(`${d.tipo}_${d.nombre}`, i++)));
        const t = aTexto(b.fichero, b.tipo);
        docs.push({ nombre: d.nombre, tipo_doc: d.tipo, ...b, fichero: path.basename(b.fichero), texto: t });
      } catch (e) { docs.push({ nombre: d.nombre, tipo_doc: d.tipo, error: String(e.message || e) }); }
    }
  }
  const { documentos, ...ficha } = l;
  const historial_organo = await historialOrgano(l).catch(() => []);
  fs.writeFileSync(path.join(dir, 'ficha.json'), JSON.stringify({ ...ficha, historial_organo, documentos_bajados: docs }, null, 2));
  const conTexto = docs.filter((d) => d.texto?.caracteres > 200).length;
  salida.push({ id: l.id, carpeta: path.relative(RAIZ, dir), encaje: l.encaje, plazo: l.plazo_presentacion, titulo: l.titulo.slice(0, 90), documentos_con_texto: conTexto });
  console.log(`· ${l.id} [${l.encaje}] ${l.titulo.slice(0, 80)} → ${conTexto} documento(s) con texto`);
}
fs.writeFileSync(path.join(TRABAJO, 'lote.json'), JSON.stringify(salida, null, 2));
console.log(`\n${salida.length} carpetas listas en trabajo/ (lista en trabajo/lote.json)`);
