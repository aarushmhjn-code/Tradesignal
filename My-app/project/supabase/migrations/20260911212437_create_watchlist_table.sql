/*
# Create watchlist table for TradeSignal

1. New Tables
- `watchlist`
  - `id` (uuid, primary key)
  - `symbol` (text, not null) — the stock ticker, e.g. AAPL, TSLA
  - `company_name` (text) — optional company name for display
  - `price` (numeric, default 0) — simulated current price
  - `change_percent` (numeric, default 0) — daily change percentage
  - `signal` (text, default 'Bullish') — technical signal tag: 'Bullish' or 'Bearish'
  - `sparkline` (jsonb, default '[]') — array of simulated price points for the mini line chart
  - `created_at` (timestamptz, default now())
2. Security
- Enable RLS on `watchlist`.
- This is a single-tenant app with no sign-in screen, so allow anon + authenticated full CRUD.
  The data is intentionally shared/public — USING (true) is acceptable here.
*/

CREATE TABLE IF NOT EXISTS watchlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL,
  company_name text,
  price numeric NOT NULL DEFAULT 0,
  change_percent numeric NOT NULL DEFAULT 0,
  signal text NOT NULL DEFAULT 'Bullish',
  sparkline jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE watchlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_watchlist" ON watchlist;
CREATE POLICY "anon_select_watchlist" ON watchlist FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_watchlist" ON watchlist;
CREATE POLICY "anon_insert_watchlist" ON watchlist FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_watchlist" ON watchlist;
CREATE POLICY "anon_update_watchlist" ON watchlist FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_watchlist" ON watchlist;
CREATE POLICY "anon_delete_watchlist" ON watchlist FOR DELETE
TO anon, authenticated USING (true);

CREATE INDEX IF NOT EXISTS idx_watchlist_symbol ON watchlist (symbol);
CREATE INDEX IF NOT EXISTS idx_watchlist_created_at ON watchlist (created_at DESC);
