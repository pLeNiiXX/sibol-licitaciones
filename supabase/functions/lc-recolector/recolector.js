// ============================================================================
// SIBOL Licitaciones · una pasada del recolector
//
// Igual en la Edge Function (Deno, cada hora) que en el Mac (Node, cargas
// iniciales). Solo usa fetch: la base se toca por la API REST de Supabase con
// un permiso de servicio que pasa quien llama.
//
// PLACSP publica un «feed» por páginas: la primera es lo más reciente y cada una
// enlaza a la anterior. Se recorre hacia atrás hasta llegar a lo ya visto
// (cursor). Si no da tiempo, se apunta por qué página seguir (continuar_url) y la
// siguiente pasada sigue desde ahí; el cursor solo avanza cuando se ha llegado.
// ============================================================================
import { trocearFeed, vistazoPlacsp, leerPlacsp, leerTed, consultaTed, TED_CAMPOS, urlListaPscp, ultimaPublicacionPscp, leerPscp, PSCP_API } from './nucleo.js';
import { SITIOS, bajarWeb, filaWeb } from './webs.js';

export const FEEDS = {
  placsp: 'https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom',
  placsp_agregada: 'https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores.atom',
};
const TED_API = 'https://api.ted.europa.eu/v3/notices/search';
const TED_CADA_MS = 6 * 3600 * 1000;
const WEBS_CADA_MS = 7 * 86400 * 1000;

function clienteDb({ url, apikey, bearer }) {
  // Las claves nuevas de Supabase (sb_secret_…) van solo en «apikey»; las antiguas (JWT) también en Authorization.
  // «bearer» puede ser una función: el Mac firma un pase nuevo en cada llamada (los pases caducan;
  // una carga larga se cortó a la hora el 15-oct por eso).
  const h = (extra = {}) => {
    const b = typeof bearer === 'function' ? bearer() : bearer;
    return { apikey, ...(b ? { Authorization: 'Bearer ' + b } : {}), 'Content-Type': 'application/json', ...extra };
  };
  async function pedir(ruta, opciones = {}) {
    const r = await fetch(url + '/rest/v1/' + ruta, { ...opciones, headers: h(opciones.headers) });
    const txt = await r.text();
    if (!r.ok) throw new Error(`BD ${r.status} ${ruta.split('?')[0]}: ${txt.slice(0, 300)}`);
    return txt ? JSON.parse(txt) : null;
  }
  return {
    async estado(fuente) {
      const filas = await pedir(`lc_recolector?fuente=eq.${fuente}&select=*`);
      return filas[0] || { fuente, stats: {} };
    },
    async guardarEstado(fila) {
      await pedir('lc_recolector?on_conflict=fuente', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(fila),
      });
    },
    async guardarLote(filas) {
      if (!filas.length) return { nuevas: 0, actualizadas: 0 };
      return pedir('rpc/lc_guardar_lote', { method: 'POST', body: JSON.stringify({ filas }) });
    },
  };
}

async function bajar(url, intentos = 3, json = false) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'SIBOL-Licitaciones/1.0 (radar EPI; marketing@sibol.es)', ...(json ? { Accept: 'application/json' } : {}) } });
      if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
      return json ? await r.json() : await r.text();
    } catch (e) { ultimo = e; await new Promise((res) => setTimeout(res, 1500 * (i + 1))); }
  }
  throw ultimo;
}

/** Recorre un feed de PLACSP desde la cabeza (o desde donde se quedó) hasta el cursor. */
async function pasadaPlacsp(db, fuente, { ahora, maxPaginas, limite, desdeInicial, log }) {
  const est = await db.estado(fuente);
  const cursor = est.cursor || desdeInicial;
  let url = est.continuar_url || FEEDS[fuente];
  let objetivo = est.continuar_url ? est.objetivo : null;
  const vistos = new Set();
  const st = { paginas: 0, entradas: 0, epi: 0, nuevas: 0, actualizadas: 0 };
  let llegado = false;

  while (url && st.paginas < maxPaginas && Date.now() < limite) {
    const xml = await bajar(url);
    const { entradas, siguiente } = trocearFeed(xml);
    st.paginas++;
    const filas = [];
    for (const e of entradas) {
      const v = vistazoPlacsp(e);
      // Se compara en milisegundos: las marcas llevan +01:00 o +02:00 según la época del año.
      const t = v.actualizado ? Date.parse(v.actualizado) : NaN;
      if (Number.isFinite(t) && (!objetivo || t > Date.parse(objetivo))) objetivo = new Date(t).toISOString();
      if (cursor && Number.isFinite(t) && t <= Date.parse(cursor)) { llegado = true; continue; }
      st.entradas++;
      const fila = leerPlacsp(e, fuente, ahora);
      if (!fila || vistos.has(fila.id)) continue;   // la primera vez que sale en la pasada es la más nueva
      vistos.add(fila.id);
      filas.push(fila);
    }
    st.epi += filas.length;
    const r = await db.guardarLote(filas);
    st.nuevas += r.nuevas; st.actualizadas += r.actualizadas;
    log?.(`${fuente} pág ${st.paginas}: ${entradas.length} entradas, ${filas.length} EPI (${r.nuevas} nuevas)`);
    if (llegado) break;
    url = siguiente;
  }

  const terminado = llegado || !url;
  await db.guardarEstado({
    fuente,
    cursor: terminado ? (objetivo || cursor) : cursor,
    continuar_url: terminado ? null : url,
    objetivo: terminado ? null : objetivo,
    ultima_pasada: new Date().toISOString(),
    ultima_ok: new Date().toISOString(),
    ultimo_error: null,
    stats: { ...st, terminado },
  });
  return { fuente, ...st, terminado };
}

/**
 * PSCP (Cataluña): lo publicado desde el cursor, del más viejo al más nuevo, con la ficha de
 * cada anuncio (CPV, lotes, pliegos). El cursor avanza anuncio a anuncio, así que si se acaba
 * el tiempo la siguiente pasada sigue justo donde se quedó. Una corrección (esmena) cambia la
 * fecha de última publicación y el anuncio vuelve a pasar: se actualiza.
 * Se pide «desde el cursor» incluido: la PSCP publica muchos anuncios en el mismo segundo y así
 * no se pierde ninguno si una pasada se corta entre dos de ellos (el del cursor se relee, sin más).
 */
async function pasadaPscp(db, { ahora, limite, desdeInicial, log }) {
  const est = await db.estado('pscp');
  let cursor = est.cursor || desdeInicial;
  const st = { paginas: 0, anuncios: 0, fichas: 0, epi: 0, nuevas: 0, actualizadas: 0 };
  let terminado = false;
  while (Date.now() < limite && st.paginas < 20) {
    // Siempre la página 0 desde el cursor: lo ya visto queda fuera del listado.
    const lista = await bajar(urlListaPscp(cursor, 0, 50), 3, true);
    st.paginas++;
    const nuevos = (lista.content || []).filter((x) => Date.parse(ultimaPublicacionPscp(x)) >= Date.parse(cursor));
    if (!nuevos.length) { terminado = true; break; }
    const filas = [];
    let ultimo = cursor;
    for (const item of nuevos) {
      if (Date.now() >= limite) break;
      const det = await bajar(`${PSCP_API}/detall-publicacio-expedient/${item.id}`, 3, true);
      st.fichas++;
      const fila = leerPscp(det, item, ahora);
      if (fila) filas.push(fila);
      ultimo = ultimaPublicacionPscp(item);
    }
    st.anuncios += nuevos.length; st.epi += filas.length;
    const r = await db.guardarLote(filas);
    st.nuevas += r.nuevas; st.actualizadas += r.actualizadas;
    log?.(`pscp pág ${st.paginas}: ${nuevos.length} anuncios, ${filas.length} EPI (${r.nuevas} nuevas)`);
    const atascado = ultimo === cursor && nuevos.length === 50; // 50 en el mismo segundo: no avanza
    cursor = ultimo;
    if (atascado || (nuevos.length < 50 && ultimo === ultimaPublicacionPscp(nuevos[nuevos.length - 1]))) { terminado = true; break; }
  }
  await db.guardarEstado({
    fuente: 'pscp', cursor, continuar_url: null, objetivo: null,
    ultima_pasada: new Date().toISOString(), ultima_ok: new Date().toISOString(), ultimo_error: null,
    stats: { ...st, terminado },
  });
  return { fuente: 'pscp', ...st, terminado };
}

function yyyymmdd(d) { return d.toISOString().slice(0, 10).replace(/-/g, ''); }

/** TED: una consulta por fecha de publicación (todo menos España), como mucho cada 6 h. */
async function pasadaTed(db, { ahora, diasIniciales, forzar, log }) {
  const est = await db.estado('ted');
  if (!forzar && est.ultima_ok && Date.now() - new Date(est.ultima_ok).getTime() < TED_CADA_MS) {
    return { fuente: 'ted', saltada: true };
  }
  // Se repite el día anterior al cursor: TED publica por tandas y así no se escapa nada.
  const desde = est.cursor
    ? new Date(Date.parse(est.cursor.slice(0, 4) + '-' + est.cursor.slice(4, 6) + '-' + est.cursor.slice(6, 8)) - 86400000)
    : new Date(ahora.getTime() - diasIniciales * 86400000);
  const st = { avisos: 0, epi: 0, nuevas: 0, actualizadas: 0, paginas: 0 };
  let token = null;
  do {
    const cuerpo = { query: consultaTed(yyyymmdd(desde)), fields: TED_CAMPOS, limit: 250, scope: 'ALL', paginationMode: 'ITERATION' };
    if (token) cuerpo.iterationNextToken = token;
    const r = await fetch(TED_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    if (!r.ok) throw new Error(`TED ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const d = await r.json();
    st.paginas++;
    const filas = (d.notices || []).map((n) => leerTed(n, ahora)).filter(Boolean);
    st.avisos += (d.notices || []).length; st.epi += filas.length;
    const g = await db.guardarLote(filas);
    st.nuevas += g.nuevas; st.actualizadas += g.actualizadas;
    log?.(`ted pág ${st.paginas}: ${(d.notices || []).length} avisos, ${filas.length} EPI (${g.nuevas} nuevas)`);
    token = (d.notices || []).length ? d.iterationNextToken : null;
  } while (token && st.paginas < 40);

  await db.guardarEstado({
    fuente: 'ted', cursor: yyyymmdd(ahora), continuar_url: null, objetivo: null,
    ultima_pasada: new Date().toISOString(), ultima_ok: new Date().toISOString(), ultimo_error: null, stats: st,
  });
  return { fuente: 'ted', ...st };
}

/**
 * Webs propias (Cámaras de Gijón y Madrid, Fundación ONCE): una vez por semana.
 * Cada web por separado; si una no se puede leer, las demás siguen y el error
 * queda apuntado en la fila «webs» de lc_recolector (sale en la cabecera del panel).
 */
async function pasadaWebs(db, { ahora, forzar, log }) {
  const est = await db.estado('webs');
  // Se cuenta desde el último intento (no desde el último sin errores): si una web está rota
  // no se le insiste cada hora; el aviso queda en la cabecera hasta que vuelva a ir bien.
  if (!forzar && est.ultima_pasada && Date.now() - new Date(est.ultima_pasada).getTime() < WEBS_CADA_MS) {
    return { fuente: 'webs', saltada: true };
  }
  const stats = {}; const errores = [];
  for (const sitio of SITIOS) {
    const st = { leidas: 0, epi: 0, nuevas: 0, actualizadas: 0 };
    try {
      const filas = [];
      for (const p of sitio.paginas) {
        const anuncios = p.leer(await bajarWeb(p.url), p.url);
        st.leidas += anuncios.length;
        filas.push(...anuncios.map((a) => filaWeb(sitio, a, ahora)).filter(Boolean));
      }
      // Todas tienen siempre licitaciones antiguas a la vista: cero = han cambiado la web.
      if (!st.leidas) throw new Error('no se lee ninguna licitación (¿han cambiado la web?)');
      st.epi = filas.length;
      const r = await db.guardarLote(filas);
      st.nuevas = r.nuevas; st.actualizadas = r.actualizadas;
    } catch (e) {
      st.error = String(e?.message || e).slice(0, 200);
      errores.push(`${sitio.organo}: ${st.error}`);
    }
    stats[sitio.clave] = st;
    log?.(`web ${sitio.clave}: ${st.leidas} leídas, ${st.epi} EPI${st.error ? ' · ERROR ' + st.error : ''}`);
  }
  const ahoraIso = new Date().toISOString();
  await db.guardarEstado({
    fuente: 'webs', cursor: null, continuar_url: null, objetivo: null, ultima_pasada: ahoraIso,
    ultima_ok: errores.length ? est.ultima_ok || null : ahoraIso,
    ultimo_error: errores.length ? errores.join(' | ').slice(0, 500) : null, stats,
  });
  return { fuente: 'webs', ...stats };
}

/**
 * Una pasada completa. Cada fuente va por separado: si una falla, se apunta el
 * error en su fila de lc_recolector y las demás siguen.
 */
export async function pasada({
  supabase, ahora = new Date(), maxPaginas = 6, presupuestoMs = 110000,
  diasIniciales = 2, fuentes = ['pscp', 'placsp_agregada', 'placsp', 'ted', 'webs'], forzarTed = false, forzarWebs = false, log = null,
}) {
  const db = clienteDb(supabase);
  const limite = Date.now() + presupuestoMs;
  const desdeInicial = new Date(ahora.getTime() - diasIniciales * 86400000).toISOString();
  const resultados = [];
  // El tiempo se reparte entre los feeds de PLACSP: cada uno puede usar como mucho su parte
  // de lo que queda. Así, si el estatal va atrasado, no deja sin turno al de las autonómicas
  // (pasó el 15-oct). Va primero la PSCP (Cataluña, al momento) y luego el agregado, que es pequeño.
  let placspPendientes = fuentes.filter((f) => f !== 'ted' && f !== 'webs').length;
  for (const fuente of fuentes) {
    try {
      if (fuente === 'ted') resultados.push(await pasadaTed(db, { ahora, diasIniciales, forzar: forzarTed, log }));
      else if (fuente === 'webs') resultados.push(await pasadaWebs(db, { ahora, forzar: forzarWebs, log }));
      else {
        const suParte = Math.min(limite, Date.now() + (limite - Date.now()) / placspPendientes--);
        if (fuente === 'pscp') resultados.push(await pasadaPscp(db, { ahora, limite: suParte, desdeInicial, log }));
        else resultados.push(await pasadaPlacsp(db, fuente, { ahora, maxPaginas, limite: suParte, desdeInicial, log }));
      }
    } catch (e) {
      const msg = String(e?.message || e).slice(0, 500);
      log?.(`ERROR ${fuente}: ${msg}`);
      resultados.push({ fuente, error: msg });
      try { await db.guardarEstado({ fuente, ultima_pasada: new Date().toISOString(), ultimo_error: msg }); } catch { /* nada */ }
    }
  }
  return resultados;
}
