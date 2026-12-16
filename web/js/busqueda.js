// Búsqueda aproximada: no hace falta escribir la palabra exacta (6-nov-2026, petición de Xabi).
// Encuentra aunque haya plurales/femeninos («guante» → «guantes»), palabras a medias («mascar»),
// erratas («mascarias», «osakidesa»), sinónimos del sector («gafas» → «protección ocular») y
// apodos de organismos («casa de la moneda» → Fábrica Nacional de Moneda y Timbre).
// Cada palabra pesa según lo rara que es: «moneda» cuenta más que «casa» o «servicio».
// Si no hay nada con todas las palabras, salen los que casan con la mayoría (las más raras pesan más).

export const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const VACIAS = new Set(('de del la el los las y e en para por con a al un una unos unas o u d l s sa sl slu sau sme mp ' +
  'i les els da do dos das das the of and per amb que se su sus lo').split(' '));

/** Raíz sencilla: sin tildes, sin plural y sin vocal final («guantes» → «guant», «gafas» → «gaf»). */
export function raiz(p) {
  let r = sinTildes(p).replace(/[^a-z0-9ñ]/g, '');
  if (r.length > 4 && r.endsWith('ces')) r = r.slice(0, -3) + 'z';
  else if (r.length > 3 && r.endsWith('s')) r = r.slice(0, -1);
  if (r.length > 4 && /[aeo]$/.test(r)) r = r.slice(0, -1);
  return r;
}
export const palabras = (s) => sinTildes(s).split(/[^a-z0-9ñ]+/).filter((p) => p && !VACIAS.has(p));

// Grupos de palabras que significan lo mismo para buscar (se comparan por raíz).
const GRUPOS = [
  'guante manopla',
  'mascarilla respirador autofiltrante respiratoria semimascara',
  'era autonomo respiracion botella',
  'filtro cartucho',
  'gafa ocular antiparra gafas',
  'pantalla facial visera',
  'casco cabeza',
  'tapon auditiva orejera auricular ruido',
  'calzado bota zapato zapatilla',
  'ropa vestuario uniforme prenda vestimenta indumentaria textil',
  'epi proteccion',
  'arnes anticaida altura',
  'detector medidor explosimetro',
  'extintor incendio',
  'desfibrilador dea',
  'botiquin primeros',
  'limpieza higiene',
  'ordenador informatico portatil pc',
  'vehiculo coche automovil furgoneta turismo',
  'combustible gasoleo carburante gasolina',
  'alimento alimentacion comida viveres',
  'medicamento farmaco',
  'mobiliario mueble',
  'papel papeleria',
  'ayuntamiento ayto ajuntament concello udala',
  'diputacion dip',
  'universidad univ',
  'hospital hosp',
  'gobierno gob',
  'ministerio min',
  'consejeria conselleria departamento',
];
const SINONIMOS = new Map();
for (const g of GRUPOS) {
  const rs = [...new Set(g.split(' ').map(raiz))];
  for (const r of rs) SINONIMOS.set(r, [...new Set([...(SINONIMOS.get(r) || []), ...rs.filter((x) => x !== r)])]);
}

// Apodos y siglas de organismos: si la búsqueda los contiene, se busca también el nombre oficial.
const APODOS = [
  ['casa de la moneda', 'fabrica nacional moneda timbre'], ['fnmt', 'fabrica nacional moneda timbre'],
  ['osakidetza', 'servicio vasco salud'], ['sergas', 'conselleria sanidade'], ['servizo galego', 'conselleria sanidade'], ['sas', 'servicio andaluz salud'],
  ['sescam', 'servicio salud castilla mancha'], ['ics', 'institut catala salut'], ['sermas', 'servicio madrileno salud'],
  ['osasunbidea', 'servicio navarro salud'], ['sacyl', 'gerencia regional salud castilla leon'], ['salud aragon', 'servicio aragones salud'],
  ['dgt', 'direccion general trafico'], ['ume', 'unidad militar emergencias'], ['policia nacional', 'cuerpo nacional policia'],
  ['guardia civil', 'direccion general guardia civil'], ['ejercito', 'ministerio defensa'], ['defensa', 'ministerio defensa'],
  ['ertzaintza', 'departamento seguridad gobierno vasco'], ['bomberos', 'extincion incendios salvamento'],
  ['patrimonio del estado', 'direccion general racionalizacion centralizacion contratacion'],
  ['centralizacion', 'direccion general racionalizacion centralizacion contratacion'],
  ['tragsa', 'empresa transformacion agraria'], ['seguridad social', 'tesoreria general seguridad social'],
  ['aena', 'aena'], ['correos', 'sociedad estatal correos telegrafos'], ['csic', 'consejo superior investigaciones cientificas'],
  ['bilbao ayuntamiento', 'ayuntamiento bilbao'], ['metro bilbao', 'metro bilbao'],
];

/** Distancia entre dos palabras (letras cambiadas, de más, de menos o dos letras al revés), cortando en «tope». */
function distancia(a, b, tope) {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let min = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v); if (v < min) min = v;
    }
    if (min > tope) return tope + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

/** Cuánto se parece una palabra del texto (t) a una buscada (q), de 0 a 1. Las dos ya en raíz. */
function parecido(q, t, sin) {
  if (t === q) return 1;
  if (q.length >= 3 && t.startsWith(q)) return 0.92;           // escrita a medias
  if (t.length >= 4 && q.startsWith(t)) return 0.85;
  for (const s of sin) if (t === s || (s.length >= 3 && t.startsWith(s))) return 0.8; // sinónimo
  if (q.length >= 5 && !/\d/.test(q)) {                        // errata (no en palabras cortas, CIF ni números)
    const tope = q.length >= 8 ? 2 : 1;
    if (distancia(q, t, tope) <= tope) return 0.7;
  }
  if (q.length >= 5 && t.includes(q)) return 0.6;               // dentro de otra («autorespirador»)
  return 0;
}

/**
 * Prepara un buscador sobre una lista. textoDe(doc) da el texto donde buscar.
 * buscar(consulta) → { resultados: [{ doc, i, puntos, completo }], aproximado }
 * (sin consulta devuelve null: que la vista enseñe la lista como siempre).
 */
export function crearBuscador(docs, textoDe) {
  const tokens = docs.map((d) => [...new Set(palabras(textoDe(d)).map(raiz).filter(Boolean))]);
  const df = new Map();
  for (const ts of tokens) for (const t of ts) df.set(t, (df.get(t) || 0) + 1);
  const vocab = [...df.keys()];
  const N = Math.max(1, docs.length);
  const cache = new Map();

  // Para cada palabra buscada, las palabras del vocabulario que se le parecen (y cuánto).
  const candidatas = (q) => {
    if (cache.has(q)) return cache.get(q);
    const sin = SINONIMOS.get(q) || [];
    const m = new Map();
    for (const t of vocab) { const p = parecido(q, t, sin); if (p) m.set(t, p); }
    cache.set(q, m);
    return m;
  };

  const unaConsulta = (texto) => {
    const qs = [...new Set(palabras(texto).map(raiz).filter((x) => x.length >= 2))];
    if (!qs.length) return null;
    const info = qs.map((q) => {
      const m = candidatas(q);
      const cuantos = Math.max(1, ...[...m.keys()].map((t) => df.get(t) || 0));
      return { m, peso: Math.log(1 + N / cuantos) + 0.2 };
    });
    const pesoTotal = info.reduce((s, x) => s + x.peso, 0);
    const out = [];
    let aproximado = false;
    tokens.forEach((ts, i) => {
      let puntos = 0, casan = 0, exacto = true;
      for (const { m, peso } of info) {
        let mejor = 0;
        for (const t of ts) { const p = m.get(t); if (p > mejor) { mejor = p; if (p === 1) break; } }
        if (mejor) { casan++; puntos += peso * mejor; if (mejor < 0.92) exacto = false; }
      }
      if (!casan) return;
      const completo = casan === info.length;
      const nota = puntos / pesoTotal;
      if (!completo && (info.length < 2 || nota < 0.5)) return;
      if (!completo || !exacto) aproximado = true;
      out.push({ doc: docs[i], i, puntos: nota, completo });
    });
    return { out, aproximado };
  };

  return (consulta) => {
    const base = unaConsulta(consulta);
    if (!base) return null;
    const norm = ` ${palabras(consulta).join(' ')} `;
    const mejor = new Map(base.out.map((r) => [r.i, r]));
    let aproximado = base.aproximado;
    for (const [apodo, oficial] of APODOS) {
      if (!norm.includes(` ${palabras(apodo).join(' ')} `)) continue;
      const extra = unaConsulta(oficial);
      for (const r of extra?.out || []) {
        if (!r.completo) continue;
        const prev = mejor.get(r.i);
        if (!prev || !prev.completo || prev.puntos < r.puntos) { mejor.set(r.i, { ...r, puntos: Math.max(r.puntos, 0.95) }); aproximado = true; }
      }
    }
    let resultados = [...mejor.values()];
    // Los que casan solo con parte de las palabras, únicamente si no hay ninguno con todas.
    if (resultados.some((r) => r.completo)) resultados = resultados.filter((r) => r.completo);
    resultados.sort((a, b) => (b.puntos - a.puntos) || (a.i - b.i));
    return { resultados, aproximado };
  };
}

/** Lo que se pide al servidor: por cada palabra, sus variantes (raíz + sinónimos); el servidor exige todas las palabras. */
export function variantesServidor(consulta) {
  const qs = [...new Set(palabras(consulta).map(raiz).filter((x) => x.length >= 3))];
  const grupos = qs.map((q) => [q, ...(SINONIMOS.get(q) || []).filter((x) => x.length >= 3)].slice(0, 6));
  const norm = ` ${palabras(consulta).join(' ')} `;
  const apodos = APODOS.filter(([a]) => norm.includes(` ${palabras(a).join(' ')} `)).map(([, o]) => palabras(o).map(raiz).slice(0, 3));
  return { grupos, apodos };
}

/** Corrige erratas palabra a palabra con un vocabulario conocido («osakidesa» → «osakidetza»). Para lo que busca el servidor. */
export function crearCorrector(textos) {
  const freq = new Map();
  for (const t of textos) for (const p of palabras(t)) if (p.length >= 4 && !/\d/.test(p)) freq.set(p, (freq.get(p) || 0) + 1);
  const vocab = [...freq.keys()];
  return (consulta) => palabras(consulta).map((p) => {
    if (p.length < 5 || freq.has(p) || /\d/.test(p)) return p;
    const tope = p.length >= 8 ? 2 : 1;
    let mejor = p, dMejor = tope + 1, fMejor = 0;
    for (const v of vocab) {
      const d = distancia(p, v, tope);
      if (d < dMejor || (d === dMejor && freq.get(v) > fMejor)) { mejor = v; dMejor = d; fMejor = freq.get(v); }
    }
    return dMejor <= tope ? mejor : p;
  }).join(' ');
}
