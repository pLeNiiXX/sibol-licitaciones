-- SIBOL Licitaciones · lc_010_recalcular_encaje  (21-oct-2026)
-- lc_actualizar_derivados (sql/007) también puede subir la nota de encaje cuando
-- scripts/recalcular.mjs la recalcula (p. ej. tras añadir palabras en catalán, gallego o
-- euskera). Los campos de nota son opcionales: si no llegan, no se tocan. Si una licitación
-- «no aplicaba» para resumen y ahora sí, pasa a pendiente/sin_pliegos (hecho/error/pedido se respetan).
CREATE OR REPLACE FUNCTION public.lc_actualizar_derivados(filas jsonb)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH e AS (
    SELECT * FROM jsonb_to_recordset(filas) AS x(id text, lotes_modo text, n_lotes integer, importe_abordable numeric, senales text[], datos jsonb,
                                                 familias text[], encaje integer, encaje_nivel text, encaje_motivos text[], resumen_estado text)
  ), u AS (
    UPDATE public.lc_licitaciones l
       SET lotes_modo = e.lotes_modo, n_lotes = e.n_lotes, importe_abordable = e.importe_abordable,
           senales = COALESCE(e.senales, '{}'), datos = COALESCE(e.datos, l.datos),
           familias = COALESCE(e.familias, l.familias), encaje = COALESCE(e.encaje, l.encaje),
           encaje_nivel = COALESCE(e.encaje_nivel, l.encaje_nivel), encaje_motivos = COALESCE(e.encaje_motivos, l.encaje_motivos),
           resumen_estado = CASE WHEN l.resumen_estado = 'no_aplica' AND e.resumen_estado IS NOT NULL THEN e.resumen_estado ELSE l.resumen_estado END
      FROM e WHERE l.id = e.id
    RETURNING 1
  )
  SELECT count(*)::int FROM u;
$$;
REVOKE ALL ON FUNCTION public.lc_actualizar_derivados(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lc_actualizar_derivados(jsonb) TO service_role;
