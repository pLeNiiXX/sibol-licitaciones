// node --test tests/   (sin dependencias) · Pasada de la PSCP con la red simulada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pasada } from '../supabase/functions/lc-recolector/recolector.js';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const SB = { url: 'https://bd.prueba', apikey: 'x', bearer: null };

/** fetch falso: listado y fichas de la PSCP + la API REST de Supabase en memoria. */
function redFalsa(anuncios, fichas) {
  const bd = { estado: {}, filas: new Map(), pedidasFichas: [] };
  globalThis.fetch = async (url, op = {}) => {
    const u = new URL(url);
    const json = (x) => new Response(JSON.stringify(x), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.hostname === 'bd.prueba') {
      if (u.pathname.endsWith('/lc_recolector') && (op.method || 'GET') === 'GET') return json(bd.estado.pscp ? [bd.estado.pscp] : []);
      if (u.pathname.endsWith('/lc_recolector')) { const f = JSON.parse(op.body); bd.estado[f.fuente] = { ...bd.estado[f.fuente], ...f }; return new Response('', { status: 201 }); }
      if (u.pathname.endsWith('/rpc/lc_guardar_lote')) {
        const { filas } = JSON.parse(op.body); let nuevas = 0;
        for (const f of filas) { if (!bd.filas.has(f.id)) nuevas++; bd.filas.set(f.id, f); }
        return json({ nuevas, actualizadas: filas.length - nuevas });
      }
    }
    if (u.pathname.endsWith('/cerca-avancada')) {
      const desde = Date.parse(u.searchParams.get('intervalIniciUltimaPublicacio'));
      const tam = Number(u.searchParams.get('size'));
      const content = anuncios.filter((a) => Date.parse(a.fasesVigents.ANUNCI_EN_TERMINI.dataPublicacio) >= desde).slice(0, tam);
      return json({ content, totalElements: content.length });
    }
    const m = /detall-publicacio-expedient\/(\d+)/.exec(u.pathname);
    if (m) { bd.pedidasFichas.push(m[1]); return json(fichas[m[1]]); }
    throw new Error('URL inesperada ' + url);
  };
  return bd;
}

test('PSCP: entra el mismo día, el cursor avanza y no se repite trabajo', async () => {
  const guantes = JSON.parse(fx('pscp_guants_csi.json'));
  const otro = JSON.parse(fx('pscp_epi_sense_lots.json'));
  otro.titol = 'Servei de neteja d\'edificis municipals';           // no es EPI
  otro.dades.publicacio.dadesBasiquesPublicacio.descripcio = { text: 'Neteja d\'edificis' };
  otro.dades.publicacio.dadesPublicacioLot[0].cpvPrincipal = { codi: '90911200-8' };
  otro.dades.publicacio.dadesPublicacioLot[0].cpvsSecundaris = [];
  const en = (t) => ({ ANUNCI_EN_TERMINI: { dataPublicacio: t } });
  const anuncios = [
    { id: 1, fasesVigents: en('2026-10-21T09:00:00.000Z') },
    { id: 300912148, fasesVigents: en('2026-10-21T10:02:14.000Z') },
  ];
  const bd = redFalsa(anuncios, { 1: otro, 300912148: guantes });
  const ahora = new Date('2026-10-21T10:17:00Z');
  const r1 = await pasada({ supabase: SB, ahora, fuentes: ['pscp'] });
  assert.equal(r1[0].error, undefined, r1[0].error);
  assert.equal(r1[0].nuevas, 1);
  assert.ok(bd.filas.has('pscp:634eaeed-d90f-4eb4-afd2-0b60b9703c3d'));
  assert.equal(bd.estado.pscp.cursor, '2026-10-21T10:02:14.000Z');
  assert.equal(bd.pedidasFichas.length, 2);

  // Una hora después, sin nada nuevo: solo se relee el anuncio del cursor.
  const r2 = await pasada({ supabase: SB, ahora, fuentes: ['pscp'] });
  assert.equal(r2[0].nuevas, 0);
  assert.equal(bd.pedidasFichas.length, 3);
  assert.equal(bd.estado.pscp.cursor, '2026-10-21T10:02:14.000Z');
});
