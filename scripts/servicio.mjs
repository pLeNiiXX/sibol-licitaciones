// Permiso de servicio para los scripts del Mac (recolector manual y tarea de resúmenes).
// Se firma un pase role=service_role de 10 min con SUPABASE_JWT_SECRET, que vive en
// ~/.config/sibol-licitaciones/env (o en ~/.config/sibol-tickets/env, el mismo secreto).
// El secreto nunca sale del Mac ni se escribe en el proyecto.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SB_URL = 'https://hjohwgratesdywyycaai.supabase.co';
export const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhqb2h3Z3JhdGVzZHl3eXljYWFpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUwMDQ1MTgsImV4cCI6MjA5MDU4MDUxOH0.HMo8X8ywCCuKCrXCJlUlfsfEJN_GjIXHKnjvUQV-YBs';

function secreto() {
  if (process.env.SUPABASE_JWT_SECRET) return process.env.SUPABASE_JWT_SECRET;
  for (const d of ['sibol-licitaciones', 'sibol-tickets']) {
    const f = path.join(os.homedir(), '.config', d, 'env');
    if (fs.existsSync(f)) {
      const m = /^SUPABASE_JWT_SECRET=(.+)$/m.exec(fs.readFileSync(f, 'utf8'));
      if (m) return m[1].trim();
    }
  }
  throw new Error('Falta SUPABASE_JWT_SECRET (~/.config/sibol-licitaciones/env)');
}
const b64 = (x) => Buffer.from(x).toString('base64url');
export function firmar(payload) {
  const datos = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64(JSON.stringify(payload));
  return datos + '.' + crypto.createHmac('sha256', secreto()).update(datos).digest('base64url');
}
export function paseServicio(segundos = 600) {
  const now = Math.floor(Date.now() / 1000);
  return firmar({ iss: 'supabase', role: 'service_role', iat: now, exp: now + segundos });
}
// bearer como función: pase nuevo (10 min) en cada llamada, para cargas largas.
export function supabase() { return { url: SB_URL, apikey: ANON_KEY, bearer: () => paseServicio(600) }; }

export async function rest(ruta, opciones = {}) {
  const r = await fetch(SB_URL + '/rest/v1/' + ruta, {
    ...opciones,
    headers: { apikey: ANON_KEY, Authorization: 'Bearer ' + paseServicio(), 'Content-Type': 'application/json', ...(opciones.headers || {}) },
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`BD ${r.status}: ${txt.slice(0, 400)}`);
  return txt ? JSON.parse(txt) : null;
}
