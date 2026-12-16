# SIBOL Licitaciones — prompt desarrollado

> Versión 2.1 · 21-oct-2026 (v2: 15-oct) · Encargo de Xabi (Marketing) para SIBOL.
> v2.1 añade la PSCP de Cataluña al momento (§3), la medición de retrasos (§3) y el filtro en
> catalán, gallego y euskera (§4).
> v2 añade: historial de cada órgano y de la competencia (§7b), artículos SIBOL por código
> CPV europeo (§6b), participación por lotes (§6c) y señales rápidas (§6d). Lista de ideas
> pendientes en §13.
> Este documento es el «contrato» del proyecto: lo que se construye, para qué y cómo
> se comprueba que funciona. Cualquier sesión futura debe leerlo antes de tocar nada.

---

## 1. El encargo, en una frase

Un radar que **cada día** encuentra las licitaciones públicas de **Equipos de Protección
Individual** de España y de Europa, **lee los pliegos por nosotros** y nos dice, en una
ficha clara, **qué hay que presentar, qué piden, cuánto vale, hasta cuándo hay plazo y si
nos encaja** — y que además nos avisa **antes de que salgan** (anuncios previos y
contratos que están a punto de caducar), para llegar antes que la competencia.

## 2. Para quién

- **v1: uso interno de SIBOL**, panel **abierto sin usuario** (decisión de Xabi, 15-oct-2026):
  basta con la dirección. Se asume que cualquiera que la tenga ve el seguimiento.
- **v3 (opcional): SaaS para terceros** (otros distribuidores de EPI). La base de datos se
  diseña ya pensando en eso (catálogo y filtros por empresa), pero **no se vende nada en v1**.

## 3. De dónde salen las licitaciones (fuentes gratuitas y oficiales)

| Fuente | Qué cubre | Cómo se lee |
|---|---|---|
| **Plataforma de Contratación del Sector Público (PLACSP)** — perfiles alojados | Estado, CCAA, ayuntamientos, universidades, hospitales… publicados en PLACSP | Datos abiertos (ATOM/CODICE), sin registro; foto diaria (~20:15) + ficheros mensuales completos para el histórico |
| **PLACSP — plataformas agregadas** | Euskadi (KontratazioA), Cataluña, Madrid, Andalucía, Galicia, Navarra… | Mismo formato, feed aparte; foto diaria a las 3:00 (lo de hoy entra mañana de madrugada) |
| **Plataforma de Serveis de Contractació Pública de Catalunya (PSCP)** (desde 21-oct-2026) | Todo lo catalán: Generalitat, ayuntamientos, consorcios sanitarios, universidades… | Su API abierta (la que usa su web, sin registro): **al momento**, cada hora. Anuncios previos y en plazo, sin obras; trae CPV por lote, criterios, solvencia y **los pliegos descargables** |
| **TED (Diario Oficial de la UE)** | Toda la UE + EEE + Suiza por encima de umbrales; anuncios previos | API pública v3, sin clave |
| **Webs propias** (desde 21-oct-2026): Cámara de Comercio de Gijón, Cámara de Comercio de Madrid, Fundación ONCE | Entidades de derecho privado que solo anuncian en su web (no están en PLACSP) | Se lee su listado HTML **una vez por semana** (`webs.js`); mismo filtro EPI, sin CPV (cuenta el título). Si una web cambia y no se lee nada, sale aviso en la cabecera |

Se **excluye España de TED** para no duplicar (todo lo español ya entra por PLACSP).
Lo catalán llega dos veces (PSCP al momento y, horas después, el feed agregado de PLACSP):
las dos escriben en **la misma ficha**, `pscp:<UUID del expediente>` (el enlace del agregado
lleva ese UUID). Nunca sale repetida; manda la versión más reciente.
La **FEMP** (Central de Contratación) publica en PLACSP, así que ya entra sin hacer nada.
Las tres webs propias casi nunca compran EPI (formación, viajes, software, limpieza): en la
primera revisión se leyeron 446 licitaciones y ninguna era EPI. Están para no perder la rara que salga.

**Cuánto se tarda en ver una licitación (medido el 21-oct-2026)**

| Fuente | Cuándo se actualiza de verdad | Retraso medido |
|---|---|---|
| PLACSP estatal (`sindicacion_643`) | Una foto al día, hacia las 20:15, solo laborables. **El martes 20-oct no salió**: el 21-oct a las 16:00 el feed seguía en la foto del lunes 19 a las 20:17 | 8–12 h en un día normal (se publica por la mañana, entra a las 21:17); si la Plataforma se salta un día, 1–2 días |
| PLACSP agregadas (`sindicacion_1044`) | Una foto al día a las 3:00 | 13–15 h, siempre al día siguiente (p. ej. publicada el 20-oct a las 14:04 → radar el 21-oct a las 3:17) |
| **PSCP Cataluña** (nueva) | Al momento | **≤ 1 h 15 min** (el radar pasa cada hora, al minuto 17). Ejemplo: CSI-2027-3 (guantes, Consorci Sanitari Integral, 287.261 €) se publicó el 21-oct a las 12:02; por el agregado habría entrado el 22-oct a las 3:17 (≈ 15 h) |
| TED | Cada día laborable | 1 día (y TED publica varios días después que la plataforma española) |

**Fuentes estudiadas el 21-oct-2026 y por qué no se usan (todavía):**
- **PLACSP**: sus datos abiertos de licitaciones son fotos diarias (no se ha encontrado ninguno
  que se renueve más de una vez al día; los de menores y consultas preliminares no se
  midieron). La web de la Plataforma es al momento, pero solo se puede leer «rascando» su
  buscador (frágil). Es, casi seguro, lo que hace TenderYou para ir más rápido: leer las
  webs de las plataformas, no los datos abiertos.
- **Datos abiertos de Cataluña** (Socrata `ybgg-dgi6`): una carga diaria hacia las 10:00; más
  lento que la PSCP directa.
- **Euskadi (KontratazioA)**: tiene API abierta (`api.euskadi.eus/procurements/contracting-notices`),
  pero su listado no se puede ordenar ni filtrar por fecha (723.861 anuncios desde 2011 en
  orden de alta, sin CPV en el listado): no sirve para «lo de hoy» sin su documentación.
  Pendiente (§13).
- **Madrid, Andalucía, Galicia, Navarra…**: no se ha buscado a fondo; siguen por el agregado
  de PLACSP (al día siguiente).

Lo que traen gratis los datos de PLACSP, sin abrir un PDF: presupuesto, lotes, CPV, órgano,
lugar, plazo de presentación (fecha y hora), **solvencia económica y técnica exigida**,
**garantías** (provisional/definitiva y %), **criterios de adjudicación con su peso**,
condiciones especiales, y los **enlaces al PCAP, PPT y anexos**.

## 4. Qué cuenta como «EPI» (filtro)

Una licitación entra si cumple **cualquiera** de estas dos cosas:

1. **Código CPV** de la lista de abajo (en cualquier lote).
2. **Palabras clave** en título o descripción (EPI, equipos de protección individual,
   mascarilla FFP, protección respiratoria, equipo de respiración autónoma, máscara,
   semimáscara, filtros ABEK/P3, gafas de protección/seguridad, pantalla facial, protección
   auditiva, tapones, orejeras, casco de seguridad, guantes de trabajo/protección/nitrilo,
   detector de gases, explosímetro, cortina de soldadura, ajuste/fit test, revisión de ERA…).

Y se **descarta** si es un falso positivo claro («casco urbano/histórico/antiguo», obras,
«guantes» solo quirúrgicos de quirófano con presupuesto sanitario puro, etc.).

**CPV por familia SIBOL** (lista oficial CPV 2008, verificada contra el código CODICE):

| Familia | CPV |
|---|---|
| Respiratoria | 35111100 ERA extinción · 35814000 máscaras de gas · 44611200 aparatos respiratorios · 35113200 NBQR (33157400 «respiradores para uso médico» se excluye: son respiradores de UCI) |
| Ocular / facial | 33735000 · 33735100 gafas protectoras · 33735200 · 18142000 viseras de seguridad · 33734000 gafas (graduadas) |
| Cabeza | 18444000 · 18444100 · 18444110 · 18444111 · 18444200 cascos de seguridad (35813000 cascos militares → no vendemos) |
| Manos | 18141000 guantes de trabajo · 18424000 · 18424300 desechables · 18424500 · 33141420 (quirúrgicos, encaje bajo) |
| Detección | 38431100 detectores de gas · 38432100 · 38543000 · 38545000 |
| EPI genérico | 18143000 indumentaria de protección · 35113400 ropa de protección · (amplio, suma poco) 35113000 equipo de seguridad · 18140000 |
| No vendemos (solo cuentan si además hay EPI que vendemos; solos NO se guardan) | Calzado 18830000/18831000/18832000 · ropa 18110000/18130000 · chalecos 35113430/35113440 |

La auditiva no tiene CPV propio: entra por palabras clave.

Las palabras clave se buscan también en **catalán, gallego y euskera** (desde 21-oct-2026):
guants, mascaretes, màscares, ulleres de protecció, pantalles facials, cascs de seguretat,
protectors auditius, taps, detectors de gas, equips de protecció individual · luvas,
lentes de protección, cascos de seguridade · eskularruak, segurtasun-kaskoak, babes-betaurrekoak,
banakako babes-ekipamendua (BBE)… Siempre con su complemento («casc antic» o «ulleres
graduades» no cuentan). Las señales rápidas entienden «Preu» y «mostres».

## 5. Nota de encaje SIBOL (0–100)

Para ordenar el día, no para decidir solo:

- +45 si hay un CPV de una familia que vendemos (respiratoria, ocular, cabeza, manos,
  detección); +25 si solo es «EPI genérico»; +5 si es de «no vendemos».
- +30 si el título nombra producto que vendemos (mascarilla, filtro, gafa, casco, guante,
  tapón, detector…); +25 si dice «EPI» genérico (un «suministro de EPIs» suele traer lotes que vendemos).
- +10 si es **anuncio previo** (llegamos antes).
- +10 si el plazo deja ≥ 10 días para preparar; −20 si quedan < 3 días.
- −20 si es un «cajón de sastre» (≥ 6 CPV y el EPI es < 25 %) · −15 si es contexto sanitario (CPV 331…).
- Calzado/ropa sola no se guarda. Probado y descartado por ruido: 18100000, 35100000, 35110000.

Etiquetas: **Alta ≥ 60 · Media 35–59 · Baja < 35**.

## 6. La ficha de cada licitación

Cabecera: título, órgano, provincia/país, presupuesto (sin IVA), lotes, **cuenta atrás del
plazo**, estado (anuncio previo / en plazo / evaluación / adjudicada), fuente y enlace.

**Resumen de pliegos (IA)** — un JSON fijo que se rellena leyendo PCAP + PPT:

1. **Qué compran** en 3 líneas, y **lotes** (con importe y lo que entra en cada uno).
2. **Documentación a presentar, por sobre** (A administrativo, B juicio de valor,
   C fórmulas): DEUC, declaraciones, certificados, fichas técnicas, declaraciones UE de
   conformidad, folletos, muestras…
3. **Requisitos de solvencia** económica y técnica, con la cifra exacta.
4. **Garantías** provisional/definitiva (% e importe).
5. **Criterios de adjudicación** con puntos y cómo se calculan.
6. **Exigencias técnicas**: normas EN (149, 140, 14387, 136, 166, 352, 397, 388, 374…),
   categoría, tallas, marcado, plazos de entrega, muestras y dónde llevarlas.
7. **Plazos**: presentación (fecha y hora), preguntas/aclaraciones, apertura, muestras,
   duración del contrato y prórrogas.
8. **Banderas rojas**: exigencias raras, plazos imposibles, marcas citadas, penalizaciones
   duras, «solo fabricante», visitas obligatorias.
9. **Encaje con el catálogo SIBOL** (qué referencias nuestras podrían ir) y **qué nos
   falta**.
10. **Recomendación**: Presentarse / Estudiar / No ir, con el porqué en 2 líneas.
11. **Checklist** listo para ir tachando.

Regla de oro del resumen: **cada dato lleva la página o cláusula del pliego de donde sale**.
Si algo no está en el pliego, se dice «no consta»: nunca se inventa.

## 6b. Artículos SIBOL por código CPV (de primeras, sin leer pliegos)

Toda licitación europea se clasifica con códigos **CPV** (vocabulario común de contratos
públicos de la UE, unos 9.450 códigos con nombre oficial en español). Se mantiene una
**tabla fija «CPV → referencias SIBOL»** construida con la lista oficial completa y la
tarifa 2026:

- Cada código CPV de EPI (y sus hijos) apunta a las familias y referencias SIBOL que encajan
  (p. ej. 33735100 «Gafas protectoras» → gafas Pyramex/SEY/BOGA…; 18444200 «Cascos de
  seguridad» → IDRA, IRIS II, KARA…; 35111100 «Aparatos respiratorios para extinción de
  incendios» → ERA Spasciani RN/BVF, máscaras TR 2002 BN…).
- En cada ficha, **nada más entrar la licitación**, se ve: los CPV con su nombre oficial y
  **«Lo que podemos ofrecer por CPV»** con P/N y PVP; también por lote.
- La tabla se regenera con un script cuando cambie la tarifa.

## 6c. Lotes: ¿podemos ir solo a una parte?

De la fuente oficial (PLACSP: tipo de presentación, máximo de lotes por empresa y máximo
adjudicable; TED: lots-max-allowed / lots-max-awarded / lots-all-required) se saca, sin IA:

- **Lote único** → hay que ofertar todo (aviso destacado si incluye cosas que no vendemos).
- **Por lotes** → se puede ir solo a los lotes que encajen; se indica si es «a uno solo»,
  «a todos» o «a uno o varios», con los máximos.
- **Encaje por lote** (nota, familias y referencias SIBOL de cada lote) e **importe
  abordable** = suma de los lotes con encaje alto o medio. La lista se puede ordenar por eso.

## 6d. Señales rápidas en la lista

Etiquetas sacadas de los datos oficiales para decidir en un vistazo: Lote único / Por lotes
(N) · Solo precio (100 % fórmula) · Juicio de valor X % · Puntúa el plazo de entrega ·
Muestras · Procedimiento simplificado (exige ROLECE) · Sobre umbral UE · Anuncio previo ·
Marca concreta exigida (cuando la IA lo detecta).

## 7. Llegar antes que los demás

1. **Cataluña al momento; el resto, esa noche o al día siguiente**: el radar mira las fuentes
   cada hora. La PSCP catalana publica al instante y entra en menos de 1 h 15 min. La
   Plataforma estatal solo regenera sus datos abiertos una vez al día (hacia las 20:15) y el
   agregado autonómico a las 3:00: lo publicado hoy fuera de Cataluña entra esta noche o
   mañana de madrugada, con la marca «Nuevo» (medición en §3). Es el límite de la fuente:
   quien mira la web de la Plataforma a mano puede verlo unas horas antes.
2. **Anuncios previos** (PLACSP `DOC_PIN`, TED `pin-*`): avisan meses antes de la
   licitación. Es la ventana para presentarse al órgano y ofrecer muestras.
3. **Radar de renovaciones**: de cada contrato de EPI **adjudicado** se guarda adjudicatario,
   importe, fecha y duración → se calcula **cuándo vence** y se avisa **6 meses antes**.
   Además dice **quién lo ganó y por cuánto** (inteligencia de competencia).
4. **Consultas preliminares al mercado**: se marcan cuando aparecen (v2).
5. **Cuenta atrás** en todas las fichas y orden por urgencia.

## 7b. Historial del órgano y de la competencia

Con el histórico de PLACSP (ficheros mensuales desde ene-2023) y TED:

- En cada ficha, **«Antes en este órgano»**: las licitaciones de EPI anteriores del mismo
  órgano (o el mismo NIF), con fecha, objeto, **quién ganó, por cuánto, con qué baja** y
  cuántas ofertas hubo. Sirve para saber a quién nos enfrentamos y qué precio gana.
- Pestaña **Competencia**: ranking de adjudicatarios de EPI (nº de contratos, importe,
  baja media, provincias, órganos), con buscador por empresa.
- Pestaña **Renovaciones** alimentada con todo lo adjudicado desde 2023.

## 8. Seguimiento dentro de SIBOL

Estados: **Nueva → Interesa → Preparando → Presentada → Ganada / Perdida**, o
**Descartada** (con motivo). Responsable, notas y fecha límite interna. Lo descartado no
vuelve a molestar.

## 9. Cómo está montado (y cuánto cuesta)

- **Base de datos**: el Supabase del CRM (`hjohwgratesdywyycaai`), tablas propias `lc_*`.
- **Recolector**: función en Supabase que se dispara sola cada hora (pg_cron). Gratis. Cada
  pasada tiene ~100 s y reparte el tiempo entre la PSCP, el feed estatal y el autonómico (la PSCP
  va primero: ~90 anuncios al día, unos segundos por pasada); cada página
  estatal (≈7 MB) tarda ~50 s en bajar, así que cubre ~2 páginas/hora frente a ~18/día que
  publica la Plataforma: de sobra en marcha normal. Para cargas grandes:
  `scripts/rellenar.mjs` con los ficheros mensuales.
- **Panel web**: sitio Netlify propio, abierto sin usuario (`sql/005_acceso_abierto.sql`).
- **Resúmenes IA**: una **tarea programada de Claude** cada mañana (laborables 8:00) que
  baja los pliegos de las licitaciones nuevas de encaje Medio/Alto, los lee y guarda la
  ficha. Va con cargo a la suscripción Claude Max → **0 € por uso** (decisión de gerencia:
  nada de pagar API por pregunta). Si un día se quiere 100 % en la nube, el mismo
  formato sirve con la API (≈ 0,10–0,20 € por licitación).
- **Coste fijo: 0 €** (todo en planes gratuitos).

## 10. Fases

- **v1 (este encargo)**: España + UE diario, filtro EPI, nota de encaje, ficha con datos
  oficiales, resumen IA de pliegos, anuncios previos, seguimiento, panel con login.
- **v2 (15-oct)**: historial del órgano y competencia, CPV → artículos SIBOL, lotes y
  encaje por lote, señales rápidas, exportar a calendario y a Excel, histórico 2023-2026.
- **Pendiente**: ver §13.
- **v3**: multi-empresa (SaaS), catálogo propio por cliente, facturación.

## 11. Cómo sabemos que funciona (criterios de aceptación)

- Cada hora se mira PLACSP (que publica sus datos abiertos una vez al día) y TED cada 6 h. El panel enseña la hora de
  la última pasada y si ha fallado.
- Una licitación de prueba conocida (p. ej. una de guantes o mascarillas en plazo) aparece
  con presupuesto, plazo y enlaces correctos, comparados a mano contra la web oficial.
- El resumen IA cita página/cláusula y no inventa: se revisan a mano 3 fichas contra sus
  pliegos.
- Nada de lo que no sea EPI se cuela en la vista «Alta».

## 12. Límites honestos

- Los **contratos menores** (< 15.000 € suministros) casi nunca se publican con pliegos:
  se ven poco o nada. Es un límite de las fuentes, no del radar.
- Algunas plataformas autonómicas publican los pliegos solo en su web: el radar da el
  enlace, pero el PDF puede no poder bajarse solo. Comprobado el 15-oct con Cataluña: los
  datos abiertos traen el PCAP general y el PPT, pero el «quadre de característiques»
  (presupuesto por lote, solvencia, criterios, garantía) se queda en su plataforma. Desde el
  21-oct-2026 lo catalán entra por la PSCP, que sí trae lotes, criterios, solvencia y todos
  los documentos publicados; el «quadre» suele ir dentro de esos PDF.
- Al cambiar el filtro (p. ej. palabras en catalán), `scripts/recalcular.mjs` sube la nota de
  lo ya guardado, pero **no recupera** licitaciones que el filtro viejo descartó (no se
  guardaron). Para lo catalán abierto se repasaron los últimos 45 días de la PSCP el 21-oct:
  no faltaba ninguna (todas habían entrado por su CPV).
- En TED los pliegos están en la plataforma de cada país (a veces con registro): la ficha
  UE se hace con el anuncio y el enlace, no siempre con los pliegos.
- La tarea de IA corre en el Mac de Xabi: si el Mac está apagado ese día, los resúmenes se
  hacen al día siguiente (el radar de licitaciones sigue en la nube y no se pierde nada).

## 13. Ideas para las siguientes versiones (por orden de valor)

1. **Correo diario** con lo nuevo de encaje alto, plazos de la semana y renovaciones del
   trimestre. Bloqueado: hay que verificar el dominio sibol.es en Resend (como en Proyectos).
2. **Precio de referencia por producto**: los pliegos traen tablas de precios unitarios
   máximos y las adjudicaciones el importe ganador → «una FFP2 se adjudica a 0,X €».
3. **Consultas preliminares al mercado** de PLACSP (anticipan licitaciones meses antes).
4. **Más plataformas autonómicas al momento**, como la PSCP: Euskadi (KontratazioA tiene API
   abierta, falta su documentación para pedir «lo de hoy»), Madrid, Andalucía, Galicia.
5. **Cruce con el CRM** («este órgano ya es cliente, lo lleva X»). NO se hace mientras el
   panel sea abierto: expondría la cartera de clientes.
6. **Recordatorios de plazo** al responsable de cada licitación en seguimiento.
7. **Plantillas de documentación** (DEUC, declaraciones) prerrellenadas con los datos de
   SIBOL, para ganar horas en cada presentación.
8. **Valoración Go/No-Go con historial**: cuántas veces nos hemos presentado a ese órgano,
   ganadas y perdidas.
