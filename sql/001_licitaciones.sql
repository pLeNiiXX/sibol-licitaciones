-- ============================================================================
-- SIBOL Licitaciones · lc_001_licitaciones
-- Radar de licitaciones de EPI (España + UE). Vive en el Supabase del CRM
-- (hjohwgratesdywyycaai) con tablas propias lc_*. Mismo modelo de seguridad que
-- SIBOL Tickets: el login firma un JWT y solo entra quien esté en lc_usuarios.
--
-- Quién escribe qué:
--   · lc_licitaciones / lc_recolector → la Edge Function lc-recolector y la tarea
--     de resúmenes (permiso de servicio). Los usuarios solo LEEN.
--   · lc_seguimiento → los usuarios (estado, responsable, notas).
-- ============================================================================

-- 1. QUIÉN PUEDE USAR LA APP --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lc_usuarios (
  user_id  uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  nombre   text NOT NULL,
  creado   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.lc_usuarios IS
  'Quién puede usar SIBOL Licitaciones. auth-login rechaza a quien no esté aquí y la RLS de lc_* también.';

-- Arranque: Xabi (lo encarga) y Oscar (gerencia). Dar acceso a otra persona =
-- añadir su fila aquí a propósito.
INSERT INTO public.lc_usuarios (user_id, nombre)
SELECT u.id, u.name FROM public.users u WHERE u.name IN ('Xabi', 'Oscar')
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.lc_es_usuario()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.lc_usuarios WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.lc_es_usuario() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lc_es_usuario() TO authenticated;

CREATE TABLE IF NOT EXISTS public.lc_login_throttle (
  id         text PRIMARY KEY,
  value      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. LICITACIONES ------------------------------------------------------------
-- Una fila por expediente (PLACSP) o por anuncio (TED). La clave lleva la fuente
-- delante: 'placsp:20689243', 'ted:674930-2026'. Se reescribe en cada
-- actualización de la fuente (estado, plazo, adjudicación…); el resumen IA y el
-- seguimiento NO se pisan.
CREATE TABLE IF NOT EXISTS public.lc_licitaciones (
  id                   text PRIMARY KEY,
  fuente               text NOT NULL,             -- placsp | placsp_agregada | ted
  expediente           text,
  titulo               text NOT NULL,
  descripcion          text,
  organo               text,
  organo_nif           text,
  contacto             jsonb,                      -- {email, telefono, web}
  pais                 text,                       -- ES, FR, IT… (ISO-2 si se puede)
  provincia            text,
  nuts                 text,
  tipo_contrato        text,                       -- suministro | servicio | otro
  procedimiento        text,
  estado               text,                       -- previo | en_plazo | evaluacion | adjudicada | resuelta | anulada | otro
  estado_fuente        text,                       -- código original (PUB, EV, cn-standard…)
  es_previo            boolean NOT NULL DEFAULT false,
  presupuesto_sin_iva  numeric,
  valor_estimado       numeric,
  moneda               text DEFAULT 'EUR',
  cpv                  text[] NOT NULL DEFAULT '{}',
  familias             text[] NOT NULL DEFAULT '{}',
  encaje               integer NOT NULL DEFAULT 0,
  encaje_nivel         text NOT NULL DEFAULT 'baja', -- alta | media | baja
  encaje_motivos       text[] NOT NULL DEFAULT '{}',
  plazo_presentacion   timestamptz,
  duracion_meses       numeric,
  fecha_publicacion    date,
  actualizado_fuente   timestamptz,
  url                  text,
  documentos           jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{tipo, nombre, url}]
  datos                jsonb NOT NULL DEFAULT '{}'::jsonb,  -- solvencia, garantías, criterios, lotes…
  adjudicatario        text,
  importe_adjudicacion numeric,
  fecha_adjudicacion   date,
  vence_estimado       date,
  resumen              jsonb,
  resumen_estado       text NOT NULL DEFAULT 'pendiente',   -- pendiente | hecho | sin_pliegos | error | no_aplica
  resumen_fecha        timestamptz,
  primera_vez          timestamptz NOT NULL DEFAULT now(),
  modificado           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lc_licitaciones_plazo  ON public.lc_licitaciones (plazo_presentacion);
CREATE INDEX IF NOT EXISTS lc_licitaciones_encaje ON public.lc_licitaciones (encaje DESC);
CREATE INDEX IF NOT EXISTS lc_licitaciones_estado ON public.lc_licitaciones (estado);
CREATE INDEX IF NOT EXISTS lc_licitaciones_vence  ON public.lc_licitaciones (vence_estimado) WHERE vence_estimado IS NOT NULL;
CREATE INDEX IF NOT EXISTS lc_licitaciones_resumen ON public.lc_licitaciones (resumen_estado);

-- 3. SEGUIMIENTO (lo que decide SIBOL) ---------------------------------------
CREATE TABLE IF NOT EXISTS public.lc_seguimiento (
  licitacion_id    text PRIMARY KEY REFERENCES public.lc_licitaciones(id) ON DELETE CASCADE,
  estado           text NOT NULL DEFAULT 'nueva'
                   CHECK (estado IN ('nueva','interesa','preparando','presentada','ganada','perdida','descartada')),
  responsable      text,
  notas            text,
  motivo_descarte  text,
  fecha_interna    date,
  actualizado_por  uuid DEFAULT auth.uid(),
  actualizado      timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.lc_seguimiento_sello()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.actualizado := now();
  NEW.actualizado_por := COALESCE(auth.uid(), NEW.actualizado_por);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lc_seguimiento_sello ON public.lc_seguimiento;
CREATE TRIGGER lc_seguimiento_sello BEFORE INSERT OR UPDATE ON public.lc_seguimiento
  FOR EACH ROW EXECUTE FUNCTION public.lc_seguimiento_sello();

-- 4. ESTADO DEL RECOLECTOR ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lc_recolector (
  fuente          text PRIMARY KEY,     -- placsp | placsp_agregada | ted
  cursor          text,                 -- última marca de tiempo / fecha procesada
  continuar_url   text,                 -- página pendiente si la pasada no llegó al cursor
  objetivo        text,                 -- marca nueva que se fijará al terminar el atasco
  ultima_pasada   timestamptz,
  ultima_ok       timestamptz,
  ultimo_error    text,
  stats           jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- 5. PERMISOS ------------------------------------------------------------------
REVOKE ALL ON public.lc_usuarios, public.lc_login_throttle, public.lc_licitaciones,
              public.lc_seguimiento, public.lc_recolector FROM anon, authenticated;
GRANT SELECT ON public.lc_usuarios, public.lc_licitaciones, public.lc_recolector TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.lc_seguimiento TO authenticated;

ALTER TABLE public.lc_usuarios       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lc_login_throttle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lc_licitaciones   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lc_seguimiento    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lc_recolector     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lc_usuarios_yo ON public.lc_usuarios;
CREATE POLICY lc_usuarios_yo ON public.lc_usuarios
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS lc_licitaciones_leer ON public.lc_licitaciones;
CREATE POLICY lc_licitaciones_leer ON public.lc_licitaciones
  FOR SELECT TO authenticated USING ((SELECT public.lc_es_usuario()));

DROP POLICY IF EXISTS lc_recolector_leer ON public.lc_recolector;
CREATE POLICY lc_recolector_leer ON public.lc_recolector
  FOR SELECT TO authenticated USING ((SELECT public.lc_es_usuario()));

DROP POLICY IF EXISTS lc_seguimiento_leer ON public.lc_seguimiento;
CREATE POLICY lc_seguimiento_leer ON public.lc_seguimiento
  FOR SELECT TO authenticated USING ((SELECT public.lc_es_usuario()));
DROP POLICY IF EXISTS lc_seguimiento_crear ON public.lc_seguimiento;
CREATE POLICY lc_seguimiento_crear ON public.lc_seguimiento
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.lc_es_usuario()));
DROP POLICY IF EXISTS lc_seguimiento_cambiar ON public.lc_seguimiento;
CREATE POLICY lc_seguimiento_cambiar ON public.lc_seguimiento
  FOR UPDATE TO authenticated USING ((SELECT public.lc_es_usuario())) WITH CHECK ((SELECT public.lc_es_usuario()));
