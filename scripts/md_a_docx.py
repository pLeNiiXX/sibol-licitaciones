"""Markdown sencillo → Word con estilo SIBOL (azul #122B53, Arial).
Soporta: #/##/###/#### títulos, párrafos, listas «- » y «1. », tablas |a|b| y **negrita**.
Uso: python3 scripts/md_a_docx.py entrada.md salida.docx "Texto de cabecera"
"""
import re, sys
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

AZUL = RGBColor(0x12, 0x2B, 0x53)
entrada, salida = sys.argv[1], sys.argv[2]
cabecera = sys.argv[3] if len(sys.argv) > 3 else ''

doc = Document()
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(29.7), Cm(21.0)
sec.left_margin = sec.right_margin = Cm(2.2)
sec.top_margin, sec.bottom_margin = Cm(2.0), Cm(2.0)

base = doc.styles['Normal']
base.font.name = 'Arial'; base.font.size = Pt(10)
base.element.rPr.rFonts.set(qn('w:eastAsia'), 'Arial')
base.paragraph_format.space_after = Pt(5)
base.paragraph_format.line_spacing = 1.15
for nivel, tam in [(1, 17), (2, 14), (3, 11.5), (4, 10.5)]:
    st = doc.styles[f'Heading {nivel}']
    st.font.name = 'Arial'; st.font.size = Pt(tam); st.font.bold = True; st.font.color.rgb = AZUL
    st.element.rPr.rFonts.set(qn('w:asciiTheme'), 'minorHAnsi') if False else None
    rf = st.element.rPr.rFonts; rf.set(qn('w:ascii'), 'Arial'); rf.set(qn('w:hAnsi'), 'Arial')
    st.paragraph_format.space_before = Pt(14 if nivel <= 2 else 10); st.paragraph_format.space_after = Pt(5)
    st.paragraph_format.keep_with_next = True

def campo(parrafo, instr):
    r = parrafo.add_run()
    for tipo, txt in [('begin', None), (None, instr), ('end', None)]:
        if tipo:
            e = OxmlElement('w:fldChar'); e.set(qn('w:fldCharType'), tipo); r._r.append(e)
        else:
            e = OxmlElement('w:instrText'); e.set(qn('xml:space'), 'preserve'); e.text = txt; r._r.append(e)

if cabecera:
    p = sec.header.paragraphs[0]; r = p.add_run(cabecera); r.font.size = Pt(8); r.font.color.rgb = RGBColor(0x5E, 0x65, 0x73)
pie = sec.footer.paragraphs[0]; pie.alignment = WD_ALIGN_PARAGRAPH.RIGHT
r = pie.add_run('Pag. '); r.font.size = Pt(8); campo(pie, 'PAGE')

def texto(parrafo, s):
    for i, trozo in enumerate(re.split(r'\*\*', s)):
        if trozo:
            run = parrafo.add_run(trozo); run.bold = (i % 2 == 1)

def sombra(celda, color):
    tcPr = celda._tc.get_or_add_tcPr(); shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); shd.set(qn('w:fill'), color); tcPr.append(shd)

def tabla(filas):
    filas = [f for f in filas if not re.fullmatch(r'\|?\s*:?-{2,}.*', f.replace('|', '').strip() and f or 'x') and not re.fullmatch(r'\|(\s*:?-+:?\s*\|)+', f.strip())]
    celdas = [[c.strip() for c in f.strip().strip('|').split('|')] for f in filas]
    n = max(len(c) for c in celdas)
    t = doc.add_table(rows=len(celdas), cols=n); t.style = 'Table Grid'
    for i, fila in enumerate(celdas):
        for j in range(n):
            c = t.cell(i, j); c.text = ''
            p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(1)
            texto(p, fila[j] if j < len(fila) else '')
            for run in p.runs:
                run.font.size = Pt(9)
                if i == 0: run.bold = True; run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            if i == 0: sombra(c, '122B53')
    doc.add_paragraph()

lineas = open(entrada, encoding='utf-8').read().split('\n')
i = 0
while i < len(lineas):
    l = lineas[i]
    if l.startswith('|'):
        bloque = []
        while i < len(lineas) and lineas[i].startswith('|'):
            bloque.append(lineas[i]); i += 1
        tabla(bloque); continue
    m = re.match(r'^(#{1,4}) (.*)', l)
    if m:
        doc.add_heading(m.group(2), level=len(m.group(1)))
    elif re.match(r'^- ', l):
        texto(doc.add_paragraph(style='List Bullet'), l[2:])
    elif re.match(r'^\d+\. ', l):
        texto(doc.add_paragraph(style='List Number'), re.sub(r'^\d+\. ', '', l))
    elif l.strip():
        texto(doc.add_paragraph(), l)
    i += 1

doc.save(salida)
print('ok', salida)
