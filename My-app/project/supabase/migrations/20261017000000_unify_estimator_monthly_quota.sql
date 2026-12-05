ALTER TABLE public.ai_prediction_usage RENAME TO ai_estimator_usage;
ALTER TABLE public.ai_estimator_usage RENAME COLUMN predictions_used TO estimates_used;

DROP POLICY IF EXISTS "select_own_ai_prediction_usage" ON public.ai_estimator_usage;
CREATE POLICY "select_own_ai_estimator_usage" ON public.ai_estimator_usage
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP FUNCTION IF EXISTS public.get_ai_prediction_usage(boolean);

CREATE OR REPLACE FUNCTION public.get_ai_estimator_usage(p_consume boolean DEFAULT false)
RETURNS TABLE (allowed boolean, estimates_used_this_month integer, monthly_limit integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_tier text;
  v_month_key text := to_char(timezone('utc', now()), 'YYYY-MM');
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
    WHEN 'pro' THEN 5
    WHEN 'expert' THEN 10
    ELSE 0
  END;

  IF p_consume AND v_limit > 0 THEN
    INSERT INTO public.ai_estimator_usage AS usage (
      user_id, month_key, estimates_used, updated_at
    )
    VALUES (v_user_id, v_month_key, 1, now())
    ON CONFLICT (user_id, month_key)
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
    LEFT JOIN public.ai_estimator_usage AS usage
      ON usage.user_id = v_user_id
      AND usage.month_key = v_month_key;
  END IF;

  RETURN QUERY SELECT
    CASE WHEN p_consume THEN v_consumed ELSE (v_limit > v_used) END,
    v_used,
    v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_ai_estimator_usage(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_estimator_usage(boolean) TO authenticated;
