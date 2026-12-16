-- SIBOL Licitaciones · lc_007_actualizar_derivados
-- Recalcula columnas derivadas (lotes, señales) sin tocar nada más. Lo usa scripts/recalcular.mjs.
CREATE OR REPLACE FUNCTION public.lc_actualizar_derivados(filas jsonb)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH e AS (
    SELECT * FROM jsonb_to_recordset(filas) AS x(id text, lotes_modo text, n_lotes integer, importe_abordable numeric, senales text[], datos jsonb)
  ), u AS (
    UPDATE public.lc_licitaciones l
       SET lotes_modo = e.lotes_modo, n_lotes = e.n_lotes, importe_abordable = e.importe_abordable,
           senales = COALESCE(e.senales, '{}'), datos = COALESCE(e.datos, l.datos)
      FROM e WHERE l.id = e.id
    RETURNING 1
  )
  SELECT count(*)::int FROM u;
$$;
REVOKE ALL ON FUNCTION public.lc_actualizar_derivados(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lc_actualizar_derivados(jsonb) TO service_role;
