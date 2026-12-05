CREATE TABLE IF NOT EXISTS public.price_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  target_price numeric NOT NULL CHECK (target_price > 0),
  direction text NOT NULL CHECK (direction IN ('above', 'below')),
  triggered_at timestamptz,
  triggered_price numeric,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.price_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_own_price_alerts" ON public.price_alerts
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_own_price_alerts" ON public.price_alerts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "delete_own_price_alerts" ON public.price_alerts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_price_alerts_user_symbol
  ON public.price_alerts (user_id, symbol, created_at DESC);
