/*
# Add AI Estimator — stock_estimates table for daily per-user 30-day forecasts

## Summary
Stores the output of the AI Estimator (Expert plan feature, limited to 1 estimate per user per day).
Each row contains one AI-generated 30-day forward price forecast for one symbol for one user on one day.

## New Tables
- `stock_estimates`
  - `id` (uuid PK)
  - `user_id` (uuid NOT NULL → auth.users ON DELETE CASCADE, defaults to auth.uid())
  - `symbol` (text NOT NULL)
  - `estimate_date` (date NOT NULL DEFAULT today()) — day of generation, used for 1/day rate limit
  - `input_price` (numeric NOT NULL) — spot price at generation time
  - `direction` (text NOT NULL) — 'Bullish' | 'Bearish' | 'Sideways'
  - `target_price_end` (numeric NOT NULL) — model's predicted price on day 30
  - `target_high_30d` (numeric NOT NULL) — predicted high over the 30-day window
  - `target_low_30d` (numeric NOT NULL) — predicted low over the 30-day window
  - `confidence` (integer NOT NULL) — 0-100 percentage
  - `rationale` (text NOT NULL) — 3-5 plain-English sentence explanation from AI
  - `forecast` (jsonb NOT NULL) — array of 30 days: [{ day_index (1-30), date (ISO date), price (number) }]
  - `created_at` (timestamptz NOT NULL DEFAULT now())

## Security
- RLS enabled
- Owner-scoped RLS: user can only SELECT/INSERT their own rows
- Rate-limit enforcement is done in the `estimate-stock` edge function (1 row per user per calendar day)
- Index on (user_id, estimate_date) for the 1/day count query
- Unique constraint on (user_id, estimate_date, symbol) to make insert-race-conditions safe for same symbol;
  the function will still reject any 2nd estimate on the same day regardless of symbol.
*/

CREATE TABLE IF NOT EXISTS stock_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  estimate_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  input_price numeric NOT NULL,
  direction text NOT NULL CHECK (direction IN ('Bullish', 'Bearish', 'Sideways')),
  target_price_end numeric NOT NULL,
  target_high_30d numeric NOT NULL,
  target_low_30d numeric NOT NULL,
  confidence integer NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  rationale text NOT NULL,
  forecast jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE stock_estimates ENABLE ROW LEVEL SECURITY;

-- Owner-scoped RLS (match the pattern from watchlist + user_settings)
DROP POLICY IF EXISTS "select_own_estimates" ON stock_estimates;
CREATE POLICY "select_own_estimates" ON stock_estimates FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_estimates" ON stock_estimates;
CREATE POLICY "insert_own_estimates" ON stock_estimates FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_estimates" ON stock_estimates;
CREATE POLICY "update_own_estimates" ON stock_estimates FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_estimates" ON stock_estimates;
CREATE POLICY "delete_own_estimates" ON stock_estimates FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Uniqueness + indexes
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_estimates_user_day_symbol_unique') THEN
    ALTER TABLE stock_estimates
      ADD CONSTRAINT stock_estimates_user_day_symbol_unique
      UNIQUE (user_id, estimate_date, symbol);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_stock_estimates_user_date
  ON stock_estimates (user_id, estimate_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_estimates_user_symbol
  ON stock_estimates (user_id, symbol);
