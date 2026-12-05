ALTER TABLE public.watchlist
  ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_name text NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS note text;
