-- ============================================================================
-- SIBOL Licitaciones · lc_005_acceso_abierto
-- Decisión de Xabi, 15-oct-2026: el panel va SIN usuario y totalmente abierto
-- («Totalmente abierto», elegido sabiendo que cualquiera con la dirección ve las
-- notas de seguimiento y las recomendaciones de la IA). El sitio sigue con
-- «noindex» para que no salga en buscadores.
--
-- Qué abre (al rol anon, el de la clave pública del navegador):
--   · leer lc_licitaciones, lc_recolector y lc_seguimiento;
--   · crear y cambiar filas de lc_seguimiento (no borrar);
--   · pedir un resumen (lc_pedir_resumen).
-- Qué NO abre: escribir en lc_licitaciones (solo el recolector y la tarea de
-- resúmenes, con permiso de servicio), lc_usuarios y lc_login_throttle.
-- Para volver a cerrarlo: deshacer estos GRANT/políticas y restaurar el login.
-- ============================================================================
GRANT SELECT ON public.lc_licitaciones, public.lc_recolector, public.lc_seguimiento TO anon;
GRANT INSERT, UPDATE ON public.lc_seguimiento TO anon;

DROP POLICY IF EXISTS lc_licitaciones_leer ON public.lc_licitaciones;
CREATE POLICY lc_licitaciones_leer ON public.lc_licitaciones FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS lc_recolector_leer ON public.lc_recolector;
CREATE POLICY lc_recolector_leer ON public.lc_recolector FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS lc_seguimiento_leer ON public.lc_seguimiento;
CREATE POLICY lc_seguimiento_leer ON public.lc_seguimiento FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS lc_seguimiento_crear ON public.lc_seguimiento;
CREATE POLICY lc_seguimiento_crear ON public.lc_seguimiento FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS lc_seguimiento_cambiar ON public.lc_seguimiento;
CREATE POLICY lc_seguimiento_cambiar ON public.lc_seguimiento FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.lc_pedir_resumen(p_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r text;
BEGIN
  UPDATE public.lc_licitaciones
     SET resumen_estado = 'pedido', modificado = now()
   WHERE id = p_id AND resumen_estado <> 'hecho'
  RETURNING resumen_estado INTO r;
  RETURN COALESCE(r, (SELECT resumen_estado FROM public.lc_licitaciones WHERE id = p_id));
END $$;
REVOKE ALL ON FUNCTION public.lc_pedir_resumen(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lc_pedir_resumen(text) TO anon, authenticated;
