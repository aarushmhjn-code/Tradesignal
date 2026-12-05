-- Create usage_tracking table for monthly AI prompt limits per user

CREATE TABLE IF NOT EXISTS usage_tracking (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    month_key TEXT NOT NULL, -- format: 'YYYY-MM'
    plan_type TEXT NOT NULL DEFAULT 'free', -- 'free', 'pro', 'expert'
    prompt_count INTEGER NOT NULL DEFAULT 0,
    prompt_limit INTEGER NOT NULL DEFAULT 30, -- prompts per month based on plan
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, month_key)
);

-- Enable Row Level Security
ALTER TABLE usage_tracking ENABLE ROW LEVEL SECURITY;

-- Users can view their own usage
CREATE POLICY "Users can view own usage" ON usage_tracking
    FOR SELECT
    USING (auth.uid() = user_id);

-- Users can insert their own usage
CREATE POLICY "Users can insert own usage" ON usage_tracking
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- Users can update their own usage
CREATE POLICY "Users can update own usage" ON usage_tracking
    FOR UPDATE
    USING (auth.uid() = user_id);

-- Allow service role to do anything (for edge functions)
CREATE POLICY "Service role full access" ON usage_tracking
    FOR ALL
    USING (auth.role() = 'service_role');

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_usage_tracking_user_month ON usage_tracking(user_id, month_key);