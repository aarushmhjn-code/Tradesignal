import { createClient } from '@supabase/supabase-js';
import type { Tier } from '@/lib/tiers';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export const supabase = createClient(supabaseUrl, supabasePublishableKey);

export type WatchlistItem = {
  id: string;
  symbol: string;
  company_name: string | null;
  price: number;
  change_percent: number;
  signal: 'Bullish' | 'Bearish';
  sparkline: number[];
  created_at: string;
  user_id: string;
  is_favorite: boolean;
  group_name: string;
  note: string | null;
};

export type UserSettings = {
  id: string;
  tier: Tier;
  prompt_count: number;
  prompt_reset_date: string;
  created_at: string;
  updated_at: string;
  user_id: string;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
};

export type ChartPoint = {
  time: number;
  close: number;
  open: number;
  high: number;
  low: number;
  volume: number;
};

export type NewsArticle = {
  id: string;
  headline: string;
  summary: string;
  author: string | null;
  source: string;
  url: string;
  published_at: string;
  image_url: string | null;
};

export type StockData = {
  symbol: string;
  company_name: string;
  price: number;
  change_percent: number;
  change_amount: number;
  signal: 'Bullish' | 'Bearish';
  sparkline: number[];
  chart_data: ChartPoint[];
  day_high: number | null;
  day_low: number | null;
  volume: number | null;
  market_cap: number | null;
  fifty_two_week_high: number | null;
  fifty_two_week_low: number | null;
  currency: string;
  exchange: string;
  previous_close: number | null;
  news: NewsArticle[];
};

export type Direction = 'Bullish' | 'Bearish' | 'Sideways';

export type ForecastDay = {
  day_index: number; // 1..30
  date: string;      // YYYY-MM-DD
  price: number;
};

export type StockEstimate = {
  id: string;
  symbol: string;
  estimate_date: string;
  input_price: number;
  direction: Direction;
  target_price_end: number;
  target_high_30d: number;
  target_low_30d: number;
  confidence: number;
  rationale: string;
  forecast: ForecastDay[];
  created_at: string;
  already_generated_today?: boolean;
  estimates_used_today?: number;
  estimates_limit_per_day?: number;
};
