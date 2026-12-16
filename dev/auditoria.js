// Auditoría visual del panel (se pega en la consola o se lanza desde el navegador de pruebas).
// Busca: cajas pegadas sin hueco, contenido que se sale por la derecha, texto cortado sin
// querer, botones/enlaces demasiado pequeños para el dedo y huecos raros entre bloques.
// Devuelve una lista de avisos con el selector y la medida.
(() => {
  const avisos = [];
  const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  const nombre = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const texto = (e) => (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 50);
  const conCaja = (e) => { const cs = getComputedStyle(e); return cs.borderTopWidth !== '0px' || cs.borderBottomWidth !== '0px' || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent'); };
  const contiene = (e) => e.querySelector('.boton, .chip, .plazo, button, input, select, .tarjeta, .bloque, .kpi') || /boton|chip|plazo|tarjeta|bloque|kpi|filas|segmentos|acciones|fila-chips/.test(e.className);
  const raiz = document.querySelector('#vista');
  // 1) Hermanos en vertical que se tocan (0–3 px) y alguno lleva caja/botones
  for (const padre of raiz.querySelectorAll('*')) {
    const hijos = [...padre.children].filter(visible);
    for (let i = 1; i < hijos.length; i++) {
      const a = hijos[i - 1].getBoundingClientRect(), b = hijos[i].getBoundingClientRect();
      const apilados = b.top >= a.bottom - 1 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 20;
      const hueco = b.top - a.bottom;
      if (apilados && hueco < 4 && (contiene(hijos[i - 1]) && contiene(hijos[i])) && !(conCaja(padre) && getComputedStyle(padre).display.includes('grid') && getComputedStyle(padre).gap === '1px')) {
        if (/^(li|tr|tbody)$/.test(hijos[i].tagName.toLowerCase())) continue;
        avisos.push({ tipo: 'pegados', hueco: Math.round(hueco), a: nombre(hijos[i - 1]), b: nombre(hijos[i]), texto: texto(hijos[i]) });
      }
    }
  }
  // 2) Contenido que se sale por la derecha
  const ancho = document.documentElement.clientWidth;
  for (const e of raiz.querySelectorAll('*')) {
    if (!visible(e) || e.closest('.tabla-scroll, .menu, .g-marcas, svg')) continue;
    const r = e.getBoundingClientRect();
    if (r.right > ancho + 1) avisos.push({ tipo: 'se_sale', px: Math.round(r.right - ancho), e: nombre(e), texto: texto(e) });
  }
  if (document.documentElement.scrollWidth > ancho) avisos.push({ tipo: 'scroll_horizontal', px: document.documentElement.scrollWidth - ancho });
  // 3) Zonas de pulsar pequeñas (en móvil)
  if (ancho < 700) for (const e of document.querySelectorAll('a, button, select, input, label.estado-op')) {
    if (!visible(e)) continue; const r = e.getBoundingClientRect();
    if (r.height < 30 && !e.closest('.mini, .fila, .tabla, .datos, p')) avisos.push({ tipo: 'tactil_pequeno', alto: Math.round(r.height), e: nombre(e), texto: texto(e) });
  }
  // 4) Texto cortado en una línea sin puntos suspensivos
  for (const e of raiz.querySelectorAll('*')) {
    if (!visible(e) || e.children.length) continue;
    const cs = getComputedStyle(e);
    if (e.scrollWidth > e.clientWidth + 2 && cs.overflow.includes('hidden') && cs.textOverflow !== 'ellipsis') avisos.push({ tipo: 'texto_cortado', e: nombre(e), texto: texto(e) });
  }
  return avisos;
})();
