-- ============================================================================
-- SIBOL Licitaciones · lc_008_historial_competencia  (spec v2 §7b)
-- lc_v_adjudicaciones: una fila por adjudicación (lote) con ganador, importe, nº de
-- ofertas y baja respecto al presupuesto del lote (o del expediente si no hay lotes).
-- OJO (gotcha de SIBOL Proyectos): las vistas van con security_invoker = true para que
-- respeten los permisos de quien consulta.
-- lc_competencia(): ranking de adjudicatarios de EPI.
-- ============================================================================
CREATE OR REPLACE VIEW public.lc_v_adjudicaciones WITH (security_invoker = true) AS
WITH adj AS (
  SELECT l.id AS licitacion_id, l.fuente, l.titulo, l.organo, l.organo_nif, l.provincia, l.pais,
         l.familias, l.encaje_nivel, l.presupuesto_sin_iva, l.datos,
         a.value AS a
  FROM public.lc_licitaciones l
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(l.datos->'adjudicaciones', '[]'::jsonb)) a
  WHERE l.fuente <> 'ted'
)
SELECT adj.licitacion_id, adj.fuente, adj.titulo, adj.organo, adj.organo_nif, adj.provincia, adj.pais,
       adj.familias, adj.encaje_nivel,
       adj.a->>'lote' AS lote,
       NULLIF(adj.a->>'ganador', '') AS ganador,
       NULLIF(adj.a->>'ganador_nif', '') AS ganador_nif,
       (adj.a->>'importe')::numeric AS importe,
       (adj.a->>'ofertas')::numeric AS ofertas,
       NULLIF(left(COALESCE(adj.a->>'fecha', adj.a->>'inicio'), 10), '')::date AS fecha,
       COALESCE((SELECT (lo->>'importe')::numeric FROM jsonb_array_elements(COALESCE(adj.datos->'lotes', '[]'::jsonb)) lo
                  WHERE lo->>'id' = adj.a->>'lote' LIMIT 1),
                CASE WHEN jsonb_array_length(COALESCE(adj.datos->'lotes', '[]'::jsonb)) <= 1 THEN adj.presupuesto_sin_iva END) AS presupuesto_ref
FROM adj
WHERE adj.a->>'ganador' IS NOT NULL
UNION ALL
-- TED: solo el nombre del adjudicatario (sin importes por lote)
SELECT l.id, l.fuente, l.titulo, l.organo, l.organo_nif, l.provincia, l.pais, l.familias, l.encaje_nivel,
       NULL, trim(g), NULL, NULL, NULL, l.fecha_adjudicacion, NULL
FROM public.lc_licitaciones l
CROSS JOIN LATERAL unnest(string_to_array(l.adjudicatario, ' · ')) g
WHERE l.fuente = 'ted' AND l.adjudicatario IS NOT NULL;

GRANT SELECT ON public.lc_v_adjudicaciones TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.lc_competencia(p_buscar text DEFAULT NULL, p_familia text DEFAULT NULL, p_ambito text DEFAULT 'es')
RETURNS TABLE (empresa text, nif text, contratos bigint, importe numeric, baja_media numeric,
               ofertas_media numeric, organos bigint, provincias text[], ultima date)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  WITH a AS (
    SELECT *, COALESCE(ganador_nif, upper(regexp_replace(ganador, '[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ]', '', 'g'))) AS clave
    FROM public.lc_v_adjudicaciones
    WHERE (p_familia IS NULL OR p_familia = ANY(familias))
      AND (p_ambito = 'todo' OR (p_ambito = 'es' AND fuente <> 'ted') OR (p_ambito = 'ue' AND fuente = 'ted'))
      AND encaje_nivel IN ('alta', 'media')
  )
  SELECT mode() WITHIN GROUP (ORDER BY ganador) AS empresa,
         max(ganador_nif) AS nif,
         count(DISTINCT licitacion_id) AS contratos,
         round(sum(importe)) AS importe,
         round(100 * avg(1 - importe / NULLIF(presupuesto_ref, 0)) FILTER (WHERE importe > 0 AND presupuesto_ref > 0 AND importe <= presupuesto_ref * 1.05), 1) AS baja_media,
         round(avg(ofertas), 1) AS ofertas_media,
         count(DISTINCT COALESCE(organo_nif, organo)) AS organos,
         (array_agg(DISTINCT provincia) FILTER (WHERE provincia IS NOT NULL))[1:6] AS provincias,
         max(fecha) AS ultima
  FROM a
  GROUP BY clave
  HAVING p_buscar IS NULL OR bool_or(ganador ILIKE '%' || p_buscar || '%') OR bool_or(ganador_nif ILIKE '%' || p_buscar || '%')
  ORDER BY count(DISTINCT licitacion_id) DESC, sum(importe) DESC NULLS LAST
  LIMIT 200;
$$;
GRANT EXECUTE ON FUNCTION public.lc_competencia(text, text, text) TO anon, authenticated;
