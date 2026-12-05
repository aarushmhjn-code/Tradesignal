/*
# Add user-scoped auth, owner columns, and auth codes table

## Summary
Converts the app from single-tenant to multi-user (email + 6-digit code auth).
Adds owner columns to watchlist and user_settings, creates auth_codes table for OTP,
updates all RLS policies to owner-scoped.

## Changes

### 1. watchlist table — add user_id column
- `user_id` (uuid, NOT NULL, defaults to auth.uid(), references auth.users ON DELETE CASCADE)

### 2. user_settings table — add user_id column
- `user_id` (uuid, NOT NULL, defaults to auth.uid(), references auth.users ON DELETE CASCADE)
- Unique constraint on user_id (one settings row per user)

### 3. New table: auth_codes
- `id` (uuid PK)
- `email` (text, not null)
- `code` (text, not null) — 6-digit verification code
- `expires_at` (timestamptz, not null) — 10 minute expiry
- `used` (boolean, default false)
- `created_at` (timestamptz, default now())

## Security
- watchlist + user_settings: owner-scoped RLS (auth.uid() = user_id), TO authenticated
- auth_codes: anon + authenticated can INSERT/SELECT/UPDATE (needed for OTP flow before session exists)
- Codes are single-use (marked used=true after verification) and expire after 10 minutes
*/

-- Add user_id to watchlist
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'watchlist' AND column_name = 'user_id') THEN
    ALTER TABLE watchlist ADD COLUMN user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Drop old anon policies on watchlist
DROP POLICY IF EXISTS "anon_select_watchlist" ON watchlist;
DROP POLICY IF EXISTS "anon_insert_watchlist" ON watchlist;
DROP POLICY IF EXISTS "anon_update_watchlist" ON watchlist;
DROP POLICY IF EXISTS "anon_delete_watchlist" ON watchlist;

-- New owner-scoped policies on watchlist
CREATE POLICY "select_own_watchlist" ON watchlist FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_own_watchlist" ON watchlist FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_watchlist" ON watchlist FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "delete_own_watchlist" ON watchlist FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Add user_id to user_settings
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'user_settings' AND column_name = 'user_id') THEN
    ALTER TABLE user_settings ADD COLUMN user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Unique constraint: one settings row per user
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_user_id_key') THEN
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_user_id_key UNIQUE (user_id);
  END IF;
END $$;

-- Drop old anon policies on user_settings
DROP POLICY IF EXISTS "anon_select_user_settings" ON user_settings;
DROP POLICY IF EXISTS "anon_insert_user_settings" ON user_settings;
DROP POLICY IF EXISTS "anon_update_user_settings" ON user_settings;
DROP POLICY IF EXISTS "anon_delete_user_settings" ON user_settings;

-- New owner-scoped policies on user_settings
CREATE POLICY "select_own_settings" ON user_settings FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "insert_own_settings" ON user_settings FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_settings" ON user_settings FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "delete_own_settings" ON user_settings FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Create auth_codes table
CREATE TABLE IF NOT EXISTS auth_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  code text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE auth_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_insert_auth_codes" ON auth_codes;
CREATE POLICY "anon_insert_auth_codes" ON auth_codes FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_select_auth_codes" ON auth_codes;
CREATE POLICY "anon_select_auth_codes" ON auth_codes FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_update_auth_codes" ON auth_codes;
CREATE POLICY "anon_update_auth_codes" ON auth_codes FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_auth_codes_email ON auth_codes (email);
CREATE INDEX IF NOT EXISTS idx_watchlist_user_id ON watchlist (user_id);
CREATE INDEX IF NOT EXISTS idx_user_settings_user_id ON user_settings (user_id);
