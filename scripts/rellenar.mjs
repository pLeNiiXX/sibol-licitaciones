// Rellena la base con los ficheros MENSUALES completos de PLACSP (un zip por mes con
// todos los .atom del mes). Mucho más rápido que ir página a página para cargas grandes.
//   node scripts/rellenar.mjs 202609 202610 [--feed placsp|placsp_agregada] [--tmp /ruta]
// Guarda TODO lo que sea EPI (también adjudicadas: alimentan el radar de renovaciones).
// No toca lc_recolector: el cursor de la pasada horaria sigue a lo suyo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { trocearFeed, leerPlacsp } from '../supabase/functions/lc-recolector/nucleo.js';
import { rest } from './servicio.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const meses = args.filter((a) => /^\d{6}$/.test(a));
const feed = opt('feed', 'placsp');
const BASE = {
  placsp: 'https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3_',
  placsp_agregada: 'https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores_',
}[feed];
const TMP = opt('tmp', fs.mkdtempSync(path.join(os.tmpdir(), 'lc-rellenar-')));
const log = (m) => console.log(new Date().toISOString().slice(11, 19), m);

async function guardar(filas) {
  for (let i = 0; i < filas.length; i += 150) {
    await rest('rpc/lc_guardar_lote', { method: 'POST', body: JSON.stringify({ filas: filas.slice(i, i + 150) }) });
  }
}

for (const mes of meses) {
  const zip = path.join(TMP, `${feed}_${mes}.zip`);
  const dir = path.join(TMP, `${feed}_${mes}`);
  log(`${mes}: bajando…`);
  const r = await fetch(BASE + mes + '.zip');
  if (!r.ok) { log(`${mes}: HTTP ${r.status}, se salta`); continue; }
  fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  log(`${mes}: ${(fs.statSync(zip).size / 1e6).toFixed(0)} MB, descomprimiendo`);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zip, '-d', dir]);
  fs.rmSync(zip);
  const ficheros = fs.readdirSync(dir).filter((f) => f.endsWith('.atom'));
  // La primera vez que sale un id en el mes no tiene por qué ser la más nueva: nos
  // quedamos con la versión de «updated» más reciente; lc_guardar_lote además protege lo ya guardado.
  const mejor = new Map();
  let entradas = 0;
  for (const f of ficheros) {
    const { entradas: es } = trocearFeed(fs.readFileSync(path.join(dir, f), 'utf8'));
    entradas += es.length;
    for (const e of es) {
      const fila = leerPlacsp(e, feed);
      if (!fila) continue;
      const prev = mejor.get(fila.id);
      if (!prev || Date.parse(fila.actualizado_fuente) > Date.parse(prev.actualizado_fuente)) mejor.set(fila.id, fila);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  await guardar([...mejor.values()]);
  log(`${mes}: ${ficheros.length} ficheros, ${entradas} entradas, ${mejor.size} licitaciones EPI guardadas`);
}
fs.rmSync(TMP, { recursive: true, force: true });
log('hecho');
