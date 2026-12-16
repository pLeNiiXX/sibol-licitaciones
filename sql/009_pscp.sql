-- ============================================================================
-- SIBOL Licitaciones · lc_009_pscp  (21-oct-2026)
-- Nueva fuente «pscp»: la Plataforma de Serveis de Contractació Pública de Catalunya,
-- leída al momento por su API abierta. Lo catalán sigue llegando además (horas después)
-- por el feed agregado de PLACSP; las dos fuentes escriben en la MISMA fila,
-- «pscp:<UUID del expediente>» (nucleo.js: leerPscp e idPscpDeUrl).
--
-- Esta migración pasa a ese identificador las filas catalanas que ya había con el de
-- PLACSP («placsp_agregada:<n>»). Si un expediente tenía varias, se queda la más reciente
-- con la primera_vez más antigua. Las claves del seguimiento siguen a su licitación
-- (ON UPDATE CASCADE). Se puede repetir sin efecto.
-- ============================================================================
ALTER TABLE public.lc_seguimiento DROP CONSTRAINT IF EXISTS lc_seguimiento_licitacion_id_fkey;
ALTER TABLE public.lc_seguimiento ADD CONSTRAINT lc_seguimiento_licitacion_id_fkey
  FOREIGN KEY (licitacion_id) REFERENCES public.lc_licitaciones(id) ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE n int;
BEGIN
  CREATE TEMP TABLE lc_m ON COMMIT DROP AS
  SELECT id AS viejo,
         'pscp:' || lower(substring(url FROM '(?i)detall-publicacio/([0-9a-f-]{36})/')) AS nuevo,
         primera_vez,
         row_number() OVER (PARTITION BY lower(substring(url FROM '(?i)detall-publicacio/([0-9a-f-]{36})/'))
                            ORDER BY actualizado_fuente DESC NULLS LAST, id) AS orden
  FROM public.lc_licitaciones
  WHERE id NOT LIKE 'pscp:%'
    AND url ~* 'contractaciopublica\.(gencat\.)?cat/[a-z]{2}/detall-publicacio/[0-9a-f-]{36}/';

  -- Si ya existe la fila pscp: (la creó el recolector), las viejas sobran.
  DELETE FROM public.lc_licitaciones l USING lc_m
   WHERE l.id = lc_m.viejo AND EXISTS (SELECT 1 FROM public.lc_licitaciones p WHERE p.id = lc_m.nuevo);
  DELETE FROM lc_m WHERE NOT EXISTS (SELECT 1 FROM public.lc_licitaciones l WHERE l.id = lc_m.viejo);

  -- Seguimiento de una copia que se va a borrar → a la que se queda (si esa no tiene).
  UPDATE public.lc_seguimiento s SET licitacion_id = buena.viejo
    FROM lc_m mala JOIN lc_m buena ON buena.nuevo = mala.nuevo AND buena.orden = 1
   WHERE s.licitacion_id = mala.viejo AND mala.orden > 1
     AND NOT EXISTS (SELECT 1 FROM public.lc_seguimiento x WHERE x.licitacion_id = buena.viejo);

  UPDATE public.lc_licitaciones l SET primera_vez = g.primera
    FROM (SELECT nuevo, min(primera_vez) AS primera FROM lc_m GROUP BY nuevo) g
    JOIN lc_m buena ON buena.nuevo = g.nuevo AND buena.orden = 1
   WHERE l.id = buena.viejo;
  DELETE FROM public.lc_licitaciones l USING lc_m WHERE l.id = lc_m.viejo AND lc_m.orden > 1;
  UPDATE public.lc_licitaciones l SET id = lc_m.nuevo FROM lc_m WHERE l.id = lc_m.viejo AND lc_m.orden = 1;
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'lc_009: % filas catalanas pasan a pscp:<expediente>', n;
END $$;
