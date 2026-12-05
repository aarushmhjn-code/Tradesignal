CREATE TABLE IF NOT EXISTS public.portfolio_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL CHECK (symbol = upper(symbol)),
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price > 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  traded_at date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.portfolio_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_own_portfolio_transactions" ON public.portfolio_transactions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_paid_portfolio_transactions" ON public.portfolio_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier IN ('pro', 'expert')
    )
  );
CREATE POLICY "delete_own_portfolio_transactions" ON public.portfolio_transactions
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_portfolio_transactions_user_date
  ON public.portfolio_transactions (user_id, traded_at, created_at);

CREATE TABLE IF NOT EXISTS public.portfolio_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  file_name text NOT NULL,
  rows_count integer NOT NULL DEFAULT 0 CHECK (rows_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, content_hash)
);

ALTER TABLE public.portfolio_imports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_own_portfolio_imports" ON public.portfolio_imports
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_paid_portfolio_imports" ON public.portfolio_imports
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier IN ('pro', 'expert')
    )
  );
CREATE POLICY "update_paid_portfolio_imports" ON public.portfolio_imports
  FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier IN ('pro', 'expert')
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier IN ('pro', 'expert')
    )
  );

ALTER TABLE public.portfolio_transactions
  ADD COLUMN IF NOT EXISTS import_batch_id uuid REFERENCES public.portfolio_imports(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.import_portfolio_transactions(
  p_file_hash text,
  p_file_name text,
  p_transactions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_import_id uuid;
  v_imported_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_file_hash IS NULL OR p_file_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid import fingerprint.';
  END IF;
  IF p_file_name IS NULL OR length(p_file_name) > 255 THEN
    RAISE EXCEPTION 'File name is too long.';
  END IF;
  IF p_transactions IS NULL OR jsonb_typeof(p_transactions) <> 'array' THEN
    RAISE EXCEPTION 'Transactions must be provided as an array.';
  END IF;
  IF jsonb_array_length(p_transactions) < 1 OR jsonb_array_length(p_transactions) > 5000 THEN
    RAISE EXCEPTION 'Import must contain between 1 and 5000 transactions.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_settings s
    WHERE s.user_id = auth.uid() AND s.tier IN ('pro', 'expert')
  ) THEN
    RAISE EXCEPTION 'A Pro or Expert plan is required to import transactions.';
  END IF;

  INSERT INTO public.portfolio_imports (user_id, content_hash, file_name)
  VALUES (auth.uid(), p_file_hash, p_file_name)
  ON CONFLICT (user_id, content_hash) DO NOTHING
  RETURNING id INTO v_import_id;

  IF v_import_id IS NULL THEN
    RETURN jsonb_build_object('duplicate', true, 'imported_count', 0);
  END IF;

  INSERT INTO public.portfolio_transactions (
    user_id, import_batch_id, symbol, side, quantity, unit_price, currency, traded_at
  )
  SELECT
    auth.uid(),
    v_import_id,
    upper(t.symbol),
    lower(t.side),
    t.quantity,
    t.unit_price,
    upper(coalesce(nullif(t.currency, ''), 'USD')),
    t.traded_at
  FROM jsonb_to_recordset(p_transactions) AS t(
    symbol text,
    side text,
    quantity numeric,
    unit_price numeric,
    currency text,
    traded_at date
  );

  GET DIAGNOSTICS v_imported_count = ROW_COUNT;
  UPDATE public.portfolio_imports
  SET rows_count = v_imported_count
  WHERE id = v_import_id AND user_id = auth.uid();

  RETURN jsonb_build_object('duplicate', false, 'imported_count', v_imported_count);
END;
$$;

REVOKE ALL ON FUNCTION public.import_portfolio_transactions(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_portfolio_transactions(text, text, jsonb) TO authenticated;

CREATE TABLE IF NOT EXISTS public.portfolio_dividend_settings (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL CHECK (symbol = upper(symbol)),
  annual_dividend_per_share numeric NOT NULL CHECK (annual_dividend_per_share >= 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  payout_frequency text NOT NULL CHECK (payout_frequency IN ('monthly', 'quarterly', 'semiannual', 'annual')),
  dividend_growth_percent numeric NOT NULL DEFAULT 0 CHECK (dividend_growth_percent BETWEEN -100 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);

ALTER TABLE public.portfolio_dividend_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "select_expert_dividend_settings" ON public.portfolio_dividend_settings
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier = 'expert'
    )
  );
CREATE POLICY "insert_expert_dividend_settings" ON public.portfolio_dividend_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier = 'expert'
    )
  );
CREATE POLICY "update_expert_dividend_settings" ON public.portfolio_dividend_settings
  FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier = 'expert'
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier = 'expert'
    )
  );
CREATE POLICY "delete_expert_dividend_settings" ON public.portfolio_dividend_settings
  FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier = 'expert'
    )
  );

DROP POLICY IF EXISTS "insert_own_price_alerts" ON public.price_alerts;
CREATE POLICY "insert_paid_price_alerts" ON public.price_alerts
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.user_settings s
      WHERE s.user_id = auth.uid() AND s.tier IN ('pro', 'expert')
    )
  );
