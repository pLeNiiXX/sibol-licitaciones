"""Traducir un PDF manteniendo el diseño.
  extraer: python3 pdf_bloques.py extraer original.pdf bloques.json
  aplicar: python3 pdf_bloques.py aplicar original.pdf bloques.json traduccion.json salida.pdf
bloques.json = [{id, pagina, bbox, limite_x, texto, tam, negrita, color, lineas, alinear}]
traduccion.json = {id: "texto traducido"}  (lo que no esté, se deja como está)
Unidad = párrafo (no el «bloque» del PDF, que a veces junta varios párrafos y viñetas).
Se borra solo el TEXTO del párrafo: líneas de tabla, logos, sellos girados y viñetas se quedan.
La traducción va en la misma caja; si no cabe, primero se ensancha hasta el borde de la
celda/columna y solo después se reduce la letra.
"""
import sys, json, re, fitz

LETRAS = r'[^A-Za-zÁÉÍÓÚÑÜáéíóúñü]'

def es_traducible(t):
    t = t.strip()
    if len(re.sub(LETRAS, '', t)) < 2: return False
    if re.fullmatch(r'(https?://|www\.)\S+', t): return False
    if re.fullmatch(r'[A-Z0-9]{16,}', t) and re.search(r'\d', t): return False   # códigos de validación (sin espacios y con cifras)
    return True

def es_vineta(s):
    t = s['text'].strip()
    if len(t) > 2: return False
    if 'Symbol' in s['font'] or 'Wingding' in s['font']: return True
    if t == 'o': return 'Courier' in s['font']          # «o» de viñeta en Courier, no la conjunción
    return t in ('-', '•', '·', '–', '', '▪')

def lineas_de(page):
    """Líneas horizontales con sus spans (sin viñetas iniciales)."""
    out = []
    for b in page.get_text('rawdict')['blocks']:
        if b['type'] != 0: continue
        for l in b['lines']:
            if not (abs(l['dir'][0] - 1) < 0.01 and abs(l['dir'][1]) < 0.01): continue
            # Trozos por letras: un mismo «span» puede llevar etiqueta y valor de dos celdas
            # separados solo por desplazamiento; se corta donde hay un hueco de más de 15 pt.
            spans = []
            for sp in l['spans']:
                trozo = []; ultima = None   # última letra visible (los espacios no cuentan)
                for ch in sp['chars']:
                    if ultima is not None and ch['c'].strip() and ch['bbox'][0] - ultima['bbox'][2] > 4:
                        spans.append(dict(sp, chars=trozo)); trozo = []
                    trozo.append(ch)
                    if ch['c'].strip(): ultima = ch
                if trozo: spans.append(dict(sp, chars=trozo))
            for sp in spans:
                sp['text'] = ''.join(ch['c'] for ch in sp['chars'])
                vis = [ch for ch in sp['chars'] if ch['c'].strip()] or sp['chars']
                sp['bbox'] = (vis[0]['bbox'][0], min(ch['bbox'][1] for ch in vis), vis[-1]['bbox'][2], max(ch['bbox'][3] for ch in vis))
            spans = [s for s in spans if s['text'].strip()]
            vineta = False
            while spans and es_vineta(spans[0]): spans.pop(0); vineta = True
            if not spans: continue
            txt = ''.join(s['text'] for s in spans).strip()
            bb = fitz.Rect(min(s['bbox'][0] for s in spans), min(s['bbox'][1] for s in spans),
                           max(s['bbox'][2] for s in spans), max(s['bbox'][3] for s in spans))
            out.append({'txt': txt, 'bb': bb, 'spans': spans, 'vineta': vineta, 'bloque': id(b)})
    return out

def agrupar(lineas, derecha=None):
    """Junta líneas consecutivas del mismo bloque/columna en párrafos."""
    pars = []
    for l in lineas:
        p = pars[-1] if pars else None
        nuevo = True
        if p and not l['vineta']:
            u = p['ult']
            alto = u['bb'].height
            misma_col = abs(l['bb'].x0 - p['x0']) < 25 or (l['bb'].x0 >= p['x0'] - 2 and l['bb'].x0 <= p['x0'] + 40)
            hueco = l['bb'].y0 - u['bb'].y1
            fin_frase = re.search(r'[.:;]$', u['txt']) and u['bb'].x1 < (derecha or p['xmax']) - 30
            if l['bloque'] == u['bloque'] and misma_col and -2 < hueco < alto * 0.9 and not fin_frase:
                nuevo = False
        if nuevo:
            pars.append({'lineas': [l], 'x0': l['bb'].x0, 'xmax': l['bb'].x1, 'ult': l})
        else:
            p['lineas'].append(l); p['ult'] = l; p['xmax'] = max(p['xmax'], l['bb'].x1)
    # xmax del bloque: para saber si una línea acaba antes del margen
    return pars

def extraer(pdf, salida):
    doc = fitz.open(pdf); out = []
    for pno, page in enumerate(doc):
        lineas = lineas_de(page)
        # ancho de referencia por bloque para detectar fin de párrafo
        xmax_bloque = {}
        for l in lineas: xmax_bloque[l['bloque']] = max(xmax_bloque.get(l['bloque'], 0), l['bb'].x1)
        derecha_texto = max([l['bb'].x1 for l in lineas] or [page.rect.width - 50])
        pars = agrupar(lineas, derecha_texto)
        verticales, horizontales, finas = [], [], []
        bb_ancho_min = 150   # rayas horizontales cortas = subrayados de títulos: no limitan
        for d in page.get_drawings():
            for it in d['items']:
                if it[0] == 'l':
                    a, b = it[1], it[2]
                    if abs(a.x - b.x) < 1 and abs(a.y - b.y) > 5: verticales.append((a.x, min(a.y, b.y), max(a.y, b.y)))
                    if abs(a.y - b.y) < 1 and abs(a.x - b.x) > 5:
                        horizontales.append((a.y, min(a.x, b.x), max(a.x, b.x)))
                        finas.append(fitz.Rect(min(a.x, b.x), a.y - max(d.get('width') or 1, 0.5) / 2, max(a.x, b.x), a.y + max(d.get('width') or 1, 0.5) / 2))
                elif it[0] == 're':
                    r = it[1]
                    if r.width < 2 and r.height > 5: verticales.append((r.x0, r.y0, r.y1))
                    elif r.height > 5:
                        verticales.append((r.x0, r.y0, r.y1)); verticales.append((r.x1, r.y0, r.y1))
                        horizontales.append((r.y0, r.x0, r.x1)); horizontales.append((r.y1, r.x0, r.x1))
                    elif r.height < 2 and r.width > 5:
                        finas.append(fitz.Rect(r))
                        if r.width > bb_ancho_min: horizontales.append((r.y0, r.x0, r.x1))
        # Una línea suelta con un hueco grande entre trozos (etiqueta | valor de una tabla) se
        # parte en varias unidades «idN_k». Los ids del resto no cambian.
        unidades = []
        for i, p in enumerate(pars):
            if len(p['lineas']) == 1:
                l = p['lineas'][0]; grupos = [[l['spans'][0]]]
                for sp in l['spans'][1:]:
                    xa, xb = grupos[-1][-1]['bbox'][2], sp['bbox'][0]
                    borde = any(xa - 1 < x < xb + 1 and ya < l['bb'].y1 and yb > l['bb'].y0 for (x, ya, yb) in verticales)
                    if borde: grupos.append([sp])
                    else: grupos[-1].append(sp)
                if len(grupos) > 1:
                    for k, g in enumerate(grupos):
                        bbg = fitz.Rect(g[0]['bbox']);
                        for sp in g: bbg |= fitz.Rect(sp['bbox'])
                        ll = {'txt': ''.join(sp['text'] for sp in g).strip(), 'bb': bbg, 'spans': g, 'vineta': False, 'bloque': l['bloque']}
                        unidades.append((f'{i}_{k}', {'lineas': [ll], 'x0': bbg.x0, 'xmax': bbg.x1, 'ult': ll}))
                    continue
            unidades.append((str(i), p))
        pars = [u[1] for u in unidades]
        # Marcadores sin letras («1)», «a.») que van en la primera línea de un párrafo y quedan
        # dentro de su caja: se borrarían con él, así que se guardan para escribirlos delante.
        marcadores = [p['lineas'][0] for (_, p) in unidades if len(p['lineas']) == 1
                      and not es_traducible(p['lineas'][0]['txt']) and len(p['lineas'][0]['txt']) <= 4]
        for (i, p) in unidades:
            partes = []
            for l in p['lineas']:
                t = l['txt']
                if partes and partes[-1].endswith('-') and not partes[-1].endswith(' -'): partes[-1] = partes[-1][:-1] + t
                else: partes.append(t)
            texto = ' '.join(partes)
            if not es_traducible(texto): continue
            bb = fitz.Rect(p['lineas'][0]['bb'])
            for l in p['lineas']: bb |= l['bb']
            spans = [s for l in p['lineas'] for s in l['spans']]
            peso = lambda f: sum(len(s['text']) for s in spans if f(s))
            tam = max(set(round(s['size'], 1) for s in spans), key=lambda z: peso(lambda s: round(s['size'], 1) == z))
            negrita = peso(lambda s: s['flags'] & 16 or 'Bold' in s['font']) > 0.6 * peso(lambda s: True)
            # Hasta dónde puede crecer hacia la derecha: primera línea vertical o texto ajeno en la misma franja
            lim = derecha_texto
            for (x, ya, yb) in verticales:
                if x > bb.x1 - 1 and ya < bb.y1 - 1 and yb > bb.y0 + 1: lim = min(lim, x - 2)
            for q in pars:
                if q is p: continue
                qb = q['lineas'][0]['bb']
                if qb.x0 > bb.x1 - 1 and qb.y0 < bb.y1 and qb.y1 > bb.y0: lim = min(lim, qb.x0 - 3)
            # Hasta dónde puede crecer hacia abajo: el siguiente texto o línea horizontal debajo
            lim_y = page.rect.height - 40
            for q in pars:
                if q is p: continue
                qb = q['lineas'][0]['bb']
                if qb.y0 >= bb.y1 - 1 and qb.x0 < bb.x1 and qb.x1 > bb.x0: lim_y = min(lim_y, qb.y0 - 1)
            for (y, xa, xb) in horizontales:
                if y >= bb.y1 + 1.5 and xa < bb.x1 and xb > bb.x0: lim_y = min(lim_y, y - 1)
            # Subrayados: rayas finas justo bajo alguna línea y no más anchas que el texto
            subr = [r for r in finas if r.x0 >= bb.x0 - 4 and r.x1 <= bb.x1 + 6 and r.width > 8 and
                    any(l['bb'].y1 - 3 <= r.y0 <= l['bb'].y1 + 3 for l in p['lineas'])]
            prim = p['lineas'][0]['bb']
            prefijo = ' '.join(m['txt'] for m in marcadores if abs(m['bb'].y0 - prim.y0) < 2.5
                               and m['bb'].x1 <= prim.x0 + 1 and m['bb'].x0 >= bb.x0 - 1)
            n = len(p['lineas'])
            justif = n > 1 and bb.width > 300 and sum(abs(l['bb'].x1 - bb.x1) < 6 for l in p['lineas'][:-1]) >= 0.7 * (n - 1)
            out.append({'id': f'p{pno+1}n{i}', 'pagina': pno, 'bbox': [round(v, 2) for v in bb],
                        'limite_x': round(max(lim, bb.x1), 2), 'limite_y': round(max(lim_y, bb.y1), 2), 'texto': texto, 'tam': tam, 'negrita': bool(negrita),
                        'color': spans[0]['color'], 'lineas': n, 'alinear': 'justify' if justif else 'left',
                        'fuente': spans[0]['font'],
                        'subrayado': [[round(v, 2) for v in r] for r in subr], 'prefijo': prefijo})
    json.dump(out, open(salida, 'w'), ensure_ascii=False, indent=1)
    print(len(out), 'párrafos ·', sum(len(b['texto']) for b in out), 'caracteres')

def html_esc(s): return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

def aplicar(pdf, bloques_json, trad_json, salida):
    doc = fitz.open(pdf)
    bloques = json.load(open(bloques_json)); trad = json.load(open(trad_json))
    por_pagina = {}
    for b in bloques:
        t = trad.get(b['id'], '').strip()
        if t and t != b['texto'].strip(): por_pagina.setdefault(b['pagina'], []).append(b)
    faltan = [b['id'] for b in bloques if not trad.get(b['id'], '').strip()]
    encogidos = 0
    for pno, bs in por_pagina.items():
        page = doc[pno]
        for b in bs: page.add_redact_annot(fitz.Rect(b['bbox']) + (-0.3, -0.3, 0.3, 0.3))
        page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_NONE, text=fitz.PDF_REDACT_TEXT_REMOVE)
        for b in bs:
            for sr in b.get('subrayado', []):
                page.draw_rect(fitz.Rect(sr) + (-0.5, -0.6, 0.5, 0.6), color=None, fill=(1, 1, 1), width=0)
        for b in bs:
            r = fitz.Rect(b['bbox'])
            c = b['color']; rgb = f'rgb({(c>>16)&255},{(c>>8)&255},{c&255})'
            css = (f"body, p {{font-family: sans-serif; font-size: {b['tam']}pt; line-height: 1.12; color: {rgb}; margin: 0; padding: 0;"
                   f" text-align: {b['alinear']}; font-weight: {'bold' if b['negrita'] else 'normal'};"
                   f"{' text-decoration: underline;' if b.get('subrayado') else ''}}}")
            # Casillas y viñetas de fuentes de símbolos (zona privada Unicode) → equivalentes visibles
            limpio = re.sub('[\ue000-\uf8ff]', lambda m: '▪' if m.group() == '\uf0a7' else '☐', trad[b['id']].strip())
            if b.get('prefijo') and not trad[b['id']].strip().startswith(b['prefijo']):
                pre = re.sub('[\ue000-\uf8ff]', lambda m: '▪' if m.group() == '\uf0a7' else '☐', b['prefijo'])
                limpio = pre + ' ' + limpio
            html = f"<p>{html_esc(limpio)}</p>"
            # Por orden: misma caja → más ancha hasta el borde de la celda → más alta hasta lo
            # siguiente → ambas. Solo si nada de eso basta se reduce la letra (y se avisa).
            ly = max(b.get('limite_y', r.y1), r.y1 + b['tam'] * 0.35)
            cajas = [fitz.Rect(r.x0, r.y0, r.x1 + 1, r.y1 + b['tam'] * 0.35),
                     fitz.Rect(r.x0, r.y0, b['limite_x'], r.y1 + b['tam'] * 0.35),
                     fitz.Rect(r.x0, r.y0, r.x1 + 1, ly),
                     fitz.Rect(r.x0, r.y0, b['limite_x'], ly)]
            puesto = False
            for caja in cajas:
                pp = fitz.open().new_page(width=page.rect.width, height=page.rect.height)
                if pp.insert_htmlbox(caja, html, css=css, scale_low=1)[0] >= 0:
                    page.insert_htmlbox(caja, html, css=css, scale_low=1); puesto = True; break
            if not puesto:
                res = page.insert_htmlbox(cajas[-1], html, css=css, scale_low=0)
                encogidos += 1; print(f"  letra reducida en {b['id']} (escala {res[1]:.2f}): {b['texto'][:50]}")

    doc.save(salida, garbage=3, deflate=True)
    print('ok', salida, '· sin traducción:', len(faltan), '· con letra reducida:', encogidos)

if __name__ == '__main__':
    if sys.argv[1] == 'extraer': extraer(sys.argv[2], sys.argv[3])
    else: aplicar(*sys.argv[2:6])
