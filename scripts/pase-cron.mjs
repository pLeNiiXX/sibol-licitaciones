// Genera el pase del cron (ver sql/003_cron.sql). role=anon + lc_cron:true, 5 años.
import { firmar } from './servicio.mjs';
const now = Math.floor(Date.now() / 1000);
process.stdout.write(firmar({ iss: 'supabase', role: 'anon', lc_cron: true, iat: now, exp: now + 5 * 365 * 86400 }));
