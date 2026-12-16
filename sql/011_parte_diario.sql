-- ============================================================================
-- SIBOL Licitaciones · 011 · Parte diario «Mirar sí o sí»
--
-- Cada mañana laborable la tarea programada de resúmenes elige las licitaciones que el
-- equipo tiene que mirar sin falta y explica por qué y qué hacer (como los resúmenes que
-- Claude le escribe a Xabi). Se guarda una fila por día; el panel enseña la última.
-- Lectura pública (el panel es abierto, sql/005); escritura solo con el permiso de
-- servicio (scripts/guardar-parte.mjs), nunca desde el navegador.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.lc_parte_diario (
  fecha        date PRIMARY KEY,
  generado_en  timestamptz NOT NULL DEFAULT now(),
  titular      text NOT NULL,                 -- una frase: lo más importante del día
  resumen      text,                          -- 2-4 frases para Xabi, sin jerga
  items        jsonb NOT NULL DEFAULT '[]',   -- [{licitacion_id, prioridad, por_que, que_hacer}]
  CHECK (jsonb_typeof(items) = 'array')
);

ALTER TABLE public.lc_parte_diario ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lc_parte_leer ON public.lc_parte_diario;
CREATE POLICY lc_parte_leer ON public.lc_parte_diario FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.lc_parte_diario TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.lc_parte_diario FROM anon, authenticated;
