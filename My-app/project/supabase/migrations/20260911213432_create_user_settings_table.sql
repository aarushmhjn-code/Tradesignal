/*
# Create user_settings table for tier tracking and prompt usage

1. New Tables
- `user_settings`
  - `id` (uuid, primary key)
  - `tier` (text, not null, default 'free') — one of 'free', 'pro', 'expert'
  - `prompt_count` (integer, not null, default 0) — number of AI prompts used
  - `prompt_reset_date` (date) — date when prompt count resets (monthly cycle)
  - `created_at` (timestamptz, default now())
  - `updated_at` (timestamptz, default now())
2. Security
- Enable RLS on `user_settings`.
- Single-tenant app (no sign-in), so anon + authenticated full CRUD.
  The data is intentionally shared/public.
3. Notes
- Only one row should exist in this table (the app's current settings).
- The app will create this row on first load if it doesn't exist.
*/
CREATE TABLE IF NOT EXISTS user_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tier text NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'pro', 'expert')),
  prompt_count integer NOT NULL DEFAULT 0,
  prompt_reset_date date NOT NULL DEFAULT (now() + interval '30 days')::date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_user_settings" ON user_settings;
CREATE POLICY "anon_select_user_settings" ON user_settings FOR SELECT
TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_user_settings" ON user_settings;
CREATE POLICY "anon_insert_user_settings" ON user_settings FOR INSERT
TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_user_settings" ON user_settings;
CREATE POLICY "anon_update_user_settings" ON user_settings FOR UPDATE
TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_user_settings" ON user_settings;
CREATE POLICY "anon_delete_user_settings" ON user_settings FOR DELETE
TO anon, authenticated USING (true);
