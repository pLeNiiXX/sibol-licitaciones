// Archivo de suministros · carga por meses (ficheros mensuales de PLACSP).
//   node scripts/archivo_meses.mjs 202301 202302 … [--feed placsp|placsp_agregada]
// Deja datos/archivo/<feed>_<mes>.jsonl (una línea por licitación de suministro, versión más nueva del mes).
// Después: node scripts/archivo_construir.mjs  (agrupa por organismo y escribe web/archivo/).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { trocearFeed } from '../supabase/functions/lc-recolector/nucleo.js';
import { leerSuministro } from './archivo_lib.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const feed = opt('feed', 'placsp');
const BASE = {
  placsp: 'https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3_',
  placsp_agregada: 'https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores_',
}[feed];
const SALIDA = 'datos/archivo';
fs.mkdirSync(SALIDA, { recursive: true });
const log = (m) => console.log(new Date().toISOString().slice(11, 19), m);

for (const mes of args.filter((a) => /^\d{6}$/.test(a))) {
  const destino = path.join(SALIDA, `${feed}_${mes}.jsonl`);
  if (fs.existsSync(destino) && !args.includes('--forzar')) { log(`${feed} ${mes}: ya estaba`); continue; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-archivo-'));
  try {
    log(`${feed} ${mes}: bajando…`);
    const r = await fetch(BASE + mes + '.zip');
    if (!r.ok) { log(`${feed} ${mes}: HTTP ${r.status}, se salta`); continue; }
    const zip = path.join(tmp, 'm.zip');
    fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    execFileSync('unzip', ['-q', '-o', zip, '-d', tmp]);
    fs.rmSync(zip);
    const mejor = new Map();
    for (const f of fs.readdirSync(tmp).filter((x) => x.endsWith('.atom'))) {
      for (const e of trocearFeed(fs.readFileSync(path.join(tmp, f), 'utf8')).entradas) {
        const s = leerSuministro(e, feed);
        if (!s) continue;
        const prev = mejor.get(s.i);
        if (!prev || Date.parse(s.up) > Date.parse(prev.up)) mejor.set(s.i, s);
      }
    }
    fs.writeFileSync(destino + '.tmp', [...mejor.values()].map((x) => JSON.stringify(x)).join('\n') + '\n');
    fs.renameSync(destino + '.tmp', destino);
    log(`${feed} ${mes}: ${mejor.size} suministros`);
  } catch (err) {
    log(`${feed} ${mes}: ERROR ${err.message}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
