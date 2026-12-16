-- ============================================================================
-- SIBOL Licitaciones · lc_002_guardar_lote
-- Única puerta de escritura del recolector. Recibe un array JSON de filas y:
--   · inserta las nuevas;
--   · actualiza las existentes SOLO si la versión que llega es igual o más
--     reciente (actualizado_fuente) — así una página vieja no pisa una nueva;
--   · nunca toca resumen, resumen_fecha ni primera_vez;
--   · resumen_estado: si ya estaba hecho/error se respeta; si antes «no
--     aplicaba» y ahora sí (p. ej. pasa de previo a en plazo), vuelve a pendiente;
--     «pedido» (desde el panel) tampoco se pisa.
-- Solo la ejecuta el permiso de servicio (Edge Function y scripts del Mac).
-- ============================================================================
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
      fecha_adjudicacion, vence_estimado, resumen_estado)
    SELECT
      id, fuente, expediente, titulo, descripcion, organo, organo_nif, contacto, pais, provincia, nuts,
      tipo_contrato, procedimiento, estado, estado_fuente, COALESCE(es_previo, false), presupuesto_sin_iva, valor_estimado,
      COALESCE(moneda, 'EUR'), COALESCE(cpv, '{}'), COALESCE(familias, '{}'), COALESCE(encaje, 0),
      COALESCE(encaje_nivel, 'baja'), COALESCE(encaje_motivos, '{}'), plazo_presentacion, duracion_meses,
      fecha_publicacion, actualizado_fuente, url, COALESCE(documentos, '[]'::jsonb), COALESCE(datos, '{}'::jsonb),
      adjudicatario, importe_adjudicacion, fecha_adjudicacion, vence_estimado, COALESCE(resumen_estado, 'pendiente')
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
