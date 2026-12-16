// Pasada manual del recolector desde el Mac (misma lógica que la Edge Function).
//   node scripts/recolectar.mjs                 → pasada normal
//   node scripts/recolectar.mjs --dias 45 --paginas 400 --ted   → carga inicial
//   node scripts/recolectar.mjs --fuentes webs --webs           → revisar ya las webs propias
import { pasada } from '../supabase/functions/lc-recolector/recolector.js';
import { supabase } from './servicio.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const fuentes = arg('fuentes', 'pscp,placsp,placsp_agregada,ted').split(',');
const t0 = Date.now();
const res = await pasada({
  supabase: supabase(),
  diasIniciales: Number(arg('dias', 2)),
  maxPaginas: Number(arg('paginas', 6)),
  presupuestoMs: Number(arg('minutos', 60)) * 60000,
  forzarTed: process.argv.includes('--ted'),
  forzarWebs: process.argv.includes('--webs'),
  fuentes,
  log: (m) => console.log(new Date().toISOString().slice(11, 19), m),
});
console.log(JSON.stringify(res, null, 1), `\n${((Date.now() - t0) / 1000).toFixed(0)} s`);
