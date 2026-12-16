#!/usr/bin/env python3
"""Reúne las fichas técnicas de SIBOL y las pasa a texto página a página.

Salida (no se publica, como todo lo que no es web/):
  datos/fichas_txt/<id>.txt   texto con «=== página N ===» delante de cada página
  datos/fichas_indice.tsv     id · tipo · idioma · páginas · caracteres · ruta original

Lo lee la gente que rellena datos/fichas_sibol.json (scripts/fichas_unir.py lo valida).
Repetible: python3 scripts/fichas_extraer.py
"""
import hashlib, os, re, subprocess, sys, unicodedata
from pathlib import Path

HOME = Path.home()
RAIZ = Path(__file__).resolve().parent.parent
TXT = RAIZ / "datos" / "fichas_txt"

# (carpeta o fichero, tipo). tipo = ficha | catalogo (catálogo del fabricante: vale si no hay ficha)
FUENTES = [
    (HOME / "Documents/Claude/Projects/Sibol/PDF_FICHAS_NUEVO FORMATO", "ficha"),
    (HOME / "Documents/Claude/Projects/Sibol/Fichas tecnicas Guantes ES", "ficha"),
    (HOME / "Documents/Claude/Projects/Sibol/Crescendo", "ficha"),
    (HOME / "Documents/Claude/Projects/Sibol/RPD3001_ProductSheet_ES.pdf", "ficha"),
    (HOME / "Desktop/Sibol/01_Productos/Proteccion respiratoria/Fichas técnicas Europa", "ficha"),
    (HOME / "Desktop/Sibol/01_Productos/Proteccion respiratoria/FichaTecnica_330_P3DVC_WSB14011020.pdf", "ficha"),
    (HOME / "Desktop/Sibol/01_Productos/Proteccion de guantes/Guantes piramex/Fichas técnicas", "ficha"),
    (HOME / "Desktop/Sibol/01_Productos/Proteccion respiratoria/Guantes/SIBOL GUANTES.pdf", "catalogo"),
    (HOME / "Desktop/Sibol/03_Marketing/Catalogos por sectores/Fichas tecnicas", "ficha"),
    (HOME / "Desktop/Sibol/06_Web/Web Sibol/Ficha técnica", "ficha"),
    (HOME / "Desktop/Sibol/Fichas tecnicas Tapones", "ficha"),
    (HOME / "Desktop/Sibol/04_Comercial/SK1203_Guia_tecnica_cliente.pdf", "ficha"),
    (HOME / "Downloads/FICHAS TÉCNICAS", "ficha"),
    (HOME / "Downloads/ST_112190000-TR-82_ES.pdf", "ficha"),
    (HOME / "Downloads/ST_112220000-TR-82-vetro_ES.pdf", "ficha"),
    (HOME / "Downloads/ST_113020000-TR2002-CL2_ES.pdf", "ficha"),
    (HOME / "Downloads/ST_203-A2B2E2K2HgP3_ES-2024.pdf", "ficha"),
    (HOME / "Downloads/HEAD_F_ES-1.pdf", "ficha"),
    (HOME / "Downloads/IRIS-2_F_ES.pdf", "ficha"),
    (HOME / "Downloads/KARA_F_ES.pdf", "ficha"),
    (HOME / "Downloads/KIT-FORESTAL_F_ES.pdf", "ficha"),
    (HOME / "Downloads/Sitecore_F_SIBOL_ES.pdf", "ficha"),
    (HOME / "Downloads/Ficha técnica sordin.pdf", "ficha"),
    (HOME / "Downloads/Ficha técnica Tapón protector para trabajo.pdf", "ficha"),
    # Catálogos del fabricante: solo para lo que no tiene ficha propia (ERA, turbo, máscaras…)
    (HOME / "Downloads/Spasciani_Catalogo_2024_ENG_low.pdf", "catalogo"),
    (HOME / "Desktop/Sibol/04_Comercial/Catalogos y tarifas/Catalogo - Tarifas 2026 sin precios SIBOL.pdf", "catalogo"),
]
# Lo obsoleto, lo que no es producto nuestro y el material de marketing se queda fuera
FUERA = re.compile(r"obso|/OBSOLET|PRESENTACIONES_SEMMCO|Comparaci[oó]n del modelo|COMPARATI|Escrito|"
                   r"Recomendacion_MANTEN|Safety Data Sheet|Ficha Seguridad|brochure|Brochure|"
                   r"CERTIFICADO BOTELLAS|IFU010219|_INGESA|_XUNTA|_OSAKIDETZA", re.I)


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_")[:70]


def idioma(ruta):
    r = ruta.upper()
    if re.search(r"_ENG|_EN[ _.]|_EN$|ENG\b|_EU_|PRODUCT_SHEET\.PDF|PRODUCTSHEET\.PDF|PRODUCTSHEET_EN|DATASHEET\.PDF|SPEC\.PDF|2EN|\(INGLES\)|CATALOGO_2024_ENG", r):
        return "en"
    if re.search(r"_IT\b|_IT[ _/]|IT_FR", r):
        return "it"
    if re.search(r"_FR\b|_FR\.|FICHE|FRAN", r) and "_ES" not in r:
        return "fr"
    return "es"


def pdfs():
    for f, tipo in FUENTES:
        if f.is_file():
            yield f, tipo
        elif f.is_dir():
            for p in sorted(f.rglob("*")):
                if p.suffix.lower() == ".pdf" and not FUERA.search(str(p)):
                    yield p, tipo
        else:
            print(f"  ! no existe: {f}", file=sys.stderr)


def main():
    TXT.mkdir(parents=True, exist_ok=True)
    vistos, filas = {}, []
    for p, tipo in pdfs():
        h = hashlib.sha1(p.read_bytes()).hexdigest()
        if h in vistos:  # el mismo PDF guardado en dos sitios
            continue
        fid = slug(p.stem)
        n = 2
        while fid in {v for v in vistos.values()}:
            fid = f"{slug(p.stem)}_{n}"; n += 1
        vistos[h] = fid
        try:
            pags = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", str(p)], capture_output=True, text=True).stdout).group(1))
        except Exception:
            pags = 0
        partes = []
        for i in range(1, pags + 1):
            t = subprocess.run(["pdftotext", "-layout", "-f", str(i), "-l", str(i), str(p), "-"],
                               capture_output=True, text=True).stdout
            partes.append(f"=== página {i} ===\n{t.strip()}\n")
        texto = "\n".join(partes)
        (TXT / f"{fid}.txt").write_text(f"# Fuente: {p}\n# Tipo: {tipo}\n\n{texto}", encoding="utf-8")
        chars = len(re.sub(r"\s|=== página \d+ ===", "", texto))
        filas.append((fid, tipo, idioma(str(p)), pags, chars, str(p).replace(str(HOME), "~")))
    with open(RAIZ / "datos" / "fichas_indice.tsv", "w", encoding="utf-8") as f:
        f.write("id\ttipo\tidioma\tpaginas\tcaracteres\truta\n")
        for r in filas:
            f.write("\t".join(map(str, r)) + "\n")
    sin = [r for r in filas if r[4] < 200]
    print(f"{len(filas)} PDF distintos → datos/fichas_txt/ ({len(sin)} casi sin texto: escaneados o solo imagen)")
    for r in sin:
        print("   sin texto:", r[5])


if __name__ == "__main__":
    main()
