// Parte diario «Mirar sí o sí» · paso 3: lo manda por correo (petición de Xabi, 6-nov-2026).
//   node scripts/enviar-parte.mjs [--vista-previa] [--forzar]
// Lee el parte de HOY de lc_parte_diario, lo maqueta y lo envía por la función send-email de
// SIBOL Proyectos (Resend, el mismo camino que los correos del CRM). Remitente fijo
// marketing@tiendasibol.com (dominio verificado); las respuestas van a marketing@sibol.es.
// No repite: apunta la fecha en trabajo/parte/enviados.json (--forzar para reenviar).
// --vista-previa deja el HTML en trabajo/parte/ y no envía nada.
import fs from 'node:fs';
import { rest, firmar } from './servicio.mjs';

const DESTINATARIOS = ['u.larrinaga@sibol.es']; // Urko
const FUNCION = 'https://sibol-proyectos.netlify.app/.netlify/functions/send-email';
const PANEL = 'https://sibol-licitaciones.netlify.app';
const XABI = { sub: '153c0910-008c-4566-becf-6a2e96909013', nombre: 'Xabi' }; // quien firma el envío (sale en el registro)
const REGISTRO = 'trabajo/parte/enviados.json';

const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const vista = process.argv.includes('--vista-previa');
const enviados = fs.existsSync(REGISTRO) ? JSON.parse(fs.readFileSync(REGISTRO, 'utf8')) : {};
if (!vista && enviados[hoy] && !process.argv.includes('--forzar')) { console.log(`El parte del ${hoy} ya se envió (${enviados[hoy].join(', ')}).`); process.exit(0); }

const [parte] = await rest(`lc_parte_diario?fecha=eq.${hoy}&select=*`);
if (!parte) { console.error(`No hay parte del ${hoy}: no se envía nada.`); process.exit(1); }
const ids = parte.items.map((x) => x.licitacion_id);
const lics = await rest(`lc_licitaciones?select=id,titulo,titulo_es:datos->>titulo_es,organo&id=in.(${ids.map((i) => `"${i}"`).join(',')})`);
const porId = new Map(lics.map((l) => [l.id, l]));

const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const corto = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const tituloDe = (l) => (l?.titulo_es ? l.titulo_es.split(' – ').slice(2).join(' – ') : '') || l?.titulo || '';
const fechaLarga = new Date(`${hoy}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

const filas = parte.items.map((x) => {
  const l = porId.get(x.licitacion_id);
  const imp = x.prioridad === 'imprescindible';
  return `<tr><td style="padding:16px 0;border-top:1px solid #E6E4DE">
<p style="margin:0 0 6px;font-size:12px;font-weight:600;color:${imp ? '#B42318' : '#8A6300'};text-transform:uppercase;letter-spacing:.04em">${imp ? 'Imprescindible' : 'Mirar'}</p>
<p style="margin:0 0 2px;font-size:16px;font-weight:600;line-height:1.35;color:#111"><a href="${PANEL}/#/l/${encodeURIComponent(x.licitacion_id)}" style="color:#111;text-decoration:none">${e(corto(tituloDe(l), 110))}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#6B6B6B">${e(l?.organo || '')}</p>
<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#3A3A3A">${e(x.por_que)}</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#111"><strong>Qué hacer:</strong> ${e(x.que_hacer)}</p></td></tr>`;
}).join('');

const html = `<!doctype html><html><body style="margin:0;background:#F6F6F3;font-family:-apple-system,Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F6F6F3"><tr><td align="center" style="padding:24px 12px">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #E6E4DE;border-radius:14px"><tr><td style="padding:28px 28px 12px">
<p style="margin:0 0 4px;font-size:12px;color:#6B6B6B;letter-spacing:.06em;text-transform:uppercase">SIBOL Licitaciones · Mirar sí o sí · ${e(fechaLarga)}</p>
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#111">${e(parte.titular)}</h1>
${parte.resumen ? `<p style="margin:0 0 8px;font-size:15px;line-height:1.55;color:#3A3A3A">${e(parte.resumen)}</p>` : ''}
<table width="100%" cellpadding="0" cellspacing="0">${filas}</table>
<p style="margin:20px 0 8px"><a href="${PANEL}/#/hoy" style="display:inline-block;background:#FFDF7D;color:#111;font-weight:600;font-size:14px;padding:11px 18px;border-radius:999px;text-decoration:none">Abrir el panel de licitaciones →</a></p>
<p style="margin:12px 0 0;font-size:12px;color:#6B6B6B">Resumen automático del radar de licitaciones de SIBOL, cada mañana laborable. Cada título abre la ficha completa en el panel.</p>
</td></tr></table></td></tr></table></body></html>`;
const asunto = corto(`Licitaciones ${hoy.slice(8)}-${hoy.slice(5, 7)}: ${parte.titular}`, 160);

if (vista) {
  const f = `trabajo/parte/Resumen_licitaciones_${hoy}.html`;
  fs.writeFileSync(f, html);
  console.log(`Vista previa en ${f}\nAsunto: ${asunto}\nPara: ${DESTINATARIOS.join(', ')}`);
  process.exit(0);
}

const now = Math.floor(Date.now() / 1000);
const pase = firmar({ sub: XABI.sub, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 300, user_metadata: { name: XABI.nombre } });
const r = await fetch(FUNCION, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pase}` },
  body: JSON.stringify({ from: 'SIBOL Licitaciones <marketing@tiendasibol.com>', to: DESTINATARIOS, reply_to: 'marketing@sibol.es', subject: asunto, html }),
});
const res = await r.json().catch(() => ({}));
if (!r.ok || !res.ok) { console.error(`No se pudo enviar (${r.status}): ${res.error || 'sin detalle'}`); process.exit(1); }
enviados[hoy] = DESTINATARIOS;
fs.writeFileSync(REGISTRO, JSON.stringify(enviados, null, 2));
console.log(`Parte del ${hoy} enviado a ${DESTINATARIOS.join(', ')} (Resend ${res.resend_id}).`);
