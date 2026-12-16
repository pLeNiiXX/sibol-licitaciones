// Sube datos/cpv_nombres.json y datos/cpv_sibol.json a lc_cpv y lc_cpv_sibol (reemplaza el mapa).
import fs from 'node:fs';
import { rest } from './servicio.mjs';
const nombres = JSON.parse(fs.readFileSync(new URL('../datos/cpv_nombres.json', import.meta.url)));
const mapa = JSON.parse(fs.readFileSync(new URL('../datos/cpv_sibol.json', import.meta.url)));
const filas = Object.entries(nombres).map(([cpv, nombre]) => ({ cpv, nombre }));
for (let i = 0; i < filas.length; i += 1000)
  await rest('lc_cpv?on_conflict=cpv', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(filas.slice(i, i + 1000)) });
await rest('lc_cpv_sibol?cpv=neq.__', { method: 'DELETE' });
await rest('lc_cpv_sibol', { method: 'POST', headers: { Prefer: 'return=minimal' },
  body: JSON.stringify(mapa.map(({ cpv, familia, grupo, refs }) => ({ cpv, familia, grupo, refs }))) });
console.log(`${filas.length} CPV con nombre · ${mapa.length} filas del mapa CPV → SIBOL`);
