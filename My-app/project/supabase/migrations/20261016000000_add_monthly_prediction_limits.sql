CREATE TABLE IF NOT EXISTS ai_prediction_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month_key text NOT NULL,
  predictions_used integer NOT NULL DEFAULT 0 CHECK (predictions_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, month_key)
);

ALTER TABLE ai_prediction_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_ai_prediction_usage" ON ai_prediction_usage;
CREATE POLICY "select_own_ai_prediction_usage" ON ai_prediction_usage
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION get_ai_prediction_usage(p_consume boolean DEFAULT false)
RETURNS TABLE (allowed boolean, predictions_used integer, monthly_limit integer)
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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT user_settings.tier
  INTO v_tier
  FROM public.user_settings
  WHERE user_settings.user_id = v_user_id;

  v_limit := CASE v_tier
    WHEN 'pro' THEN 5
    WHEN 'expert' THEN 10
    ELSE 1
  END;

  IF p_consume THEN
    INSERT INTO public.ai_prediction_usage AS usage (
      user_id, month_key, predictions_used, updated_at
    )
    VALUES (v_user_id, v_month_key, 1, now())
    ON CONFLICT (user_id, month_key)
    DO UPDATE SET
      predictions_used = usage.predictions_used + 1,
      updated_at = now()
    WHERE usage.predictions_used < v_limit
    RETURNING usage.predictions_used INTO v_used;

    IF v_used IS NULL THEN
      SELECT usage.predictions_used
      INTO v_used
      FROM public.ai_prediction_usage AS usage
      WHERE usage.user_id = v_user_id
        AND usage.month_key = v_month_key;
    END IF;
  ELSE
    SELECT COALESCE(usage.predictions_used, 0)
    INTO v_used
    FROM (VALUES (1)) AS seed(value)
    LEFT JOIN public.ai_prediction_usage AS usage
      ON usage.user_id = v_user_id
      AND usage.month_key = v_month_key;
  END IF;

  RETURN QUERY SELECT (v_used < v_limit), v_used, v_limit;
END;
$$;

REVOKE ALL ON FUNCTION get_ai_prediction_usage(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_ai_prediction_usage(boolean) TO authenticated;
