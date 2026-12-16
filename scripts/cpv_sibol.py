"""Mapa «código CPV europeo → referencias SIBOL» (spec §6b).

Lee la lista oficial CPV 2008 en español (código CODICE de PLACSP, 9.454 códigos) y la tarifa
2026 (datos/catalogo_sibol_2026.tsv) y escribe:
  datos/cpv_nombres.json  {cpv: nombre oficial}
  datos/cpv_sibol.json    [{cpv, nombre, familia, grupo, refs:[{pn, descripcion, pvp}]}]
Uso: python3 scripts/cpv_sibol.py <cpv.json de CODICE>
Las reglas de abajo son el único sitio donde se decide qué CPV encaja con qué sección de la
tarifa. Si cambia la tarifa: regenerar datos/catalogo_sibol_2026.tsv y volver a ejecutar.
"""
import sys, json, re, html, os

RAIZ = os.path.join(os.path.dirname(__file__), '..')
cpv_oficial = {k: html.unescape(v).rstrip('.') for k, v in json.load(open(sys.argv[1])).items()}

# ── tarifa por secciones ─────────────────────────────────────────────────────
refs, seccion = [], ''
for linea in open(os.path.join(RAIZ, 'datos/catalogo_sibol_2026.tsv'), encoding='utf-8'):
    linea = linea.rstrip('\n')
    if linea.startswith('## '): seccion = linea[3:].strip(); continue
    if not linea.strip() or linea.startswith('#'): continue
    partes = linea.split('\t')
    if len(partes) < 2: continue
    pvp = partes[2].strip() if len(partes) > 2 else ''
    refs.append({'pn': partes[0].strip(), 'descripcion': partes[1].strip(), 'pvp': float(pvp) if re.fullmatch(r'[\d.]+', pvp) else None, 'seccion': seccion})

# ── reglas: grupo de producto → secciones de la tarifa → CPV donde encaja ─────
# (seccion = expresión sobre el nombre de la sección; desc = filtro opcional sobre la descripción)
REGLAS = [
    ('respiratoria', 'Mascarillas autofiltrantes FFP', r'^Gama (PLUS|ECO|REUTILIZABLE)$', None,
     ['18143000', '35113400', '35113000', '33199000', '33140000', '33141000']),
    ('respiratoria', 'Semimáscaras y filtros', r'BUCONASALES|^FILTROS|KIT SEMIMASCARAS|SEMIMASCARA|ACCESORIOS Y RECAMBIOS PARA (SEMIMASCARAS|FILTROS)|^20[34]0|^10[0-9] |^20[0-9] ', None,
     ['35814000', '18143000', '35113400', '35113200', '44611200', '35113000']),
    ('respiratoria', 'Máscaras de visión total', r'VISI[OÓ]N TOTAL|^MASCARA TR', None,
     ['35814000', '18143000', '35113200', '44611200', '35113000']),
    ('respiratoria', 'Turbo, línea de aire y chorreado', r'TURBO|LINEA DE AIRE|AIRE FRESCO|CHORREADOS|KIT RL|SET TURBINA|CFU', None,
     ['44611200', '35113000', '18143000', '35113200']),
    ('respiratoria', 'Equipos de respiración autónoma (ERA)', r'KIT ERA|ESPALDERA|M[AÁ]SCARA PARA ERA|^REGULADOR|BOTELLAS PARA AIRE|SEMIAUTONOMOS|CARROS|DESPIECES|EQUIPOS AUTONOMOS|^FUGE|TR 2002 BN', None,
     ['35111100', '44611200', '44611100', '35113200', '35111000', '35110000', '35112000']),
    ('respiratoria', 'Equipos de escape', r'ESCAPE|EEBD|OXIGENO QUIMICO', None,
     ['35111400', '35113000', '44611200', '35814000', '35112000']),
    ('servicios', 'Revisión y mantenimiento de equipos respiratorios', r'TEST EQUIPMENT|MANTENIMIENTO', None,
     ['50610000', '50413200', '50413000', '50410000', '50600000', '71632100']),
    ('ocular', 'Gafas de protección', r'GAFAS|Gafas|Panor[aá]micas|Accesorios para gafas', None,
     ['33735000', '33735100', '33735200', '33734000', '18142000', '35113000']),
    ('ocular', 'Visores y pantallas faciales', r'Visores|Visor', None,
     ['18142000', '33735000', '35113000', '18444000']),
    ('auditiva', 'Protección auditiva', r'Auriculares|Tapones|^Modelos O[SR]', None,
     ['18143000', '35113400', '35113000']),
    ('cabeza', 'Cascos y accesorios', r'Cascos de Protecci|Accesorios/Repuestos Casco|Adaptador y Visor a Casco 3772', None,
     ['18444000', '18444100', '18444110', '18444111', '18444200', '35113000']),
    ('manos', 'Guantes de protección', r'^GUANTES', None,
     ['18141000', '18424000', '18424500', '18143000']),
    ('deteccion', 'Detección de gases', r'DETECTOR', None,
     ['38431100', '38432100', '38543000', '38545000', '38431000', '38432000', '35121000']),
    ('soldadura', 'Cortinas, lamas y biombos de soldadura', r'Cortinas, Lamas', r'CORTINA|BIOMBO|LAMA|ganchos|lamas',
     ['39515000', '39515100', '44212329', '35113000', '42662000']),
    ('otros', 'Mantas apagafuego', r'Cortinas, Lamas', r'MANTA',
     ['39525400', '35111000']),
    ('otros', 'Traje aluminizado', r'Cortinas, Lamas', r'TRAJE ALUMINIZADO|antical',
     ['18143000', '35113400', '35113410']),
    ('servicios', 'Formación, fit test y laboratorio', r'^SERVICIOS', None,
     ['80550000', '80560000', '80610000', '71600000', '71630000']),
]

mapa = {}
for familia, grupo, re_sec, re_desc, cpvs in REGLAS:
    sel = [r for r in refs if re.search(re_sec, r['seccion']) and (not re_desc or re.search(re_desc, r['descripcion'], re.I))]
    vistos = set(); unicos = []
    for r in sel:
        if r['pn'] in vistos: continue
        vistos.add(r['pn']); unicos.append({'pn': r['pn'], 'descripcion': r['descripcion'], 'pvp': r['pvp']})
    if not unicos: print('⚠ sin referencias:', grupo); continue
    for c in cpvs:
        assert c in cpv_oficial, f'CPV inexistente {c}'
        mapa.setdefault(c, []).append({'familia': familia, 'grupo': grupo, 'refs': unicos})

salida = []
for c, grupos in sorted(mapa.items()):
    for g in grupos:
        salida.append({'cpv': c, 'nombre': cpv_oficial[c], 'familia': g['familia'], 'grupo': g['grupo'], 'refs': g['refs']})
json.dump(cpv_oficial, open(os.path.join(RAIZ, 'datos/cpv_nombres.json'), 'w'), ensure_ascii=False)
json.dump(salida, open(os.path.join(RAIZ, 'datos/cpv_sibol.json'), 'w'), ensure_ascii=False, indent=1)
asignadas = {r['pn'] for g in salida for r in g['refs']}
print(f"{len(mapa)} códigos CPV con referencias SIBOL · {len(salida)} filas · {len(asignadas)} de {len({r['pn'] for r in refs})} referencias de la tarifa asignadas")
sin = sorted({(r['seccion']) for r in refs if r['pn'] not in asignadas})
print('Secciones sin asignar:', sin)
