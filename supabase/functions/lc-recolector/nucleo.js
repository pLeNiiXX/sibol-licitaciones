// ============================================================================
// SIBOL Licitaciones · núcleo del recolector
//
// JavaScript puro, sin dependencias: lo usan igual la Edge Function (Deno) y los
// scripts/pruebas del Mac (Node). Aquí vive TODO lo que decide qué es EPI, cómo
// se lee una licitación de PLACSP o de TED y qué nota de encaje lleva.
// La especificación está en docs/PROMPT_DESARROLLADO.md (§4 y §5).
// ============================================================================

// ── 1. Qué es EPI ──────────────────────────────────────────────────────────
// CPV oficiales (CPV 2008, verificados contra el código CODICE de PLACSP),
// agrupados por familia SIBOL. «nv» = no vendemos (se guarda con encaje bajo).
export const CPV_FAMILIA = {
  // Respiratoria
  '35111100': 'respiratoria', '35814000': 'respiratoria', '44611200': 'respiratoria',
  '35113200': 'respiratoria',
  // (33157400 «respiradores para uso médico» son respiradores de UCI, no EPI: fuera)
  // Ocular / facial
  '33735000': 'ocular', '33735100': 'ocular', '33735200': 'ocular', '18142000': 'ocular',
  '33734000': 'ocular',
  // Cabeza
  '18444000': 'cabeza', '18444100': 'cabeza', '18444110': 'cabeza', '18444111': 'cabeza',
  '18444200': 'cabeza',
  '35813000': 'nv', // cascos militares/antibalas: no es lo nuestro
  // Manos
  '18141000': 'manos', '18424000': 'manos', '18424300': 'manos', '18424500': 'manos',
  '33141420': 'manos',
  // Detección de gases
  '38431100': 'deteccion', '38432100': 'deteccion', '38543000': 'deteccion', '38545000': 'deteccion',
  // EPI genérico
  '18143000': 'epi', '35113400': 'epi',
  // Amplio: a veces es EPI, a veces sprays de pimienta o señalización. Suma poco.
  // (18100000, 35100000 y 35110000 se probaron y se quitaron: traen camiones de
  //  bomberos, lavandería de ropa laboral y material policial.)
  '35113000': 'amplio', '18140000': 'amplio',
  // No vendemos (calzado, ropa, chalecos)
  '18830000': 'nv', '18831000': 'nv', '18832000': 'nv', '18110000': 'nv', '18130000': 'nv',
  '35113430': 'nv', '35113440': 'nv',
  '42123400': 'nv', // compresores de aire (van con ERA, pero no los vendemos)
};
export const CPV_EPI = Object.keys(CPV_FAMILIA);

// Familias que vende SIBOL (tarifa 2026). «epi» y «nv» no cuentan.
const FAMILIAS_SIBOL = new Set(['respiratoria', 'ocular', 'auditiva', 'cabeza', 'manos', 'deteccion', 'soldadura', 'servicios']);

// Palabras clave. Se comparan contra el texto sin tildes y en minúsculas.
const PALABRAS = [
  ['respiratoria', /mascarill|\bffp ?[123]\b|proteccion respiratoria|equipos? (autonomos? )?de respiracion|respiracion autonoma|semimascar|mascaras? (completa|facial|buconasal|antigas|de proteccion|respirator|de gas|panoramica)|respirador(es)? (purificador|motorizad|de presion)|filtros? (para (las )?mascar|abek|a2|p3|antigas|respirator|de proteccion respir)|equipos? filtrante|autorrescatador|capuz de escape|botellas? de aire respirable/],
  ['ocular', /gafas? (de |para )?(proteccion|seguridad|protector|panoramica)|pantallas? (faciales?|de proteccion|protectora)|protector(es)? (ocular|facial)|careta de soldad|pantalla de soldad/],
  ['auditiva', /protector(es)? auditiv|proteccion auditiva|tapones? (auditiv|para (los )?oidos|de oido|de espuma)|orejeras|cascos? antirruido/],
  ['cabeza', /cascos? (de )?(seguridad|proteccion|obra|industrial|bomberos?|forestal|rescate|electricista|trabajo)/],
  ['manos', /guantes? (de )?(trabajo|proteccion|seguridad|nitrilo|anticorte|latex|vinilo|desechable|mecanic|quimic|termic|dielectric|soldad)/],
  ['deteccion', /detector(es)? (portatil(es)? )?(de )?gas|explosimetro|medidor(es)? de gas|multigas|monitor(es)? (portatil(es)? )?de gas|deteccion (portatil )?de gases/],
  ['soldadura', /cortinas? (de |para )?soldad|mamparas? (de |para )?soldad/],
  ['servicios', /(revision|mantenimiento|reparacion|verificacion)[^.]{0,60}(equipos? (autonomos? )?de respiracion|\beras?\b|mascaras|detectores de gas|explosimetros)|ensayos? de ajuste|fit ?test/],
  // Catalán (PSCP y plataformas catalanas), gallego y euskera. Lo que se escribe igual que en
  // castellano («mascarillas», «protectores auditivos», «máscaras completas») ya entra arriba.
  ['respiratoria', /mascaret(a|es)\b|mascares? (completes?|facials?|antigas|de gas|de proteccio|panoramiques?)|proteccio respiratoria|equips? (autonoms? )?de respiracio|respiracio autonoma|filtres? (per a (les )?mascar|abek|antigas|de proteccio respir)|equips? filtrants?|maskar(a|ak|ill)|arnas(keta|bide)[- ]?babes|arnasketa[- ]?ekipo/],
  ['ocular', /ulleres (de |per a )?(proteccio|seguretat|protectores|panoramiques)|pantalles? (facials?|de proteccio|protectores)|protectors? (oculars?|facials?)|lentes (de )?(proteccion|seguridade)|(babes|segurtasun)[- ]?betaurreko|betaurreko(ak)? (babes|segurtasun)/],
  ['auditiva', /protectors? auditius?|proteccio auditiva|taps? (auditius?|per a (les )?orelles|d'escuma)|tapons? auditiv|entzumen[- ]?babes|belarri[- ]?babes/],
  ['cabeza', /cascs? (de )?(seguretat|proteccio|obra|industrials?|bombers|forestals?|rescat|electricist|treball)|cascos? (de )?(seguridade|traballo)|(segurtasun|babes)[- ]?kasko|kasko(ak)? (segurtasun|babes)/],
  ['manos', /guants? (de )?(treball|proteccio|seguretat|nitril|anticort|latex|vinil|d'un sol us|mecanic|quimic|termic|dielectric|soldad)|luvas? (de )?(traballo|proteccion|seguridade|nitrilo|anticorte|latex|vinilo|desbotables?|un so uso)|eskularru/],
  ['deteccion', /detectors? (portatils? )?(de )?gas|explosimetres?|mesuradors? de gas|monitors? (portatils? )?de gas|deteccio (portatil )?de gasos|gas[- ]?detektagailu/],
  ['soldadura', /cortines? (de |per a )?soldad|mampares? (de |per a )?soldad/],
  ['servicios', /(revisio|manteniment|reparacio|verificacio)[^.]{0,60}(equips? (autonoms? )?de respiracio|\beras?\b|mascares|detectors de gas|explosimetres)|assaigs? d'ajust/],
];
const RE_EPI_GENERICO = new RegExp([
  "\\bepi'?s?\\b", 'equipos? de proteccion individual', 'equipamiento de proteccion individual',
  '(material|elementos|prendas) de proteccion individual', 'proteccion individual',
  // Catalán, gallego y euskera (BBE = banakako babes-ekipamendua)
  'equips? de proteccio individual', 'proteccio individual', 'equipos? de proteccion persoal',
  'banakako babes', 'norbera babesteko', '\\bbbe\\b',
  // Otros idiomas (TED): DPI (it), PPE (en), EPI (fr/pt), PSA (de), PBM (nl)
  '\\bdpi\\b', '\\bppe\\b', 'personal protective equipment', 'equipements? de protection individuelle',
  'dispositivi di protezione individuale', 'equipamentos? de protecao individual',
  'personliche schutzausrustung', 'persoonlijke beschermingsmiddelen',
].join('|'));

export function sinTildes(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Productos que NO vendemos pero que arrastran palabras nuestras («compresor de carga de
// botellas de aire respirable»): se quitan del texto antes de buscar familias.
const NO_NUESTRO = /compresor(es)?\b[^,.;()]*/g;

/** Familias detectadas por palabras en el texto (título + descripción). */
export function familiasPorTexto(texto) {
  const t = sinTildes(texto).replace(NO_NUESTRO, ' ');
  const fam = new Set();
  for (const [f, re] of PALABRAS) if (re.test(t)) fam.add(f);
  const generico = RE_EPI_GENERICO.test(t);
  return { familias: fam, generico };
}

/**
 * Nota de encaje 0–100 (spec §5). Devuelve {encaje, nivel, motivos, familias, esEpi}.
 * esEpi = false → la licitación no se guarda.
 */
export function puntuar({ cpv = [], titulo = '', descripcion = '', esPrevio = false, plazo = null, ahora = new Date() }) {
  const motivos = [];
  const famCpv = new Set(cpv.map((c) => CPV_FAMILIA[String(c).slice(0, 8)]).filter(Boolean));
  const { familias: famTitulo, generico: genTitulo } = familiasPorTexto(titulo);
  const { familias: famDesc, generico: genDesc } = familiasPorTexto(descripcion);
  const famTexto = new Set([...famTitulo, ...famDesc]);

  const esEpi = famCpv.size > 0 || famTexto.size > 0 || genTitulo || genDesc;
  if (!esEpi) return { esEpi: false, encaje: 0, nivel: 'baja', motivos, familias: [] };

  // Solo calzado/ropa y nada en el texto que vendamos: no se guarda.
  const soloNv = famCpv.size > 0 && [...famCpv].every((f) => f === 'nv') && !famTexto.size && !genTitulo && !genDesc;
  if (soloNv) return { esEpi: false, encaje: 0, nivel: 'baja', motivos, familias: [] };

  let p = 0;
  const cpvVende = [...famCpv].filter((f) => FAMILIAS_SIBOL.has(f));
  if (cpvVende.length) { p += 45; motivos.push('CPV de familia SIBOL: ' + cpvVende.join(', ')); }
  else if (famCpv.has('epi')) { p += 25; motivos.push('CPV de EPI genérico'); }
  else if (famCpv.has('amplio')) { p += 15; motivos.push('CPV de equipo de seguridad (amplio)'); }
  else if (famCpv.has('nv')) { p += 5; motivos.push('CPV de calzado/ropa (no lo vendemos)'); }

  // Licitaciones «cajón de sastre» (talleres, hospitales…): el EPI es una línea entre muchas.
  const nCpv = new Set(cpv).size;
  const nEpi = cpv.filter((c) => CPV_FAMILIA[String(c).slice(0, 8)]).length;
  if (nCpv >= 6 && nEpi / nCpv < 0.25 && !famTitulo.size && !genTitulo) { p -= 20; motivos.push(`EPI es una parte pequeña (${nEpi} de ${nCpv} CPV)`); }
  if (cpv.some((c) => /^331/.test(c)) && !famTitulo.size && !genTitulo) { p -= 15; motivos.push('Contexto sanitario (equipos médicos)'); }

  // Solo habla de un compresor (o similar que no vendemos): fuera aunque el CPV sea de ERA
  if (NO_NUESTRO.test(sinTildes(titulo)) && !famTitulo.size && !genTitulo) { p -= 40; motivos.push('Compresor de aire: no lo vendemos'); }
  NO_NUESTRO.lastIndex = 0;
  const tituloVende = [...famTitulo].filter((f) => FAMILIAS_SIBOL.has(f));
  if (tituloVende.length) { p += 30; motivos.push('El título nombra producto SIBOL: ' + tituloVende.join(', ')); }
  else if (genTitulo) { p += 25; motivos.push('El título habla de EPI'); }
  else if (famDesc.size || genDesc) { p += 10; motivos.push('La descripción menciona EPI'); }

  if (esPrevio) { p += 10; motivos.push('Anuncio previo: llegamos antes'); }

  if (plazo) {
    const dias = (new Date(plazo) - ahora) / 86400000;
    if (dias >= 10) { p += 10; motivos.push(`Quedan ${Math.floor(dias)} días`); }
    else if (dias >= 0 && dias < 3) { p -= 20; motivos.push('Quedan menos de 3 días'); }
  }


  const encaje = Math.max(0, Math.min(100, p));
  const nivel = encaje >= 60 ? 'alta' : encaje >= 35 ? 'media' : 'baja';
  const familias = [...new Set([...famCpv, ...famTexto])].filter((f) => f !== 'nv' && f !== 'amplio');
  if (!familias.length) familias.push('epi');
  return { esEpi: true, encaje, nivel, motivos, familias };
}

// ── 1b. Lotes y señales rápidas (spec §6c-6d) ───────────────────────────────
const MODO_LOTES = { '1': 'uno', '2': 'todos', '3': 'varios' };

/** Encaje de cada lote, cómo se puede ofertar y etiquetas para decidir en un vistazo. */
export function analizar(fila, ahora = new Date()) {
  const d = fila.datos || {};
  const lotes = (d.lotes || []).map((l) => {
    const n = puntuar({ cpv: (l.cpv && l.cpv.length) ? l.cpv : fila.cpv, titulo: l.nombre || '', plazo: fila.plazo_presentacion, ahora });
    return { ...l, encaje: n.esEpi ? n.encaje : 0, nivel: n.esEpi ? n.nivel : 'baja', familias: n.esEpi ? n.familias : [] };
  });
  const nLotes = lotes.length;
  let modo = 'unico';
  if (nLotes > 1) modo = MODO_LOTES[d.presentacion_lotes] || 'varios';
  const afines = lotes.filter((l) => l.nivel !== 'baja');
  let abordable = null;
  if (modo === 'unico' || modo === 'todos') abordable = ['alta', 'media'].includes(fila.encaje_nivel) ? fila.presupuesto_sin_iva : 0;
  else abordable = afines.reduce((s, l) => s + (l.importe || 0), 0) || null;

  const senales = [];
  if (modo === 'unico') senales.push('Lote único');
  else if (modo === 'todos') senales.push(`${nLotes} lotes: hay que ir a todos`);
  else senales.push(`Por lotes (${nLotes})` + (modo === 'uno' ? ': solo a uno' : ''));
  if (d.max_lotes_oferta && nLotes > 1 && d.max_lotes_oferta < nLotes) senales.push(`Máx. ${d.max_lotes_oferta} lotes por empresa`);
  if (nLotes > 1 && afines.length) senales.push(`${afines.length} de ${nLotes} lotes nos encajan`);

  const crit = d.criterios || [];
  if (crit.length) {
    const txt = (c) => sinTildes(`${c.criterio || ''} ${c.nota || ''}`);
    const precio = crit.filter((c) => /precio|\bpreu\b|economic|oferta econ/.test(txt(c))).reduce((s, c) => s + (c.peso || 0), 0);
    const juicio = crit.filter((c) => c.tipo === 'juicio de valor').reduce((s, c) => s + (c.peso || 0), 0);
    const total = crit.reduce((s, c) => s + (c.peso || 0), 0) || 100;
    if (precio && precio / total >= 0.99) senales.push('Solo precio');
    else if (precio) senales.push(`Precio ${Math.round(100 * precio / total)} %`);
    if (juicio) senales.push(`Juicio de valor ${Math.round(100 * juicio / total)} %`);
    if (crit.some((c) => /plazo de entrega|reduccion del plazo|tiempo de entrega|termini de lliurament/.test(txt(c)))) senales.push('Puntúa la rapidez de entrega');
    if (crit.some((c) => /muestra|\bmostres?\b/.test(txt(c)))) senales.push('Muestras');
  }
  if (/simplificado/i.test(fila.procedimiento || '')) senales.push('Simplificado: exige ROLECE');
  if (d.sobre_umbral) senales.push('Sobre umbral UE');
  const def = (d.garantias || []).find((g) => g.tipo === 'definitiva' && g.porcentaje);
  if (def) senales.push(`Garantía definitiva ${def.porcentaje} %`);

  return { lotes_modo: modo, n_lotes: nLotes, importe_abordable: abordable, senales, datos: { ...d, lotes } };
}

// ── 2. Utilidades ──────────────────────────────────────────────────────────
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function desescapar(s) {
  if (s == null) return null;
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTIDADES[e])
    .replace(/\r/g, '')
    .trim();
}
function uno(xml, re) { const m = re.exec(xml); return m ? desescapar(m[1]) : null; }
function todos(xml, re) { const out = []; let m; const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); while ((m = r.exec(xml))) out.push(desescapar(m[1])); return out; }
function bloques(xml, etiqueta) {
  // <etiqueta ...> ... </etiqueta> sin anidamiento del mismo nombre.
  const re = new RegExp(`<${etiqueta}[ >][\\s\\S]*?</${etiqueta}>`, 'g');
  return xml.match(re) || [];
}
function quitarBloques(xml, etiqueta) {
  return xml.replace(new RegExp(`<${etiqueta}[ >][\\s\\S]*?</${etiqueta}>`, 'g'), '');
}
function num(s) { if (s == null || s === '') return null; const n = Number(String(s).replace(',', '.')); return Number.isFinite(n) ? n : null; }

/** Hora local de Madrid (fecha 'YYYY-MM-DD' + 'HH:MM:SS') → ISO con su desfase real. */
export function horaMadridAISO(fecha, hora) {
  if (!fecha) return null;
  const f = String(fecha).slice(0, 10);
  const h = (hora && /^\d{2}:\d{2}/.test(hora)) ? String(hora).slice(0, 8).padEnd(8, ':00').slice(0, 8) : '23:59:00';
  const comoUTC = new Date(`${f}T${h}Z`);
  if (Number.isNaN(comoUTC.getTime())) return null;
  // ¿Qué hora marca Madrid en ese instante UTC? La diferencia es el desfase.
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(comoUTC).reduce((a, p) => (a[p.type] = p.value, a), {});
  const madridComoUTC = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour % 24, +partes.minute, +partes.second);
  const desfase = madridComoUTC - comoUTC.getTime();
  return new Date(comoUTC.getTime() - desfase).toISOString();
}

// NUTS 2021 de España → provincia / comunidad (las plataformas autonómicas a veces
// solo traen el código NUTS, sin nombre de provincia).
const NUTS_ES = {
  ES111: 'A Coruña', ES112: 'Lugo', ES113: 'Ourense', ES114: 'Pontevedra', ES120: 'Asturias', ES130: 'Cantabria',
  ES211: 'Araba/Álava', ES212: 'Gipuzkoa', ES213: 'Bizkaia', ES220: 'Navarra', ES230: 'La Rioja',
  ES241: 'Huesca', ES242: 'Teruel', ES243: 'Zaragoza', ES300: 'Madrid',
  ES411: 'Ávila', ES412: 'Burgos', ES413: 'León', ES414: 'Palencia', ES415: 'Salamanca', ES416: 'Segovia',
  ES417: 'Soria', ES418: 'Valladolid', ES419: 'Zamora', ES421: 'Albacete', ES422: 'Ciudad Real', ES423: 'Cuenca',
  ES424: 'Guadalajara', ES425: 'Toledo', ES431: 'Badajoz', ES432: 'Cáceres',
  ES511: 'Barcelona', ES512: 'Girona', ES513: 'Lleida', ES514: 'Tarragona',
  ES521: 'Alicante', ES522: 'Castellón', ES523: 'Valencia', ES531: 'Eivissa y Formentera', ES532: 'Mallorca', ES533: 'Menorca',
  ES611: 'Almería', ES612: 'Cádiz', ES613: 'Córdoba', ES614: 'Granada', ES615: 'Huelva', ES616: 'Jaén', ES617: 'Málaga', ES618: 'Sevilla',
  ES620: 'Murcia', ES630: 'Ceuta', ES640: 'Melilla',
  ES703: 'El Hierro', ES704: 'Fuerteventura', ES705: 'Gran Canaria', ES706: 'La Gomera', ES707: 'La Palma', ES708: 'Lanzarote', ES709: 'Tenerife',
  ES11: 'Galicia', ES12: 'Asturias', ES13: 'Cantabria', ES21: 'País Vasco', ES22: 'Navarra', ES23: 'La Rioja', ES24: 'Aragón',
  ES30: 'Madrid', ES41: 'Castilla y León', ES42: 'Castilla-La Mancha', ES43: 'Extremadura', ES51: 'Cataluña',
  ES52: 'Comunitat Valenciana', ES53: 'Illes Balears', ES61: 'Andalucía', ES62: 'Murcia', ES70: 'Canarias',
};
export function provinciaPorNuts(nuts) {
  const n = String(nuts || '').toUpperCase();
  return NUTS_ES[n.slice(0, 5)] || NUTS_ES[n.slice(0, 4)] || null;
}

function sumarMeses(fechaISO, meses) {
  if (!fechaISO || meses == null) return null;
  const d = new Date(String(fechaISO).slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  const enteros = Math.floor(meses);
  d.setUTCMonth(d.getUTCMonth() + enteros);
  d.setUTCDate(d.getUTCDate() + Math.round((meses - enteros) * 30));
  return d.toISOString().slice(0, 10);
}

function duracionEnMeses(valor, unidad) {
  const v = num(valor);
  if (v == null) return null;
  const u = String(unidad || '').toUpperCase();
  if (u === 'ANN' || u === 'YEAR') return v * 12;
  if (u === 'DAY') return Math.round((v / 30) * 10) / 10;
  if (u === 'WEEK') return Math.round((v / 4.345) * 10) / 10;
  return v; // MON / MONTH
}

// ── 3. PLACSP (CODICE) ─────────────────────────────────────────────────────
const TIPO_CONTRATO = { '1': 'suministro', '2': 'servicio', '3': 'obra', '21': 'gestion_servicio', '31': 'concesion_obra', '7': 'administrativo_especial', '8': 'privado', '50': 'patrimonial', '999': 'otro' };
const PROCEDIMIENTO = { '1': 'Abierto', '2': 'Restringido', '3': 'Negociado con publicidad', '4': 'Negociado sin publicidad', '5': 'Diálogo competitivo', '6': 'Concurso de proyectos', '7': 'Asociación para la innovación', '8': 'Basado en acuerdo marco', '9': 'Abierto simplificado', '10': 'Licitación con negociación', '100': 'Normas internas', '999': 'Otros' };
const ESTADO = { PRE: 'previo', PUB: 'en_plazo', EV: 'evaluacion', ADJ: 'adjudicada', RES: 'resuelta', ANUL: 'anulada' };
const GARANTIA = { '1': 'provisional', '2': 'definitiva', '3': 'complementaria' };
const CRITERIO = { OBJ: 'fórmula', SUBJ: 'juicio de valor' };

export function trocearFeed(xml) {
  const entradas = xml.split('<entry>').slice(1).map((e) => '<entry>' + e.split('</entry>')[0] + '</entry>');
  const siguiente = uno(xml, /<link[^>]*href="([^"]+)"[^>]*rel="next"/) || uno(xml, /<link[^>]*rel="next"[^>]*href="([^"]+)"/);
  return { entradas, siguiente };
}

/** Lo mínimo para decidir rápido si una entrada interesa (sin leerla entera). */
export function vistazoPlacsp(e) {
  return {
    actualizado: uno(e, /<updated>([^<]+)<\/updated>/),
    titulo: uno(e, /<title>([\s\S]*?)<\/title>/) || '',
    cpv: todos(e, /<cbc:ItemClassificationCode[^>]*>(\d{8})/g),
    tipo: uno(e, /<cac:ProcurementProject>[\s\S]*?<cbc:TypeCode[^>]*>([^<]+)</),
  };
}

/** Lee una entrada CODICE completa y devuelve la fila para lc_licitaciones (o null si no es EPI). */
export function leerPlacsp(e, fuente, ahora = new Date()) {
  const v = vistazoPlacsp(e);
  const tipo = TIPO_CONTRATO[v.tipo] || 'otro';
  if (tipo === 'obra' || tipo === 'concesion_obra') return null;

  const sinLotes = quitarBloques(quitarBloques(e, 'cac:ProcurementProjectLot'), 'cac:TenderResult');
  const proyecto = (sinLotes.match(/<cac:ProcurementProject>[\s\S]*?<\/cac:ProcurementProject>/) || [''])[0];
  const descripcion = uno(proyecto, /<cbc:Description>([\s\S]*?)<\/cbc:Description>/);

  const estadoFuente = uno(e, /<cbc-place-ext:ContractFolderStatusCode[^>]*>([^<]+)</);
  const avisos = todos(e, /<cbc-place-ext:NoticeTypeCode[^>]*>([^<]+)</g);
  const esPrevio = estadoFuente === 'PRE' || (avisos.some((a) => a.startsWith('DOC_PIN')) && !avisos.includes('DOC_CN'));

  const proceso = (e.match(/<cac:TenderingProcess>[\s\S]*?<\/cac:TenderingProcess>/) || [''])[0];
  const plazoBloque = (proceso.match(/<cac:TenderSubmissionDeadlinePeriod>[\s\S]*?<\/cac:TenderSubmissionDeadlinePeriod>/) || [''])[0];
  const plazo = horaMadridAISO(uno(plazoBloque, /<cbc:EndDate>([^<]+)/), uno(plazoBloque, /<cbc:EndTime>([^<]+)/));

  const nota = puntuar({ cpv: v.cpv, titulo: v.titulo, descripcion, esPrevio, plazo, ahora });
  if (!nota.esEpi) return null;

  // Órgano y lugar
  const parte = (e.match(/<cac-place-ext:LocatedContractingParty>[\s\S]*?<\/cac:Party>/) || [''])[0];
  const organo = uno(parte, /<cac:PartyName>\s*<cbc:Name>([\s\S]*?)<\/cbc:Name>/);
  const lugar = (proyecto.match(/<cac:RealizedLocation>[\s\S]*?<\/cac:RealizedLocation>/) || [''])[0];

  // Dinero y duración (nivel expediente)
  const presupuesto = num(uno(proyecto, /<cbc:TaxExclusiveAmount[^>]*>([^<]+)/));
  const valorEstimado = num(uno(proyecto, /<cbc:EstimatedOverallContractAmount[^>]*>([^<]+)/));
  const periodo = (proyecto.match(/<cac:PlannedPeriod>[\s\S]*?<\/cac:PlannedPeriod>/) || [''])[0];
  const durMed = /<cbc:DurationMeasure unitCode="([^"]+)">([^<]+)</.exec(periodo);
  const duracion = durMed ? duracionEnMeses(durMed[2], durMed[1]) : null;
  const finPeriodo = uno(periodo, /<cbc:EndDate>([^<]+)/);
  const inicioPeriodo = uno(periodo, /<cbc:StartDate>([^<]+)/);

  // Lotes
  const lotes = bloques(e, 'cac:ProcurementProjectLot').map((l) => ({
    id: uno(l, /<cbc:ID[^>]*>([^<]+)/),
    nombre: uno(l, /<cbc:Name>([\s\S]*?)<\/cbc:Name>/),
    importe: num(uno(l, /<cbc:TaxExclusiveAmount[^>]*>([^<]+)/)),
    cpv: todos(l, /<cbc:ItemClassificationCode[^>]*>(\d{8})/g),
  }));

  // Adjudicaciones
  const adjudicaciones = bloques(e, 'cac:TenderResult').map((r) => ({
    lote: uno(r, /<cac:AwardedTenderedProject>[\s\S]*?<cbc:ProcurementProjectLotID>([^<]+)/),
    resultado: uno(r, /<cbc:ResultCode[^>]*>([^<]+)/),
    fecha: uno(r, /<cbc:AwardDate>([^<]+)/),
    ofertas: num(uno(r, /<cbc:ReceivedTenderQuantity>([^<]+)/)),
    ganador: uno(r, /<cac:WinningParty>[\s\S]*?<cbc:Name>([\s\S]*?)<\/cbc:Name>/),
    ganador_nif: uno(r, /<cac:WinningParty>[\s\S]*?<cbc:ID[^>]*>([^<]+)/),
    importe: num(uno(r, /<cac:LegalMonetaryTotal>[\s\S]*?<cbc:TaxExclusiveAmount[^>]*>([^<]+)/)),
    inicio: uno(r, /<cac:Contract>[\s\S]*?<cbc:IssueDate>([^<]+)/),
  })).filter((a) => a.ganador || a.fecha);

  // Condiciones (TenderingTerms)
  const terminos = (e.match(/<cac:TenderingTerms>[\s\S]*?<\/cac:TenderingTerms>/) || [''])[0];
  const garantias = bloques(terminos, 'cac:RequiredFinancialGuarantee').map((g) => ({
    tipo: GARANTIA[uno(g, /<cbc:GuaranteeTypeCode[^>]*>([^<]+)/)] || uno(g, /<cbc:GuaranteeTypeCode[^>]*>([^<]+)/),
    porcentaje: num(uno(g, /<cbc:AmountRate>([^<]+)/)),
    importe: num(uno(g, /<cbc:LiabilityAmount[^>]*>([^<]+)/)),
  }));
  const solvenciaTecnica = bloques(terminos, 'cac:TechnicalEvaluationCriteria').map((c) => uno(c, /<cbc:Description>([\s\S]*?)<\/cbc:Description>/)).filter(Boolean);
  const solvenciaEconomica = bloques(terminos, 'cac:FinancialEvaluationCriteria').map((c) => uno(c, /<cbc:Description>([\s\S]*?)<\/cbc:Description>/)).filter(Boolean);
  const requisitos = bloques(terminos, 'cac:SpecificTendererRequirement').map((c) => uno(c, /<cbc:Description>([\s\S]*?)<\/cbc:Description>/)).filter(Boolean);
  const criterios = bloques(terminos, 'cac:AwardingCriteria').map((c) => ({
    criterio: uno(c, /<cbc:Description>([\s\S]*?)<\/cbc:Description>/),
    tipo: CRITERIO[uno(c, /<cbc:AwardingCriteriaTypeCode[^>]*>([^<]+)/)] || null,
    peso: num(uno(c, /<cbc:WeightNumeric>([^<]+)/)),
    nota: uno(c, /<cbc:Note>([\s\S]*?)<\/cbc:Note>/),
  }));
  const condiciones = bloques(terminos, 'cac:ContractExecutionRequirement').map((c) => ({
    nombre: uno(c, /<cbc:Name>([\s\S]*?)<\/cbc:Name>/),
    descripcion: uno(c, /<cbc:Description>([\s\S]*?)<\/cbc:Description>/),
  }));
  const subcontratacion = uno(terminos, /<cac:AllowedSubcontractTerms>[\s\S]*?<cbc:Description>([\s\S]*?)<\/cbc:Description>/);

  // Documentos
  const documentos = [];
  for (const [etq, tipoDoc] of [['cac:LegalDocumentReference', 'PCAP'], ['cac:TechnicalDocumentReference', 'PPT'], ['cac:AdditionalDocumentReference', 'Anexo']]) {
    for (const d of bloques(e, etq)) {
      const url = uno(d, /<cbc:URI>([^<]+)/);
      if (url) documentos.push({ tipo: tipoDoc, nombre: uno(d, /<cbc:ID>([\s\S]*?)<\/cbc:ID>/), url });
    }
  }

  // Fecha de publicación: primer anuncio de licitación (o previo)
  const pubs = todos(e, /<cac-place-ext:AdditionalPublicationDocumentReference>\s*<cbc:IssueDate>([^<]+)/g).sort();

  // Radar de renovaciones: cuándo vence lo adjudicado
  const adjFecha = adjudicaciones.map((a) => a.inicio || a.fecha).filter(Boolean).sort()[0] || null;
  let vence = null;
  if (['ADJ', 'RES'].includes(estadoFuente)) {
    vence = finPeriodo || sumarMeses(inicioPeriodo || adjFecha, duracion);
  }

  const idNum = uno(e, /<id>[^<]*?(\d+)<\/id>/);
  const url = uno(e, /<link href="([^"]+)"/);
  return conAnalisis({
    // Lo catalán ya entró horas antes por la PSCP: misma fila (pscp:<expediente>), no una copia.
    id: idPscpDeUrl(url) || `${fuente}:${idNum}`,
    fuente,
    expediente: uno(e, /<cbc:ContractFolderID>([\s\S]*?)<\/cbc:ContractFolderID>/),
    titulo: v.titulo,
    descripcion: descripcion && descripcion !== v.titulo ? descripcion : null,
    organo,
    organo_nif: uno(parte, /<cbc:ID schemeName="NIF">([^<]+)/),
    contacto: {
      email: uno(parte, /<cbc:ElectronicMail>([^<]+)/),
      telefono: uno(parte, /<cbc:Telephone>([^<]+)/),
      web: uno(parte, /<cbc:WebsiteURI>([^<]+)/),
      perfil: uno(e, /<cbc:BuyerProfileURIID>([^<]+)/),
    },
    pais: 'ES',
    provincia: uno(lugar, /<cbc:CountrySubentity>([^<]+)/) || provinciaPorNuts(uno(lugar, /<cbc:CountrySubentityCode[^>]*>([^<]+)/)) || uno(parte, /<cbc:CityName>([^<]+)/),
    nuts: uno(lugar, /<cbc:CountrySubentityCode[^>]*>([^<]+)/),
    tipo_contrato: tipo,
    procedimiento: PROCEDIMIENTO[uno(proceso, /<cbc:ProcedureCode[^>]*>([^<]+)/)] || null,
    estado: ESTADO[estadoFuente] || 'otro',
    estado_fuente: estadoFuente,
    es_previo: esPrevio,
    presupuesto_sin_iva: presupuesto,
    valor_estimado: valorEstimado,
    moneda: 'EUR',
    cpv: [...new Set(v.cpv)],
    familias: nota.familias,
    encaje: nota.encaje,
    encaje_nivel: nota.nivel,
    encaje_motivos: nota.motivos,
    plazo_presentacion: plazo,
    duracion_meses: duracion,
    fecha_publicacion: pubs[0] || null,
    actualizado_fuente: v.actualizado,
    url,
    documentos,
    datos: {
      lotes, adjudicaciones, garantias, criterios, condiciones, requisitos, subcontratacion,
      solvencia_tecnica: solvenciaTecnica, solvencia_economica: solvenciaEconomica,
      avisos: [...new Set(avisos)],
      // Lotes: cómo se puede ofertar (1 = a un solo lote, 2 = a todos, 3 = a uno o varios)
      presentacion_lotes: uno(proceso, /<cbc:PartPresentationCode[^>]*>([^<]+)/),
      max_lotes_oferta: num(uno(proceso, /<cbc:MaximumLotPresentationQuantity>([^<]+)/)),
      max_lotes_adjudicables: num(uno(proceso, /<cbc:MaximumTendererAwardedLotsQuantity>([^<]+)/)),
      sobre_umbral: uno(proceso, /<cbc:OverThresholdIndicator>([^<]+)/) === 'true',
      presentacion_electronica: uno(proceso, /<cbc:SubmissionMethodCode[^>]*>([^<]+)/) === '1',
    },
    adjudicatario: [...new Set(adjudicaciones.map((a) => a.ganador).filter(Boolean))].join(' · ') || null,
    importe_adjudicacion: adjudicaciones.reduce((s, a) => s + (a.importe || 0), 0) || null,
    fecha_adjudicacion: adjFecha ? String(adjFecha).slice(0, 10) : null,
    vence_estimado: vence ? String(vence).slice(0, 10) : null,
    resumen_estado: debeResumirse(nota.nivel, ESTADO[estadoFuente], documentos.length) ,
  }, ahora);
}

function conAnalisis(fila, ahora) { return { ...fila, ...analizar(fila, ahora) }; }

export function debeResumirse(nivel, estado, nDocs) {
  if (!['alta', 'media'].includes(nivel)) return 'no_aplica';
  if (!['previo', 'en_plazo'].includes(estado)) return 'no_aplica';
  return nDocs > 0 ? 'pendiente' : 'sin_pliegos';
}

// ── 4. TED (API v3) ────────────────────────────────────────────────────────
export const TED_CAMPOS = [
  'publication-number', 'notice-title', 'title-proc', 'description-proc', 'buyer-country', 'buyer-name',
  'publication-date', 'deadline-receipt-tender-date-lot', 'notice-type', 'classification-cpv',
  'estimated-value-proc', 'estimated-value-cur-proc', 'document-url-lot', 'procedure-type',
  'contract-nature-main-proc', 'organisation-name-tenderer', 'contract-conclusion-date',
  'duration-period-value-lot', 'duration-period-unit-lot', 'place-of-performance',
  'lots-max-allowed-proc', 'lots-max-awarded-proc', 'lots-all-required-proc',
  'identifier-lot', 'title-lot', 'estimated-value-lot',
];

const ISO3_A_2 = { AUT: 'AT', BEL: 'BE', BGR: 'BG', HRV: 'HR', CYP: 'CY', CZE: 'CZ', DNK: 'DK', EST: 'EE', FIN: 'FI', FRA: 'FR', DEU: 'DE', GRC: 'GR', HUN: 'HU', IRL: 'IE', ITA: 'IT', LVA: 'LV', LTU: 'LT', LUX: 'LU', MLT: 'MT', NLD: 'NL', POL: 'PL', PRT: 'PT', ROU: 'RO', SVK: 'SK', SVN: 'SI', ESP: 'ES', SWE: 'SE', NOR: 'NO', ISL: 'IS', LIE: 'LI', CHE: 'CH', GBR: 'GB', MKD: 'MK', SRB: 'RS', MNE: 'ME', ALB: 'AL', BIH: 'BA', MDA: 'MD', UKR: 'UA', GEO: 'GE', ARM: 'AM', AZE: 'AZ', TUR: 'TR' };
export const PAISES = { AT: 'Austria', BE: 'Bélgica', BG: 'Bulgaria', HR: 'Croacia', CY: 'Chipre', CZ: 'Chequia', DK: 'Dinamarca', EE: 'Estonia', FI: 'Finlandia', FR: 'Francia', DE: 'Alemania', GR: 'Grecia', HU: 'Hungría', IE: 'Irlanda', IT: 'Italia', LV: 'Letonia', LT: 'Lituania', LU: 'Luxemburgo', MT: 'Malta', NL: 'Países Bajos', PL: 'Polonia', PT: 'Portugal', RO: 'Rumanía', SK: 'Eslovaquia', SI: 'Eslovenia', ES: 'España', SE: 'Suecia', NO: 'Noruega', IS: 'Islandia', LI: 'Liechtenstein', CH: 'Suiza', GB: 'Reino Unido' };

function primeraLengua(obj, preferidas = ['spa', 'eng', 'fra', 'ita', 'por']) {
  if (!obj) return null;
  if (typeof obj === 'string') return obj;
  for (const l of preferidas) if (obj[l]) return Array.isArray(obj[l]) ? obj[l][0] : obj[l];
  const v = Object.values(obj)[0];
  return Array.isArray(v) ? v[0] : v ?? null;
}
function fechaTed(s) { return s ? String(s).slice(0, 10) : null; }

export function leerTed(n, ahora = new Date()) {
  const tipo = String(n['notice-type'] || '');
  const cpv = [...new Set(n['classification-cpv'] || [])];
  const tituloProc = primeraLengua(n['title-proc']);
  const tituloAviso = primeraLengua(n['notice-title']); // «País – CPV – título» en español
  const titulo = tituloProc || tituloAviso || n['publication-number'];
  const descripcion = primeraLengua(n['description-proc']);
  const esPrevio = tipo.startsWith('pin');
  const plazos = (n['deadline-receipt-tender-date-lot'] || []).map(fechaTed).filter(Boolean).sort();
  const plazo = plazos[0] ? horaMadridAISO(plazos[0], '23:59:00') : null;

  const nota = puntuar({ cpv, titulo: `${tituloAviso || ''} ${tituloProc || ''}`, descripcion, esPrevio, plazo, ahora });
  if (!nota.esEpi) return null;

  let estado = 'otro';
  if (esPrevio) estado = 'previo';
  else if (tipo.startsWith('cn')) estado = plazo && new Date(plazo) < ahora ? 'evaluacion' : 'en_plazo';
  else if (tipo.startsWith('can')) estado = 'adjudicada';

  const pais3 = (n['buyer-country'] || [])[0];
  const pais = ISO3_A_2[pais3] || pais3 || null;
  const ganadores = Object.values(n['organisation-name-tenderer'] || {}).flat();
  const firma = (n['contract-conclusion-date'] || []).map(fechaTed).filter(Boolean).sort()[0] || null;
  const durVal = (n['duration-period-value-lot'] || [])[0];
  const durUni = (n['duration-period-unit-lot'] || [])[0];
  const duracion = durVal ? duracionEnMeses(durVal, durUni) : null;
  const docs = [...new Set(n['document-url-lot'] || [])].map((url) => ({ tipo: 'Pliegos (plataforma del país)', nombre: url.replace(/^https?:\/\//, '').slice(0, 60), url }));
  const pub = n['publication-number'];
  const naturaleza = n['contract-nature-main-proc'];

  return conAnalisis({
    id: `ted:${pub}`,
    fuente: 'ted',
    expediente: pub,
    titulo,
    descripcion,
    organo: primeraLengua(n['buyer-name']),
    organo_nif: null,
    contacto: null,
    pais,
    provincia: PAISES[pais] || pais,
    nuts: (n['place-of-performance'] || []).find((x) => /^[A-Z]{2}\d/.test(x)) || null,
    tipo_contrato: naturaleza === 'supplies' ? 'suministro' : naturaleza === 'services' ? 'servicio' : (naturaleza || 'otro'),
    procedimiento: n['procedure-type'] || null,
    estado,
    estado_fuente: tipo,
    es_previo: esPrevio,
    presupuesto_sin_iva: num(n['estimated-value-proc']),
    valor_estimado: num(n['estimated-value-proc']),
    moneda: n['estimated-value-cur-proc'] || 'EUR',
    cpv,
    familias: nota.familias,
    encaje: nota.encaje,
    encaje_nivel: nota.nivel,
    encaje_motivos: nota.motivos,
    plazo_presentacion: plazo,
    duracion_meses: duracion,
    fecha_publicacion: fechaTed(n['publication-date']),
    actualizado_fuente: n['publication-date'] ? new Date(fechaTed(n['publication-date']) + 'T12:00:00Z').toISOString() : null,
    url: `https://ted.europa.eu/es/notice/-/detail/${pub}`,
    documentos: docs,
    datos: {
      titulo_es: tituloAviso, tipo_aviso: tipo,
      lotes: (n['identifier-lot'] || []).map((id, i) => ({
        id, nombre: (Object.values(n['title-lot'] || {})[0] || [])[i] || null,
        importe: num((n['estimated-value-lot'] || [])[i]), cpv: [],
      })),
      presentacion_lotes: n['lots-all-required-proc'] === true || n['lots-all-required-proc'] === 'true' ? '2' : ((n['identifier-lot'] || []).length > 1 ? '3' : null),
      max_lotes_oferta: num(n['lots-max-allowed-proc']),
      max_lotes_adjudicables: num(n['lots-max-awarded-proc']),
    },
    adjudicatario: ganadores.length ? [...new Set(ganadores)].join(' · ') : null,
    importe_adjudicacion: null,
    fecha_adjudicacion: firma,
    vence_estimado: estado === 'adjudicada' ? sumarMeses(firma, duracion) : null,
    // En TED los pliegos están en la plataforma de cada país: el resumen se hace con el
    // anuncio y solo de oficio para encaje Alto (el resto, si se pide desde el panel).
    resumen_estado: nota.nivel === 'alta' ? debeResumirse(nota.nivel, estado, 1) : 'no_aplica',
  }, ahora);
}

export function consultaTed(desdeYYYYMMDD) {
  return `classification-cpv IN (${CPV_EPI.join(' ')}) AND publication-date>=${desdeYYYYMMDD} AND NOT buyer-country=ESP`;
}

// ── 5. Plataforma de Serveis de Contractació Pública de Catalunya (PSCP) ────
// PLACSP solo recibe lo catalán en el feed agregado (una foto diaria a las 3:00); la PSCP lo
// publica al momento en su propia API abierta (la misma que usa su web, sin registro).
// Una fila por EXPEDIENTE (su UUID no cambia entre fases): «pscp:<uuid>». El feed agregado de
// PLACSP trae luego el mismo expediente con un enlace a la PSCP y escribe en esa misma fila.
export const PSCP_API = 'https://contractaciopublica.cat/portal-api';
const PSCP_TIPO = { 393: 'servicio', 394: 'suministro', 396: 'gestion_servicio', 397: 'administrativo_especial', 1000007: 'servicio', 1008217: 'gestion_servicio', 395: 'obra', 398: 'concesion_obra' };
export const PSCP_TIPOS_SIN_OBRA = Object.keys(PSCP_TIPO).filter((k) => !/obra/.test(PSCP_TIPO[k]));
const PSCP_PROCEDIMIENTO = { 401: 'Abierto', 419: 'Abierto simplificado', 1000008: 'Abierto simplificado (abreviado)', 402: 'Restringido', 404: 'Licitación con negociación', 421: 'Negociado sin publicidad', 405: 'Diálogo competitivo', 1000010: 'Concurso de proyectos', 1000011: 'Asociación para la innovación' };
const PSCP_ESTADO = { ANUNCI_PREVI: 'previo', ANUNCI_EN_TERMINI: 'en_plazo', AVALUACIO: 'evaluacion', ADJUDICACIO: 'adjudicada', FORMALITZACIO: 'resuelta', EXECUCIO: 'resuelta', ANULACIO: 'anulada' };
const RE_URL_PSCP = /contractaciopublica\.(?:cat|gencat\.cat)\/[a-z]{2}\/detall-publicacio\/([0-9a-f-]{36})\//i;

export function idPscpDeUrl(url) {
  const m = RE_URL_PSCP.exec(String(url || ''));
  return m ? `pscp:${m[1].toLowerCase()}` : null;
}

/** Listado de la PSCP: anuncios previos y en plazo (sin obras) publicados desde «desde», del más viejo al más nuevo. */
export function urlListaPscp(desdeISO, pagina = 0, tam = 50) {
  const q = new URLSearchParams({
    page: String(pagina), size: String(tam), inclourePublicacionsPlacsp: 'false',
    sortField: 'dataUltimaPublicacio', sortOrder: 'asc',
    dataUltimaPublicacio: '3', intervalIniciUltimaPublicacio: desdeISO,
  });
  for (const f of ['20', '30']) q.append('faseVigent', f);           // 20 anuncio previo · 30 en plazo
  for (const t of PSCP_TIPOS_SIN_OBRA) q.append('tipusContracte', t);
  return `${PSCP_API}/cerca-avancada?${q}`;
}

/** Fecha y hora de la última publicación de un elemento del listado (la que ordena la lista). */
export function ultimaPublicacionPscp(item) {
  return Object.values(item?.fasesVigents || {}).map((f) => f.dataPublicacio).filter(Boolean).sort().pop() || null;
}

function fechaMadrid(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const cpvPscp = (c) => (c?.codi ? String(c.codi).slice(0, 8) : null);
const textoPscp = (x) => (x && typeof x === 'object' ? x.text : x) || null;
function mesesPscp(d) {
  if (!d) return null;
  const m = (num(d.anys) || 0) * 12 + (num(d.mesos) || 0) + Math.round(((num(d.dies) || 0) / 30) * 10) / 10;
  return m || null;
}

/**
 * Ficha de detalle de la PSCP (portal-api/detall-publicacio-expedient/<id>) + su línea del
 * listado (para la fase vigente) → fila para lc_licitaciones, o null si no es EPI.
 */
export function leerPscp(det, item = {}, ahora = new Date()) {
  const d = det?.dades || {};
  const p = d.publicacio || {};
  const basicas = p.dadesBasiquesPublicacio || {};
  const dp = p.dadesPublicacio || {};
  const lotesPscp = p.dadesPublicacioLot || [];
  const tipo = PSCP_TIPO[basicas.tipusContracte?.id] || 'otro';
  if (tipo === 'obra' || tipo === 'concesion_obra') return null;

  const titulo = det.titol || textoPscp(basicas.denominacio) || '';
  const descripcion = textoPscp(basicas.descripcio);
  const cpv = [...new Set([
    cpvPscp(dp.cpvPrincipal), ...(dp.cpvsSecundaris || []).map(cpvPscp),
    ...lotesPscp.flatMap((l) => [cpvPscp(l.cpvPrincipal), ...(l.cpvsSecundaris || []).map(cpvPscp)]),
  ].filter(Boolean))];

  const fases = Object.keys(item.fasesVigents || {});
  const esPrevio = p.fase?.id === 1000039 || (fases.includes('ANUNCI_PREVI') && !fases.includes('ANUNCI_EN_TERMINI'));
  const estado = esPrevio ? 'previo' : (PSCP_ESTADO[fases.find((f) => PSCP_ESTADO[f])] || (p.fase?.id === 1000040 ? 'en_plazo' : 'otro'));
  const plazo = dp.dataTerminiPresentacioOSolicitud || null;

  const nota = puntuar({ cpv, titulo, descripcion, esPrevio, plazo, ahora });
  if (!nota.esEpi) return null;

  const organo = d.organ || {};
  const conLotes = lotesPscp.length > 1 || p.teLots === true;
  const lotes = conLotes ? lotesPscp.map((l) => ({
    id: l.numeroLot != null ? String(l.numeroLot) : null,
    nombre: textoPscp(l.descripcio) || l.titol || null,
    importe: num(l.pressupostLicitacio),
    cpv: [cpvPscp(l.cpvPrincipal), ...(l.cpvsSecundaris || []).map(cpvPscp)].filter(Boolean),
  })) : [];
  const l0 = lotesPscp[0] || {};
  const criterios = (l0.criterisAdjudicacio || []).map((c) => ({
    criterio: [textoPscp(c.criteri), textoPscp(c.observacions)].filter(Boolean).join(': ') || null,
    tipo: /judici de valor/i.test(textoPscp(c.criteri) || '') ? 'juicio de valor' : 'fórmula',
    peso: num(c.ponderacio),
    nota: (c.desglossament || []).map((x) => textoPscp(x.descripcioCriteri)).filter(Boolean).join(' · ') || null,
  }));
  const garantias = [['provisional', 'Provisional'], ['definitiva', 'Definitiva'], ['complementaria', 'Complementaria']]
    .filter(([, k]) => l0['garantia' + k])
    .map(([t, k]) => ({ tipo: t, porcentaje: num(l0['percentatgeGarantia' + k]), importe: num(l0['importGarantia' + k]) }));
  const solvencia = (lista) => (lista || []).map((s) => [textoPscp(s.criteriSolvencia), textoPscp(s.valorMinimExigit)].filter(Boolean).join(' · mínimo ')).filter(Boolean);

  const documentos = [];
  for (const [clave, tipoDoc] of [['plecsDeClausulesAdministratives', 'PCAP'], ['plecsDePrescripcionsTecniques', 'PPT'], ['memoriaJustificativaContracte', 'Anexo'], ['altresDocuments', 'Anexo'], ['documentacio', 'Anexo']]) {
    for (const doc of dp[clave]?.docs || []) {
      if (doc.id && doc.hash) documentos.push({ tipo: tipoDoc, nombre: doc.titol || null, url: `${PSCP_API}/descarrega-document/${doc.id}/${doc.hash}` });
    }
  }

  const fechas = [...(det.navegacioFases || []), ...(det.navegacioEsmenes || [])].map((f) => f.dataPublicacio).filter(Boolean).sort();
  const actualizado = [ultimaPublicacionPscp(item), d.dataPublicacioReal, fechas[fechas.length - 1]].filter(Boolean).sort().pop() || null;
  const nuts = l0.llocExecucio?.codiNuts || dp.llocExecucio?.codiNuts || organo.nuts || null;
  const expedienteId = String(det.expedientId || p.expedientId || '').toLowerCase();

  return conAnalisis({
    id: `pscp:${expedienteId}`,
    fuente: 'pscp',
    expediente: det.codiExpedient || basicas.codiExpedient || null,
    titulo,
    descripcion: descripcion && descripcion !== titulo ? descripcion : null,
    organo: organo.nom || null,
    organo_nif: organo.nif || null,
    contacto: { email: organo.email || null, telefono: organo.telefon || null, web: organo.web || null, perfil: null },
    pais: 'ES',
    provincia: provinciaPorNuts(nuts) || textoPscp(l0.llocExecucio) || null,
    nuts,
    tipo_contrato: tipo,
    procedimiento: PSCP_PROCEDIMIENTO[basicas.procedimentAdjudicacio?.id] || textoPscp(basicas.procedimentAdjudicacio),
    estado,
    estado_fuente: fases.join(',') || textoPscp(p.fase) || null,
    es_previo: esPrevio,
    presupuesto_sin_iva: num(dp.pressupostLicitacio),
    valor_estimado: num(dp.valorEstimatContracte),
    moneda: 'EUR',
    cpv,
    familias: nota.familias,
    encaje: nota.encaje,
    encaje_nivel: nota.nivel,
    encaje_motivos: nota.motivos,
    plazo_presentacion: plazo,
    duracion_meses: mesesPscp(l0.duradaTermini || dp.duradaTermini),
    fecha_publicacion: fechaMadrid(fechas[0] || actualizado),
    actualizado_fuente: actualizado,
    url: `https://contractaciopublica.cat/ca/detall-publicacio/${expedienteId}/${det.publicacioId || item.id || ''}`,
    documentos,
    datos: {
      lotes, criterios, garantias, condiciones: (l0.condicionsExecucio || []).map((c) => ({ nombre: textoPscp(c.tipusCondicioExecucio), descripcion: textoPscp(c.descripcio) })),
      requisitos: [], subcontratacion: null,
      solvencia_tecnica: solvencia(l0.solvenciesTecniques), solvencia_economica: solvencia(l0.solvenciesEconomiques),
      avisos: fases,
      presentacion_lotes: null,
      max_lotes_oferta: num(dp.maximLotsLicitadorPotPresentar),
      max_lotes_adjudicables: num(dp.maximLotsLicitadorSePotAdjudicar),
      sobre_umbral: dp.contracteHarmonitzat === true,
      presentacion_electronica: true,
      fecha_prevista_licitacion: dp.dataPrevistaProcesLicitacio || null,
    },
    adjudicatario: null,
    importe_adjudicacion: null,
    fecha_adjudicacion: null,
    vence_estimado: null,
    resumen_estado: debeResumirse(nota.nivel, estado, documentos.length),
  }, ahora);
}
