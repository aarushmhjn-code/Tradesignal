'use client';

import { useState } from 'react';
import { BarChart3, Loader2 } from 'lucide-react';
import type { WatchlistItem, ChartPoint } from '@/lib/supabase-client';
import { Button } from '@/components/ui/button';

type ComparisonSeries = {
  symbol: string;
  points: ChartPoint[];
};

const SERIES_COLORS = ['hsl(var(--primary))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];

export function AssetComparison({ items }: { items: WatchlistItem[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [series, setSeries] = useState<ComparisonSeries[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleSymbol = (symbol: string) => {
    setError(null);
    setSelected((current) => current.includes(symbol)
      ? current.filter((item) => item !== symbol)
      : current.length < 3 ? [...current, symbol] : current);
  };

  const compare = async () => {
    if (selected.length < 2) {
      setError('Choose at least two assets to compare.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
      const requests = selected.map(async (symbol): Promise<ComparisonSeries> => {
        const response = await fetch(
          `${supabaseUrl}/functions/v1/stock-data?symbol=${encodeURIComponent(symbol)}&range=3mo`,
          { headers: { apikey: publishableKey } }
        );
        const result = await response.json();
        if (!response.ok || !Array.isArray(result.chart_data) || result.chart_data.length < 2) {
          throw new Error(result.error || `Could not load comparison data for ${symbol}.`);
        }
        return { symbol, points: result.chart_data };
      });
      setSeries(await Promise.all(requests));
    } catch (compareError) {
      setSeries([]);
      setError(compareError instanceof Error ? compareError.message : 'Could not compare these assets.');
    } finally {
      setLoading(false);
    }
  };

  const returns = series.flatMap((item) => item.points.map((point, index) => {
    const basePrice = item.points[0].close;
    return basePrice > 0 ? ((point.close / basePrice) - 1) * 100 : 0;
  }));
  const minReturn = returns.length ? Math.min(0, ...returns) : -1;
  const maxReturn = returns.length ? Math.max(0, ...returns) : 1;
  const range = maxReturn - minReturn || 1;
  const chart = series.map((item) => {
    const basePrice = item.points[0].close;
    const coords = item.points.map((point, index) => ({
      x: 64 + (index / (item.points.length - 1)) * 910,
      y: 24 + ((maxReturn - ((point.close / basePrice) - 1) * 100) / range) * 250,
    }));
    return {
      ...item,
      path: coords.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '),
    };
  });
  const zeroY = 24 + (maxReturn / range) * 250;

  return (
    <section className="mt-8 rounded-2xl border border-border/50 bg-card/40 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <BarChart3 className="h-4 w-4 text-primary" />
            Compare assets
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Compare percentage change over the same recent period. Choose two or three.
          </p>
        </div>
        <Button onClick={compare} disabled={loading || selected.length < 2} size="sm">
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Compare
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {items.map((item) => (
          <label
            key={item.symbol}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
          >
            <input
              type="checkbox"
              checked={selected.includes(item.symbol)}
              onChange={() => toggleSymbol(item.symbol)}
              disabled={!selected.includes(item.symbol) && selected.length >= 3}
              className="accent-primary"
            />
            {item.symbol}
          </label>
        ))}
      </div>

      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}

      {chart.length > 0 && (
        <>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
            {chart.map((item, index) => (
              <span key={item.symbol} className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="h-0.5 w-5" style={{ backgroundColor: SERIES_COLORS[index] }} />
                {item.symbol}
              </span>
            ))}
          </div>
          <div className="mt-2 h-64 w-full">
            <svg viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label="Comparison of asset percentage changes over three months" className="h-full w-full">
              <line x1="64" x2="974" y1={zeroY} y2={zeroY} stroke="hsl(var(--border))" strokeDasharray="4 4" />
              <text x="8" y="18" fill="hsl(var(--muted-foreground))" fontSize="12">{maxReturn.toFixed(1)}%</text>
              <text x="8" y="292" fill="hsl(var(--muted-foreground))" fontSize="12">{minReturn.toFixed(1)}%</text>
              <text x="8" y={zeroY - 5} fill="hsl(var(--muted-foreground))" fontSize="11">0%</text>
              {chart.map((item, index) => (
                <path key={item.symbol} d={item.path} fill="none" stroke={SERIES_COLORS[index]} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              ))}
            </svg>
          </div>
          <p className="text-xs text-muted-foreground">Past performance is not a prediction of future results.</p>
        </>
      )}
    </section>
  );
}
