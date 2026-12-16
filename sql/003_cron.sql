-- ============================================================================
-- SIBOL Licitaciones · lc_003_cron
-- El recolector se dispara solo cada hora (minuto 17) desde la propia base.
--
-- El pase que usa el cron está en el «Vault» de Supabase (lc_cron_token). Es un
-- JWT role=anon con la marca lc_cron:true, firmado con el secreto del proyecto:
-- no da ningún permiso sobre la base, solo sirve para que la Edge Function
-- acepte la llamada. Se genera con scripts/pase-cron.mjs y se guarda con
--   select vault.create_secret('<pase>', 'lc_cron_token', 'Pase del cron de SIBOL Licitaciones');
-- (el pase NO se escribe en este fichero).
-- ============================================================================
SELECT cron.schedule(
  'lc-recolector',
  '17 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://hjohwgratesdywyycaai.supabase.co/functions/v1/lc-recolector',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'lc_cron_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
