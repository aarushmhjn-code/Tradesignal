CREATE TABLE IF NOT EXISTS public.ai_estimator_daily_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  estimates_used integer NOT NULL DEFAULT 0 CHECK (estimates_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

ALTER TABLE public.ai_estimator_daily_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_estimator_daily_usage FROM anon, authenticated;

DROP POLICY IF EXISTS "select_own_ai_estimator_daily_usage"
  ON public.ai_estimator_daily_usage;
CREATE POLICY "select_own_ai_estimator_daily_usage"
  ON public.ai_estimator_daily_usage
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

INSERT INTO public.ai_estimator_daily_usage (user_id, usage_date, estimates_used)
SELECT user_id, (now() AT TIME ZONE 'UTC')::date, count(*)::integer
FROM public.stock_estimates
WHERE estimate_date = (now() AT TIME ZONE 'UTC')::date
GROUP BY user_id
ON CONFLICT (user_id, usage_date) DO NOTHING;

DROP FUNCTION IF EXISTS public.get_ai_estimator_usage(boolean);

CREATE FUNCTION public.get_ai_estimator_usage(p_consume boolean DEFAULT false)
RETURNS TABLE (allowed boolean, estimates_used_today integer, daily_limit integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_tier text;
  v_usage_date date := (now() AT TIME ZONE 'UTC')::date;
  v_limit integer;
  v_used integer;
  v_consumed boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT settings.tier
  INTO v_tier
  FROM public.user_settings AS settings
  WHERE settings.user_id = v_user_id;

  v_limit := CASE v_tier
    WHEN 'pro' THEN 1
    WHEN 'expert' THEN 2
    ELSE 0
  END;

  IF p_consume AND v_limit > 0 THEN
    INSERT INTO public.ai_estimator_daily_usage AS usage (
      user_id, usage_date, estimates_used, updated_at
    )
    VALUES (v_user_id, v_usage_date, 1, now())
    ON CONFLICT (user_id, usage_date)
    DO UPDATE SET
      estimates_used = usage.estimates_used + 1,
      updated_at = now()
    WHERE usage.estimates_used < v_limit
    RETURNING usage.estimates_used INTO v_used;
    v_consumed := v_used IS NOT NULL;
  END IF;

  IF v_used IS NULL THEN
    SELECT COALESCE(usage.estimates_used, 0)
    INTO v_used
    FROM (VALUES (1)) AS seed(value)
    LEFT JOIN public.ai_estimator_daily_usage AS usage
      ON usage.user_id = v_user_id
      AND usage.usage_date = v_usage_date;
  END IF;

  RETURN QUERY SELECT
    CASE WHEN p_consume THEN v_consumed ELSE (v_limit > v_used) END,
    v_used,
    v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_ai_estimator_usage(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_estimator_usage(boolean) TO authenticated;

CREATE TABLE IF NOT EXISTS public.ai_estimator_attempts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_date date NOT NULL,
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 32),
  attempts_used integer NOT NULL DEFAULT 0 CHECK (attempts_used BETWEEN 0 AND 3),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, attempt_date, symbol)
);

ALTER TABLE public.ai_estimator_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_estimator_attempts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_ai_estimator_attempt(p_symbol text)
RETURNS TABLE (allowed boolean, attempts_used_today integer, daily_attempt_limit integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_tier text;
  v_attempt_date date := (now() AT TIME ZONE 'UTC')::date;
  v_symbol text := upper(btrim(p_symbol));
  v_limit integer := 3;
  v_used integer;
  v_allowed boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_symbol IS NULL OR length(v_symbol) NOT BETWEEN 1 AND 32 THEN
    RAISE EXCEPTION 'A valid symbol is required';
  END IF;

  SELECT settings.tier
  INTO v_tier
  FROM public.user_settings AS settings
  WHERE settings.user_id = v_user_id;

  IF v_tier IS NULL OR v_tier NOT IN ('pro', 'expert') THEN
    RETURN QUERY SELECT false, 0, v_limit;
    RETURN;
  END IF;

  INSERT INTO public.ai_estimator_attempts AS attempts (
    user_id, attempt_date, symbol, attempts_used, updated_at
  )
  VALUES (v_user_id, v_attempt_date, v_symbol, 1, now())
  ON CONFLICT (user_id, attempt_date, symbol)
  DO UPDATE SET
    attempts_used = attempts.attempts_used + 1,
    updated_at = now()
  WHERE attempts.attempts_used < v_limit
  RETURNING attempts.attempts_used INTO v_used;

  v_allowed := v_used IS NOT NULL;
  IF v_used IS NULL THEN
    SELECT attempts.attempts_used
    INTO v_used
    FROM public.ai_estimator_attempts AS attempts
    WHERE attempts.user_id = v_user_id
      AND attempts.attempt_date = v_attempt_date
      AND attempts.symbol = v_symbol;
  END IF;

  RETURN QUERY SELECT v_allowed, COALESCE(v_used, 0), v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_estimator_attempt(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_ai_estimator_attempt(text) TO authenticated;
