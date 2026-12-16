-- ============================================================================
-- SIBOL Licitaciones · lc_006_cpv_lotes_senales  (spec v2 §6b-6d)
--   · lc_cpv: los 9.454 códigos CPV 2008 con su nombre oficial en español.
--   · lc_cpv_sibol: qué referencias SIBOL encajan en cada CPV (lo genera
--     scripts/cpv_sibol.py y lo sube scripts/subir_cpv.mjs).
--   · lc_licitaciones: columnas de lotes y señales rápidas, calculadas por
--     nucleo.js (analizar) al recoger y por scripts/recalcular.mjs para lo ya guardado.
-- Lectura abierta (el panel es sin usuario); escritura solo con permiso de servicio.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.lc_cpv (
  cpv    text PRIMARY KEY,
  nombre text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.lc_cpv_sibol (
  cpv     text NOT NULL,
  familia text NOT NULL,
  grupo   text NOT NULL,
  refs    jsonb NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (cpv, grupo)
);
ALTER TABLE public.lc_cpv ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lc_cpv_sibol ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lc_cpv, public.lc_cpv_sibol FROM anon, authenticated;
GRANT SELECT ON public.lc_cpv, public.lc_cpv_sibol TO anon, authenticated;
DROP POLICY IF EXISTS lc_cpv_leer ON public.lc_cpv;
CREATE POLICY lc_cpv_leer ON public.lc_cpv FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS lc_cpv_sibol_leer ON public.lc_cpv_sibol;
CREATE POLICY lc_cpv_sibol_leer ON public.lc_cpv_sibol FOR SELECT TO anon, authenticated USING (true);

ALTER TABLE public.lc_licitaciones
  ADD COLUMN IF NOT EXISTS lotes_modo text,            -- unico | uno | todos | varios
  ADD COLUMN IF NOT EXISTS n_lotes integer,
  ADD COLUMN IF NOT EXISTS importe_abordable numeric,  -- suma de lotes con encaje alto/medio
  ADD COLUMN IF NOT EXISTS senales text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS lc_licitaciones_organo_nif ON public.lc_licitaciones (organo_nif);
CREATE INDEX IF NOT EXISTS lc_licitaciones_organo ON public.lc_licitaciones (organo);
CREATE INDEX IF NOT EXISTS lc_licitaciones_adjudicatario ON public.lc_licitaciones (adjudicatario) WHERE adjudicatario IS NOT NULL;
CREATE INDEX IF NOT EXISTS lc_licitaciones_fecha_pub ON public.lc_licitaciones (fecha_publicacion);

-- lc_guardar_lote también escribe las columnas nuevas (y respeta hecho/error/pedido)
CREATE OR REPLACE FUNCTION public.lc_guardar_lote(filas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n_nuevas int := 0;
  n_cambiadas int := 0;
BEGIN
  WITH entrada AS (
    SELECT DISTINCT ON (r.id) r.*
    FROM jsonb_populate_recordset(NULL::public.lc_licitaciones, filas) r
    ORDER BY r.id, r.actualizado_fuente DESC NULLS LAST
  ), up AS (
    INSERT INTO public.lc_licitaciones AS l (
      id, fuente, expediente, titulo, descripcion, organo, organo_nif, contacto, pais, provincia, nuts,
      tipo_contrato, procedimiento, estado, estado_fuente, es_previo, presupuesto_sin_iva, valor_estimado,
      moneda, cpv, familias, encaje, encaje_nivel, encaje_motivos, plazo_presentacion, duracion_meses,
      fecha_publicacion, actualizado_fuente, url, documentos, datos, adjudicatario, importe_adjudicacion,
      fecha_adjudicacion, vence_estimado, resumen_estado, lotes_modo, n_lotes, importe_abordable, senales)
    SELECT
      id, fuente, expediente, titulo, descripcion, organo, organo_nif, contacto, pais, provincia, nuts,
      tipo_contrato, procedimiento, estado, estado_fuente, COALESCE(es_previo, false), presupuesto_sin_iva, valor_estimado,
      COALESCE(moneda, 'EUR'), COALESCE(cpv, '{}'), COALESCE(familias, '{}'), COALESCE(encaje, 0),
      COALESCE(encaje_nivel, 'baja'), COALESCE(encaje_motivos, '{}'), plazo_presentacion, duracion_meses,
      fecha_publicacion, actualizado_fuente, url, COALESCE(documentos, '[]'::jsonb), COALESCE(datos, '{}'::jsonb),
      adjudicatario, importe_adjudicacion, fecha_adjudicacion, vence_estimado, COALESCE(resumen_estado, 'pendiente'),
      lotes_modo, n_lotes, importe_abordable, COALESCE(senales, '{}')
    FROM entrada
    ON CONFLICT (id) DO UPDATE SET
      expediente = EXCLUDED.expediente, titulo = EXCLUDED.titulo, descripcion = EXCLUDED.descripcion,
      organo = EXCLUDED.organo, organo_nif = EXCLUDED.organo_nif, contacto = EXCLUDED.contacto,
      pais = EXCLUDED.pais, provincia = EXCLUDED.provincia, nuts = EXCLUDED.nuts,
      tipo_contrato = EXCLUDED.tipo_contrato, procedimiento = EXCLUDED.procedimiento,
      estado = EXCLUDED.estado, estado_fuente = EXCLUDED.estado_fuente, es_previo = EXCLUDED.es_previo,
      presupuesto_sin_iva = EXCLUDED.presupuesto_sin_iva, valor_estimado = EXCLUDED.valor_estimado,
      moneda = EXCLUDED.moneda, cpv = EXCLUDED.cpv, familias = EXCLUDED.familias,
      encaje = EXCLUDED.encaje, encaje_nivel = EXCLUDED.encaje_nivel, encaje_motivos = EXCLUDED.encaje_motivos,
      plazo_presentacion = EXCLUDED.plazo_presentacion, duracion_meses = EXCLUDED.duracion_meses,
      fecha_publicacion = COALESCE(l.fecha_publicacion, EXCLUDED.fecha_publicacion),
      actualizado_fuente = EXCLUDED.actualizado_fuente, url = EXCLUDED.url,
      documentos = EXCLUDED.documentos, datos = EXCLUDED.datos,
      adjudicatario = EXCLUDED.adjudicatario, importe_adjudicacion = EXCLUDED.importe_adjudicacion,
      fecha_adjudicacion = EXCLUDED.fecha_adjudicacion, vence_estimado = EXCLUDED.vence_estimado,
      lotes_modo = EXCLUDED.lotes_modo, n_lotes = EXCLUDED.n_lotes,
      importe_abordable = EXCLUDED.importe_abordable, senales = EXCLUDED.senales,
      resumen_estado = CASE
        WHEN l.resumen_estado IN ('hecho', 'error', 'pedido') THEN l.resumen_estado
        ELSE EXCLUDED.resumen_estado END,
      modificado = now()
    WHERE l.actualizado_fuente IS NULL
       OR EXCLUDED.actualizado_fuente IS NULL
       OR EXCLUDED.actualizado_fuente >= l.actualizado_fuente
    RETURNING (xmax = 0) AS nueva
  )
  SELECT count(*) FILTER (WHERE nueva), count(*) FILTER (WHERE NOT nueva)
    INTO n_nuevas, n_cambiadas FROM up;
  RETURN jsonb_build_object('nuevas', n_nuevas, 'actualizadas', n_cambiadas);
END $$;

REVOKE ALL ON FUNCTION public.lc_guardar_lote(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lc_guardar_lote(jsonb) TO service_role;
