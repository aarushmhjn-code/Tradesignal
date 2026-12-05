ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS stripe_customer_id text,
  ADD COLUMN IF NOT EXISTS stripe_subscription_id text;

CREATE UNIQUE INDEX IF NOT EXISTS user_settings_stripe_customer_id_key
  ON public.user_settings (stripe_customer_id)
  WHERE stripe_customer_id IS NOT NULL;

REVOKE UPDATE ON public.user_settings FROM anon, authenticated;
GRANT UPDATE (prompt_count, prompt_reset_date, updated_at)
  ON public.user_settings TO authenticated;

REVOKE INSERT ON public.user_settings FROM anon, authenticated;
GRANT INSERT (user_id, tier, prompt_count, prompt_reset_date)
  ON public.user_settings TO authenticated;

REVOKE DELETE ON public.user_settings FROM anon, authenticated;
DROP POLICY IF EXISTS "delete_own_settings" ON public.user_settings;

DROP POLICY IF EXISTS "insert_own_settings" ON public.user_settings;
CREATE POLICY "insert_own_settings" ON public.user_settings
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND tier = 'free');
