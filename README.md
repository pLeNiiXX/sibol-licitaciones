# SIBOL Licitaciones

Radar diario de licitaciones públicas de **EPI** en España (PLACSP + plataformas
autonómicas agregadas + Cataluña al momento por la PSCP) y Europa (TED), con resumen de
pliegos por IA y seguimiento.

- **Qué y por qué:** [docs/PROMPT_DESARROLLADO.md](docs/PROMPT_DESARROLLADO.md) (el «contrato» del proyecto).
- **Cómo se resumen los pliegos:** [docs/RESUMEN_PLIEGOS.md](docs/RESUMEN_PLIEGOS.md).

## Piezas

| Pieza | Dónde | Cuándo |
|---|---|---|
| Recolector (PSCP + PLACSP + TED + webs propias → filtro EPI → nota de encaje) | Edge Function `lc-recolector` en Supabase `hjohwgratesdywyycaai` (código en `supabase/functions/lc-recolector/`) | Cada hora, minuto 17 (pg_cron `lc-recolector`); TED cada 6 h; webs de Cámaras Gijón/Madrid y Fundación ONCE cada 7 días (`webs.js`) |
| Cuándo entra lo nuevo | Cataluña (PSCP): en menos de 1 h 15 min. Estado (PLACSP): esa noche hacia las 21:17 (foto diaria de las ~20:15; si la Plataforma se salta un día, como el 20-oct-2026, más). Resto de autonomías (agregado PLACSP): al día siguiente a las 3:17. Medición en `docs/PROMPT_DESARROLLADO.md` §3 | — |
| Base de datos | Tablas `lc_*` en el mismo Supabase (`sql/001`…`010`). Lo catalán (PSCP y su copia del agregado) vive en una sola fila `pscp:<UUID del expediente>` (`sql/009`) | — |
| Mapa CPV → artículos SIBOL | `lc_cpv` (9.454 nombres oficiales) + `lc_cpv_sibol` (qué referencias de la tarifa entran en cada CPV), generado por `scripts/cpv_sibol.py` | Al cambiar la tarifa |
| Lotes y señales rápidas | Columnas `lotes_modo`, `n_lotes`, `importe_abordable`, `senales` (las calcula `analizar()` en `nucleo.js`) | En cada pasada |
| Historial y competencia | Vista `lc_v_adjudicaciones` + función `lc_competencia()` (`sql/008`); pestaña «Competencia» y ficha de cada empresa | — |
| Panel web | https://sibol-licitaciones.netlify.app (carpeta `web/`), **abierto sin usuario**. Entra por «Inicio» (`#/inicio`): panel principal con 4 cifras, vencen pronto, seguimiento por estado, publicadas por día, calendario de plazos, nuevas por familia, llegar antes, actividad y fuentes (estructura del Dashboard de TenderYou; estética de la plantilla Feature de Framer en versión clara: fondo hueso, tarjetas blancas, dorado #FFDF7D, Geist servida desde web/fonts) | — |
| Resúmenes IA de pliegos | Tarea programada de Claude «SIBOL Licitaciones — resúmenes de pliegos» en el Mac (suscripción Max, 0 € por uso) | Laborables 8:00 |

## Operación

```bash
node --test tests/*.test.mjs                 # pruebas del filtro y los lectores (PLACSP, TED, webs)
node scripts/recolectar.mjs                  # pasada manual (lo mismo que hace la nube)
node scripts/recolectar.mjs --fuentes pscp   # solo Cataluña (PSCP)
node scripts/recolectar.mjs --fuentes webs --webs   # revisar ya las webs propias
node scripts/rellenar.mjs 202609 202610      # carga masiva con los ficheros mensuales de PLACSP
bash scripts/historico.sh 202301 202608      # histórico completo (estatal + autonómicas), en segundo plano
node scripts/recalcular.mjs [--solo-sin]     # recalcula lotes/señales tras cambiar nucleo.js (y sube la nota si ahora se entiende el texto)
python3 scripts/cpv_sibol.py <cpv.json>      # regenera el mapa CPV → referencias SIBOL
node scripts/subir_cpv.mjs                   # y lo sube a lc_cpv / lc_cpv_sibol
node scripts/preparar.mjs --max 12           # baja pliegos de las pendientes a trabajo/
node scripts/guardar-resumen.mjs trabajo/<x> # sube un resumen
node dev/servidor.js                         # panel en http://127.0.0.1:8840
```

- **Acceso:** desde el 15-oct-2026 el panel es **totalmente abierto** (decisión de Xabi,
  avisado de que cualquiera con la dirección ve el seguimiento y las recomendaciones).
  La clave pública solo puede leer `lc_licitaciones`/`lc_recolector`/`lc_seguimiento`,
  crear o cambiar seguimiento y pedir resúmenes (`sql/005_acceso_abierto.sql`); no puede
  borrar ni tocar nada del CRM. Sigue con «noindex». Para volver a cerrarlo: deshacer el
  005 y recuperar el login de SIBOL Tickets (`lc_usuarios` sigue en la base).
- **Desplegar el panel:** `npx netlify-cli deploy --prod --dir=web --site=c523865c-0364-4e96-9da5-ce84ce72c1f3`
- **Desplegar el recolector:** la CLI de Supabase de este Mac no tiene permiso (403); se
  sube con la herramienta MCP `deploy_edge_function` (los cuatro ficheros de la carpeta).
  Si cambias `nucleo.js`, pasa las pruebas y redespliega: el Mac y la nube usan el mismo código.
  Ojo: la herramienta convierte `\u0300` y `\u00a0` de las expresiones regulares en el carácter
  real; es lo mismo, no hace falta corregirlo.
- **Secreto local:** `~/.config/sibol-tickets/env` (o `~/.config/sibol-licitaciones/env`) con
  `SUPABASE_JWT_SECRET`. Nunca en el proyecto.
- **Si una web propia cambia de diseño:** la cabecera del panel dice «Radar: aviso en las webs
  propias». Guardar la página nueva en `tests/fixtures/web_*.html`, ajustar su lector en `webs.js`
  y redesplegar.
- **Tras redesplegar `nucleo.js`:** `node scripts/recalcular.mjs` para que las filas viejas
  lleven también los campos nuevos (las nuevas ya entran calculadas).
- **Filtro en otros idiomas:** las palabras clave de `nucleo.js` incluyen catalán, gallego y
  euskera (desde 21-oct-2026). Tras cambiarlas, `node scripts/recalcular.mjs`: sube la nota de lo
  guardado (no recupera lo que el filtro viejo descartó; para eso, `rellenar.mjs`).
- **PSCP (Cataluña):** API abierta `contractaciopublica.cat/portal-api` (la que usa su web). Si
  cambia y falla, la cabecera dice «Radar: error en pscp» y lo catalán sigue entrando, con un
  día de retraso, por el agregado de PLACSP.
- **Lo que NO se publica:** todo menos `web/`. `datos/catalogo_sibol_2026.tsv` lleva PVP.

## Fichas técnicas → encaje técnico (22-oct-2026)
- `python3 scripts/fichas_extraer.py` pasa a texto ~400 PDF de fichas (carpeta maestra
  `~/Documents/Claude/Projects/Sibol/PDF_FICHAS_NUEVO FORMATO` + Escritorio/Descargas + catálogo
  Spasciani 2024) → `datos/fichas_txt/` e índice `datos/fichas_indice.tsv`.
- Los datos de cada P/N (normas, clase, tallas, certificación… con fichero y página) se escriben en
  `datos/fichas_partes/*.json` (a mano o con agentes) y `python3 scripts/fichas_unir.py` los une y
  valida en `datos/fichas_sibol.json` + `datos/fichas_sibol_resumen.tsv` + `docs/FICHAS_INVENTARIO.md`.
- La tarea de resúmenes compara cada exigencia del pliego con esas fichas (`comprobacion` en cada
  referencia); lo que la ficha demuestra que no cumplimos es `no_cumple` y sale en rojo en el panel
  (cuenta como «no tenemos» para «Nos interesa»).

## «Nos interesa» (marcado automático, 22-oct-2026)
En listas, ficha e inicio sale ★ «Nos interesa» con su motivo (`interesSibol()` en `web/js/app.js`):
- Por lotes y se puede ir solo a algunos → interesa si encaja al menos un lote.
- Entera (lote único o «hay que ir a todos») → solo si encaja todo: todos los lotes y, si el
  resumen IA listó artículos, referencia SIBOL para todos (cumple/parcial/alternativa).
Manda el resumen IA cuando existe; si no, la nota de encaje por lote. Filtro «★ Solo las que nos interesan».
`dev/auditoria.js` revisa márgenes, desbordes y botones pequeños (se pega en la consola del navegador).

## «Mirar sí o sí» (parte diario, 2-nov-2026)
Pestaña `#/hoy` y bloque arriba del inicio. Tabla `lc_parte_diario` (sql/011, lectura pública, escritura
solo con permiso de servicio). Cada mañana laborable la tarea «SIBOL Licitaciones — resúmenes de pliegos»
ejecuta `scripts/candidatos-parte.mjs` (25 candidatas con reglas fijas), escribe `trabajo/parte/parte.json`
y lo sube con `scripts/guardar-parte.mjs` (valida ids, prioridades y textos). Procedimiento en
docs/RESUMEN_PLIEGOS.md §Parte diario. La regla «Nos interesa» vive en `web/js/interes.js` (la usan panel y script).

## Archivo de suministros por organismo (3-nov-2026)
«Buscar histórico» → «Organismos»: cualquier organismo público y TODO lo que ha licitado por suministro
(no solo EPI) desde ene-2023, con su página `#/organismo/<clave>` (por año, a quién compra, historial filtrable).
- Son ~18.600 suministros/mes: NO van a Supabase (el CRM se quedaría sin sitio y se bloquearía). Viven en
  ficheros publicados con el panel: `web/archivo/indice.json` + `web/archivo/o/<clave>.json`.
- `scripts/archivo_meses.mjs` (meses de PLACSP → `datos/archivo/*.jsonl`), `scripts/archivo_construir.mjs`
  (agrupa por organismo: CIF, o entidad antes del guion / «Ayuntamiento de X»; hereda el CIF si otra licitación lo trae).
- Carga inicial: `bash scripts/archivo_historico.sh 202301 AAAAMM`. Cada noche 05:30:
  `scripts/archivo_diario.sh` (launchd `com.sibol.archivo`, plantilla en dev/) rehace el mes en curso y publica.
  Pararlo: `launchctl bootout gui/$(id -u)/com.sibol.archivo`.
