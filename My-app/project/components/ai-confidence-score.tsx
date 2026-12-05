'use client';

import { Activity, CircleHelp } from 'lucide-react';
import type { StockData } from '@/lib/supabase-client';

type Predictability = {
  score: number;
  volatility: number;
  label: 'Higher' | 'Moderate' | 'Lower';
  explanation: string;
};

function evaluatePredictability(stock: StockData): Predictability | null {
  const closes = stock.chart_data
    .map((point) => point.close)
    .filter((price) => Number.isFinite(price) && price > 0)
    .slice(-31);
  if (closes.length < 10) return null;

  const returns = closes.slice(1).map((price, index) => Math.log(price / closes[index]));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(returns.length - 1, 1);
  const monthlyVolatility = Math.sqrt(variance * 30);
  if (!Number.isFinite(monthlyVolatility)) return null;

  const isCrypto = stock.symbol.includes('-');
  const isForex = stock.symbol.endsWith('=X');
  const categoryCap = isCrypto ? 42 : isForex ? 70 : 88;
  const score = Math.max(5, Math.min(categoryCap, Math.round(88 - monthlyVolatility * 100)));
  const label = score >= 70 ? 'Higher' : score >= 45 ? 'Moderate' : 'Lower';
  const explanation = isCrypto
    ? 'Crypto prices can react sharply to news and sentiment; the score is capped to reflect that added uncertainty.'
    : isForex
      ? 'Currency markets can move quickly around economic news and policy changes.'
      : label === 'Higher'
        ? 'Recent price swings were comparatively smaller; that does not make future moves predictable.'
        : label === 'Moderate'
          ? 'Recent price swings were mixed. This measure does not account for upcoming events.'
          : 'Recent price swings were larger, making short-term paths less stable.';

  return { score, volatility: monthlyVolatility * 100, label, explanation };
}

export function AIConfidenceScore({ stock }: { stock: StockData }) {
  const result = evaluatePredictability(stock);
  const color = !result || result.score < 45
    ? 'text-amber-400'
    : result.score < 70
      ? 'text-sky-400'
      : 'text-blue-400';
  const strokeColor = !result || result.score < 45
    ? 'stroke-amber-400'
    : result.score < 70
      ? 'stroke-sky-400'
      : 'stroke-blue-400';

  return (
    <aside className="flex flex-col items-center rounded-2xl border border-border/50 bg-card/50 p-5 text-center">
      <div className="mb-2 flex items-center gap-2 self-start text-left">
        <Activity className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold">AI confidence context</h2>
      </div>
      <p className="mb-4 self-start text-left text-xs leading-relaxed text-muted-foreground">
        A volatility-based context score from recent price changes, not a chance of forecast accuracy.
      </p>

      {result ? (
        <div
          className="relative my-2 flex h-36 w-36 items-center justify-center"
          role="img"
          aria-label={`Historical predictability score ${result.score} out of 100, ${result.label.toLowerCase()} recent predictability`}
        >
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="60" cy="60" r="48" fill="none" stroke="currentColor" strokeWidth="9" className="text-secondary" />
            <circle
              cx="60"
              cy="60"
              r="48"
              fill="none"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={`${(result.score / 100) * 301.59} 301.59`}
              className={strokeColor}
            />
          </svg>
          <div className="absolute">
            <p className={`text-3xl font-bold tabular-nums ${color}`}>{result.score}%</p>
            <p className="text-[11px] text-muted-foreground">{result.label} context</p>
          </div>
        </div>
      ) : (
        <div className="my-2 flex h-36 w-36 flex-col items-center justify-center rounded-full border border-dashed border-border text-muted-foreground">
          <CircleHelp className="mb-2 h-6 w-6" />
          <span className="text-xs">Insufficient history</span>
        </div>
      )}

      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {result
          ? `${result.volatility.toFixed(1)}% observed 30-day volatility. ${result.explanation}`
          : 'More historical prices are needed to estimate recent volatility.'}
      </p>
      <p className="mt-3 text-[11px] font-medium text-foreground">
        Historical volatility can change quickly and does not forecast returns.
      </p>
    </aside>
  );
}
