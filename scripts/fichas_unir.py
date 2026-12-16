#!/usr/bin/env python3
"""Une datos/fichas_partes/*.json en datos/fichas_sibol.json, lo valida y saca el inventario.

  python3 scripts/fichas_unir.py

Comprueba que cada dato cita una fuente que existe y una página que existe, y que lo esencial
del dato (normas, clases, cifras) aparece de verdad en esa página. Lo que no cuadra sale como
aviso y se apunta en el producto (`dudas_validacion`) para revisarlo a mano.

Escribe:
  datos/fichas_sibol.json          una entrada por P/N de la tarifa, con fichero y página de cada dato
  datos/fichas_sibol_resumen.tsv   una línea por P/N (lo que mira primero la tarea de resúmenes)
  docs/FICHAS_INVENTARIO.md        qué P/N tienen ficha y cuáles no
"""
import json, re, sys, unicodedata
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DATOS = RAIZ / "datos"
CAMPOS = ["normas", "clase", "valvula", "tallas", "materiales", "peso", "conexion", "certificacion", "otros"]
ESTADOS = {"con_ficha", "solo_catalogo", "sin_ficha", "no_aplica"}
RECAMBIO = re.compile(r"ACCESORIOS|RECAMBIOS|DESPIECES|MANTENIMIENTO|SERVICIOS|Accesorios", re.I)


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper()
    return re.sub(r"[\s\-–:+./,()]+", "", s)


def tarifa():
    filas, sec = [], ""
    for l in (DATOS / "catalogo_sibol_2026.tsv").read_text(encoding="utf-8").splitlines():
        if l.startswith("## "):
            sec = l[3:].strip(); continue
        if l.startswith("#") or not l.strip():
            continue
        p = l.split("\t")
        if len(p) >= 2 and p[0] != "MONTURAS":
            filas.append((p[0].strip(), p[1].strip(), sec))
    return filas


def paginas(fid):
    t = (DATOS / "fichas_txt" / f"{fid}.txt").read_text(encoding="utf-8")
    trozos = re.split(r"^=== página (\d+) ===$", t, flags=re.M)
    return {int(trozos[i]): trozos[i + 1] for i in range(1, len(trozos) - 1, 2)}


def claves(v):
    """Trozos que tienen que estar literalmente en la página: normas, clases, cifras."""
    k = re.findall(r"\b(?:EN|ISO|UNE|ANSI)\s?(?:ISO\s?)?\d{2,5}(?:-\d)?", v, flags=re.I)
    k += re.findall(r"\bFFP[123]\b|\b[ABEK][123]\b|\bP[123]\b|\bSNR\b|\b\d+(?:[.,]\d+)?\b", v)
    return [x for x in k if len(norm(x)) >= 2]


def main():
    fuentes = {}
    for l in (DATOS / "fichas_indice.tsv").read_text(encoding="utf-8").splitlines()[1:]:
        i, t, idi, p, c, r = l.split("\t")
        fuentes[i] = {"fichero": r, "tipo": t, "idioma": idi, "paginas": int(p)}
    partes = {}
    datos = lambda e: sum(len(e.get(c) or []) for c in CAMPOS)
    for f in sorted((DATOS / "fichas_partes").glob("*.json")):
        for pn, e in json.loads(f.read_text(encoding="utf-8")).items():
            # Un P/N que sale en dos secciones (p. ej. máscara suelta y en un set): manda la entrada con más datos
            if pn not in partes or datos(e) > datos(partes[pn]):
                partes[pn] = e
    cache, avisos, usadas, sin_texto = {}, [], set(), set()
    productos = {}
    for pn, desc, sec in tarifa():
        e = partes.get(pn)
        if e is None:
            avisos.append(f"{pn}: ninguna parte lo trae → sin_ficha")
            e = {"ficha": "sin_ficha"}
        if e.get("ficha") not in ESTADOS:
            avisos.append(f"{pn}: estado raro «{e.get('ficha')}»")
        dudas = []
        for c in CAMPOS:
            lista = e.get(c) or []
            if not isinstance(lista, list):
                lista = [lista]
            limpia = []
            for d in lista:
                if not isinstance(d, dict) or not str(d.get("v", "")).strip():
                    continue
                fid, pag = d.get("f"), d.get("p")
                if fid not in fuentes:
                    dudas.append(f"{c}: fuente desconocida «{fid}»"); continue
                try:
                    pag = int(pag)
                except (TypeError, ValueError):
                    dudas.append(f"{c}: «{d['v']}» sin página"); continue
                if fid not in cache:
                    cache[fid] = paginas(fid)
                txt = cache[fid].get(pag)
                if txt is None:
                    dudas.append(f"{c}: {fid} no tiene página {pag}"); continue
                # «no consta X» es una constatación (sirve para decir que NO tenemos X), no un dato a buscar.
                # Las fuentes sin texto (PDF que es solo imagen) se leyeron a ojo: no hay con qué comparar.
                falta = [] if re.search(r"no consta", str(d["v"]), re.I) else [k for k in claves(str(d["v"])) if norm(k) not in norm(txt)]
                if falta and len(re.sub(r"\s", "", "".join(cache[fid].values()))) < 200:
                    sin_texto.add(fid); falta = []
                if falta:
                    dudas.append(f"{c}: «{d['v']}» → no veo {', '.join(falta[:4])} en {fid} p. {pag}")
                usadas.add(fid)
                limpia.append({"v": str(d["v"]).strip(), "f": fid, "p": pag})
            e[c] = limpia
        nc = set(e.get("no_consta") or [])
        nc |= {c for c in CAMPOS if not e[c] and c != "otros"}
        e["no_consta"] = sorted(nc)
        if dudas:
            e["dudas_validacion"] = dudas
            avisos += [f"{pn}: {x}" for x in dudas]
        e["descripcion_tarifa"] = desc
        e["seccion"] = sec
        e["fuentes"] = sorted({d["f"] for c in CAMPOS for d in e[c]} | set(e.get("fuentes") or []) & set(fuentes))
        if e["ficha"] in ("con_ficha", "solo_catalogo") and not any(e[c] for c in CAMPOS):
            avisos.append(f"{pn}: dice «{e['ficha']}» pero no trae ningún dato")
        orden = ["descripcion_tarifa", "seccion", "ficha", "fuentes", *CAMPOS, "no_consta", "aviso", "dudas_validacion"]
        productos[pn] = {k: e[k] for k in orden if k in e and e[k] not in ("", None)}

    salida = {
        "version": 1,
        "generado": date.today().isoformat(),
        "explicacion": ("Datos técnicos de cada P/N de la tarifa 2026 sacados de las fichas técnicas. Cada dato: "
                        "v = valor tal cual, f = id de la fuente (ver «fuentes»), p = página del PDF. "
                        "ficha: con_ficha | solo_catalogo (solo sale en el catálogo del fabricante) | sin_ficha | no_aplica. "
                        "Lo que no consta va en no_consta: NO se deduce."),
        "fuentes": {k: v for k, v in fuentes.items() if k in usadas},
        "productos": productos,
    }
    (DATOS / "fichas_sibol.json").write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")

    # Resumen en una línea por P/N
    def corto(e, c, n=4):
        return "; ".join(d["v"] for d in e.get(c, [])[:n])
    with open(DATOS / "fichas_sibol_resumen.tsv", "w", encoding="utf-8") as f:
        f.write("# Una línea por P/N: estado de ficha · normas · clase/marcado · fuente principal. Detalle y páginas en fichas_sibol.json\n")
        f.write("pn\tficha\tdescripcion_tarifa\tnormas\tclase\tfuente\n")
        for pn, e in productos.items():
            fu = e.get("fuentes", [""])[0] if e.get("fuentes") else ""
            f.write(f"{pn}\t{e['ficha']}\t{e['descripcion_tarifa']}\t{corto(e, 'normas')}\t{corto(e, 'clase')}\t{fu}\n")

    # Inventario
    por_sec = defaultdict(Counter)
    for pn, e in productos.items():
        por_sec[e["seccion"]][e["ficha"]] += 1
    tot = Counter(e["ficha"] for e in productos.values())
    principales = {pn: e for pn, e in productos.items() if not RECAMBIO.search(e["seccion"]) and e["ficha"] != "no_aplica"}
    tp = Counter(e["ficha"] for e in principales.values())
    L = [f"# Inventario de fichas técnicas SIBOL ({date.today().isoformat()})", "",
         "Generado por `scripts/fichas_unir.py` a partir de `datos/fichas_sibol.json`. No editar a mano.", "",
         f"- **{len(productos)} P/N** en la tarifa 2026 (`datos/catalogo_sibol_2026.tsv`).",
         f"- Con ficha técnica propia: **{tot['con_ficha']}** · solo en el catálogo del fabricante: **{tot['solo_catalogo']}** · "
         f"sin ficha: **{tot['sin_ficha']}** · no aplica (servicios, mantenimientos): **{tot['no_aplica']}**.",
         f"- Contando solo productos (sin recambios, accesorios ni servicios): **{len(principales)}** P/N → "
         f"{tp['con_ficha']} con ficha, {tp['solo_catalogo']} solo catálogo, **{tp['sin_ficha']} sin nada**.",
         f"- Fuentes leídas: {len(fuentes)} PDF (`datos/fichas_indice.tsv`); usadas en algún dato: {len(usadas)}.",
         f"- Datos que la validación automática no pudo confirmar en su página: {sum(len(e.get('dudas_validacion', [])) for e in productos.values())} "
         "(van en `dudas_validacion` de cada P/N).", "",
         "## Por sección de la tarifa", "", "| Sección | Con ficha | Solo catálogo | Sin ficha | No aplica |", "|---|---:|---:|---:|---:|"]
    for s, c in por_sec.items():
        L.append(f"| {s} | {c['con_ficha']} | {c['solo_catalogo']} | {c['sin_ficha']} | {c['no_aplica']} |")
    L += ["", "## Productos SIN ficha (sin contar recambios ni servicios)", ""]
    sec_ant = None
    for pn, e in principales.items():
        if e["ficha"] != "sin_ficha":
            continue
        if e["seccion"] != sec_ant:
            L.append(f"\n**{e['seccion']}**\n"); sec_ant = e["seccion"]
        L.append(f"- `{pn}` {e['descripcion_tarifa']}")
    L += ["", "## Solo con datos del catálogo del fabricante (mejor pedir la ficha)", ""]
    for pn, e in principales.items():
        if e["ficha"] == "solo_catalogo":
            L.append(f"- `{pn}` {e['descripcion_tarifa']} — {', '.join(e.get('fuentes', []))}")
    (RAIZ / "docs" / "FICHAS_INVENTARIO.md").write_text("\n".join(L) + "\n", encoding="utf-8")

    print(f"{len(productos)} P/N · {dict(tot)} · productos: {dict(tp)}")
    if sin_texto:
        print(f"Fuentes sin texto (leídas de la imagen, sin validación automática): {', '.join(sorted(sin_texto))}")
    print(f"{len(avisos)} avisos de validación")
    for a in avisos[:60]:
        print("  -", a)
    if len(avisos) > 60:
        print(f"  … y {len(avisos) - 60} más (ver dudas_validacion en fichas_sibol.json)")


if __name__ == "__main__":
    main()
