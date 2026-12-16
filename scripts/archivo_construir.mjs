// Archivo de suministros · agrupa por organismo y escribe los ficheros que lee el panel.
//   node scripts/archivo_construir.mjs
// Lee datos/archivo/*.jsonl (de archivo_meses.mjs) y escribe:
//   web/archivo/indice.json      → lista de organismos para el buscador (nombre, otros nombres, NIF, totales)
//   web/archivo/o/<clave>.json   → historial de suministros de cada organismo (más nuevo primero)
// Un organismo = su NIF cuando lo trae (así se juntan sus concejalías, servicios…); si no, su nombre.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { rest } from './servicio.mjs';

const ORIGEN = 'datos/archivo';
const DESTINO = 'web/archivo';
const t0 = Date.now();

const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const nifLimpio = (n) => { const x = String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^[A-Z]\d{7}[A-Z0-9]$|^\d{8}[A-Z]$/.test(x) ? x : null; };
// Las plataformas autonómicas ponen «Entidad-Órgano» («Ayuntamiento de Bilbao-Junta de Gobierno»)
// y casi nunca el CIF: se agrupa por la entidad y, si alguna licitación de esa entidad trae CIF, se usa.
const ENTE = '(Ayuntamiento|Ajuntament|Concello|Diputación Provincial|Diputación Foral|Diputación|Cabildo Insular|Consell Insular|Mancomunidad|Comarca)';
const entidad = (nombre) => {
  let n = (nombre || '').trim();
  const m = /^(.{12,}?)\s*-\s*(.{6,})$/.exec(n);
  if (m) n = m[1].trim();
  // «Concejalía de Seguridad del Ayuntamiento de Málaga», «Alcaldía del Ayuntamiento de X» → «Ayuntamiento de Málaga»
  const e = new RegExp(`\\b${ENTE}\\s+(de|d'|del)\\s*(.+)$`, 'i').exec(n);
  if (e && e.index > 0) return `${e[1]} ${e[2]} ${e[3]}`.replace(/\s+'/, "'").replace(/d' /, "d'").trim();
  // «Junta de Gobierno (Local) de la Villa de Bilbao» → «Ayuntamiento de Bilbao»
  const j = /^(Junta de Gobierno( Local)?|Alcald[ií]a|Pleno)\s+(de la Villa de|de la Ciudad de|del Municipio de)\s+(.+)$/i.exec(n);
  if (j) return `Ayuntamiento de ${j[4]}`;
  return n;
};
const nifPorEntidad = new Map();
const claveDe = (r) => {
  const n = nifLimpio(r.n) || nifPorEntidad.get(sinTildes(entidad(r.o)));
  return n ? n.toLowerCase() : 'x' + crypto.createHash('sha1').update(sinTildes(entidad(r.o))).digest('hex').slice(0, 12);
};

// 1) Versión más nueva de cada licitación
const todas = new Map();
const ficheros = fs.readdirSync(ORIGEN).filter((f) => f.endsWith('.jsonl')).sort();
for (const f of ficheros) {
  for (const linea of fs.readFileSync(path.join(ORIGEN, f), 'utf8').split('\n')) {
    if (!linea) continue;
    const r = JSON.parse(linea);
    const prev = todas.get(r.i);
    if (!prev || Date.parse(r.up) > Date.parse(prev.up)) todas.set(r.i, r);
  }
}

// 1b) CIF más frecuente de cada entidad (para heredarlo donde falta)
{
  const cuenta = new Map();
  for (const r of todas.values()) {
    const n = nifLimpio(r.n); if (!n) continue;
    for (const nom of [r.o, entidad(r.o)]) {
      const k = sinTildes(nom); const m = cuenta.get(k) || new Map(); m.set(n, (m.get(n) || 0) + 1); cuenta.set(k, m);
    }
  }
  for (const [k, m] of cuenta) nifPorEntidad.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
}

// 2) Las que ya están en el radar EPI (para enlazar a su ficha completa)
const enRadar = new Set();
for (let desde = 0; ; desde += 1000) {
  const filas = await rest(`lc_licitaciones?select=id&order=id&offset=${desde}&limit=1000`);
  filas.forEach((x) => enRadar.add(x.id));
  if (filas.length < 1000) break;
}

// 3) Agrupar por organismo
const organos = new Map();
for (const r of todas.values()) {
  const k = claveDe(r);
  let o = organos.get(k);
  if (!o) organos.set(k, (o = { k, nif: nifLimpio(r.n), nombres: new Map(), prov: new Map(), contacto: {}, items: [] }));
  o.nombres.set(entidad(r.o), (o.nombres.get(entidad(r.o)) || 0) + 1);
  if (r.p) o.prov.set(r.p, (o.prov.get(r.p) || 0) + 1);
  for (const [a, b] of [['m', 'email'], ['tel', 'telefono'], ['w', 'web']]) if (r.ct?.[a] && !o.contacto[b]) o.contacto[b] = r.ct[a];
  const it = { i: r.i, e: r.e, t: r.t, f: r.f, im: r.im, es: r.es, pl: r.pl, c: r.c, u: r.u, a: r.a?.length ? r.a : undefined };
  if (r.epi) it.epi = 1;
  if (enRadar.has(r.i)) it.r = 1;
  if (r.o !== entidad(r.o) || o.nombres.size > 1) it.o = r.o; // unidad concreta (concejalía, hospital…)
  o.items.push(it);
}

// 4) Escribir
fs.rmSync(path.join(DESTINO, 'o'), { recursive: true, force: true });
fs.mkdirSync(path.join(DESTINO, 'o'), { recursive: true });
const indice = [];
const masFrecuente = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
for (const o of organos.values()) {
  o.items.sort((a, b) => String(b.f || '').localeCompare(String(a.f || '')));
  const nombre = masFrecuente(o.nombres);
  const otros = [...o.nombres.keys()].filter((n) => n !== nombre).slice(0, 15);
  const total = o.items.reduce((s, x) => s + (x.im || 0), 0);
  const epi = o.items.filter((x) => x.epi).length;
  fs.writeFileSync(path.join(DESTINO, 'o', o.k + '.json'), JSON.stringify({
    k: o.k, nombre, otros, nif: o.nif, provincia: masFrecuente(o.prov), contacto: o.contacto, items: o.items,
  }));
  // Plazos de lo que está en plazo al construir: el panel cuenta los que siguen vivos (botón «Abiertas»).
  const plazos = o.items.filter((x) => x.es === 'PUB' && x.pl && Date.parse(x.pl) > t0).map((x) => x.pl.slice(0, 16)).sort();
  indice.push([o.k, nombre, otros.slice(0, 6).join(' | '), o.nif || '', masFrecuente(o.prov) || '', o.items.length, Math.round(total), epi, o.items[0]?.f || '', plazos.join(',')]);
}
indice.sort((a, b) => b[5] - a[5]);
fs.writeFileSync(path.join(DESTINO, 'indice.json'), JSON.stringify({
  generado: new Date().toISOString(),
  meses: ficheros.map((f) => f.match(/_(\d{6})\.jsonl$/)?.[1]).filter(Boolean).sort().filter((v, i, a) => a.indexOf(v) === i),
  campos: ['clave', 'nombre', 'otros', 'nif', 'provincia', 'n', 'importe', 'epi', 'ultima', 'plazos_abiertas'],
  organos: indice,
}));
const tam = fs.statSync(path.join(DESTINO, 'indice.json')).size;
console.log(`${todas.size} suministros de ${organos.size} organismos · índice ${(tam / 1e6).toFixed(1)} MB · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
