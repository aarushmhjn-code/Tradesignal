export type Tier = 'free' | 'pro' | 'expert';

export type TierConfig = {
  id: Tier;
  name: string;
  price: string;
  period: string;
  tagline: string;
  maxStocks: number | null;
  maxPrompts: number | null;
  hasEstimator: boolean;
  maxEstimatesPerDay: number;
  features: string[];
  highlight?: boolean;
};

export const TIERS: Record<Tier, TierConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    price: '$0',
    period: 'forever',
    tagline: 'Simple tools to start learning',
    maxStocks: null,
    maxPrompts: 30,
    hasEstimator: false,
    maxEstimatesPerDay: 0,
    features: [
      'Unlimited stocks, forex, and crypto in your watchlist',
      'Beginner-friendly jargon translator',
      'Historical charts with real market data',
      '30 AI coach prompts per month',
      'Save and revisit AI Coach conversations',
      'Bullish / Bearish signals',
      'Charts with 1D to 10Y timeframes',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    price: '$7.99',
    period: '/month',
    tagline: 'More room to research and learn',
    maxStocks: null,
    maxPrompts: 50,
    hasEstimator: true,
    maxEstimatesPerDay: 1,
    features: [
      'Unlimited stocks, forex, and crypto in your watchlist',
      'Import portfolio transaction history (CSV or Excel)',
      'Smart threshold price alerts with browser notifications',
      '50 AI coach prompts per month',
      '1 AI Estimator forecast per day',
      'All Free features included',
    ],
  },
  expert: {
    id: 'expert',
    name: 'Expert',
    price: '$9.99',
    period: '/month',
    tagline: 'The complete toolkit for active research',
    maxStocks: null,
    maxPrompts: 100,
    hasEstimator: true,
    maxEstimatesPerDay: 2,
    features: [
      'Unlimited assets (stocks, forex, crypto) in watchlist',
      '100 AI coach prompts per month',
      '2 AI Estimator forecasts per day',
      'Compound dividend calendar ladder',
      'Portfolio currency conversion in USD, EUR, GBP, or JPY',
      '30-day forward price forecasts with confidence and rationale',
      'All Pro features included',
    ],
    highlight: true,
  },
};

export const TIER_ORDER: Tier[] = ['free', 'pro', 'expert'];
