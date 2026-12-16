-- ============================================================================
-- SIBOL Licitaciones · lc_004_pedir_resumen
-- Botón «Pedir resumen» del panel: marca la licitación para que la tarea de la
-- mañana la resuma la primera. Es lo único que un usuario puede cambiar en
-- lc_licitaciones, y solo ese campo.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.lc_pedir_resumen(p_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r text;
BEGIN
  IF NOT public.lc_es_usuario() THEN RAISE EXCEPTION 'No tienes acceso a SIBOL Licitaciones' USING ERRCODE = '42501'; END IF;
  UPDATE public.lc_licitaciones
     SET resumen_estado = 'pedido', modificado = now()
   WHERE id = p_id AND resumen_estado <> 'hecho'
  RETURNING resumen_estado INTO r;
  RETURN COALESCE(r, (SELECT resumen_estado FROM public.lc_licitaciones WHERE id = p_id));
END $$;
REVOKE ALL ON FUNCTION public.lc_pedir_resumen(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lc_pedir_resumen(text) TO authenticated;
