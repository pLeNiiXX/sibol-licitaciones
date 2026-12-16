// SIBOL Licitaciones · Edge Function «lc-recolector»
// La dispara pg_cron cada hora (ver sql/003_cron.sql). Hace una pasada por la PSCP
// (Cataluña, al momento), PLACSP (perfiles + plataformas agregadas) y, si toca, por TED (cada 6 h) y por las
// webs propias de Cámaras de Gijón/Madrid y Fundación ONCE (cada semana), y guarda lo que
// sea EPI en lc_licitaciones. Toda la lógica está en recolector.js / nucleo.js.
//
// Quién puede llamarla: la pasarela de Supabase ya comprueba la firma del JWT
// (verify_jwt). Aquí además se exige que sea el pase del cron (lc_cron: true) o
// el permiso de servicio: la clave pública del navegador NO basta.
import { pasada } from './recolector.js';

function claims(auth: string): Record<string, unknown> {
  try {
    const trozo = auth.replace(/^Bearer\s+/i, '').split('.')[1] || '';
    const b64 = trozo.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64 + '==='.slice((b64.length + 3) % 4)));
  } catch { return {}; }
}

Deno.serve(async (req: Request) => {
  const c = claims(req.headers.get('Authorization') || '');
  if (!(c.lc_cron === true || c.role === 'service_role')) {
    return new Response(JSON.stringify({ error: 'No autorizado' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  }
  const cuerpo = await req.json().catch(() => ({})) as Record<string, unknown>;
  const url = Deno.env.get('SUPABASE_URL')!;
  const clave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const resultados = await pasada({
    supabase: { url, apikey: clave, bearer: clave.startsWith('eyJ') ? clave : null },
    maxPaginas: Number(cuerpo.paginas ?? 6),
    presupuestoMs: 100000,
    fuentes: Array.isArray(cuerpo.fuentes) ? cuerpo.fuentes : undefined,
    forzarTed: cuerpo.ted === true,
    forzarWebs: cuerpo.webs === true,
    log: (m: string) => console.log(m),
  });
  console.log(JSON.stringify(resultados));
  return new Response(JSON.stringify(resultados), { headers: { 'Content-Type': 'application/json' } });
});
