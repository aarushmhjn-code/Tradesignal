'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-provider';
import { supabase, type ForecastDay, type StockData, type StockEstimate } from '@/lib/supabase-client';
import { AIConfidenceScore } from '@/components/ai-confidence-score';

type EstimateResponse = {
  estimate?: StockEstimate;
  error?: string;
  requires_plan?: 'pro';
};

type ChartPoint = {
  time: number;
  actualPrice: number | null;
  estimatePrice: number | null;
  optimisticPrice: number | null;
  pessimisticPrice: number | null;
  actualMarketData?: StockData['chart_data'][number];
};

type ScenarioForecast = {
  dailyVolatility: number;
  optimistic: { date: string; day_index: number; price: number }[];
  pessimistic: { date: string; day_index: number; price: number }[];
};

function buildScenarios(stock: StockData | null, estimate: StockEstimate | null): ScenarioForecast | null {
  if (!stock || !estimate || estimate.forecast.length !== 30) return null;
  const closes = stock.chart_data
    .map((point) => point.close)
    .filter((price) => Number.isFinite(price) && price > 0)
    .slice(-61);
  if (closes.length < 10) return null;

  const returns = closes.slice(1).map((price, index) => Math.log(price / closes[index]));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(returns.length - 1, 1);
  const dailyVolatility = Math.sqrt(variance);
  if (!Number.isFinite(dailyVolatility)) return null;

  const priceForScenario = (day: ForecastDay, direction: 1 | -1) => {
    const modelMove = Math.log(day.price / estimate.input_price);
    const historicalBand = dailyVolatility * Math.sqrt(day.day_index);
    const move = Math.max(-Math.log(3), Math.min(Math.log(3), modelMove + direction * historicalBand));
    return estimate.input_price * Math.exp(move);
  };

  return {
    dailyVolatility,
    optimistic: estimate.forecast.map((day) => ({ ...day, price: priceForScenario(day, 1) })),
    pessimistic: estimate.forecast.map((day) => ({ ...day, price: priceForScenario(day, -1) })),
  };
}

function formatVolume(value: number) {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  return String(value);
}

function formatPrice(value: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: value >= 1000 ? 2 : value >= 1 ? 4 : 6,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(value >= 1000 ? 2 : value >= 1 ? 4 : 6)}`;
  }
}

function formatDate(value: number) {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function cleanRationale(rationale: string) {
  return rationale
    .replace(/(?:⚠️\s*)?Educational estimate only\.\s*Not guaranteed financial advice\.?\s*$/i, '')
    .trim();
}

function EstimatorContent({ symbol }: { symbol: string }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [stock, setStock] = useState<StockData | null>(null);
  const [estimate, setEstimate] = useState<StockEstimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [marketUnavailable, setMarketUnavailable] = useState(false);
  const [estimateUnavailable, setEstimateUnavailable] = useState(false);
  const [estimateErrorMessage, setEstimateErrorMessage] = useState<string | null>(null);
  const [requiresPlan, setRequiresPlan] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (authLoading || started.current) return;
    started.current = true;

    const loadEstimate = async () => {
      setLoading(true);
      setMarketUnavailable(false);
      setEstimateUnavailable(false);
      setEstimateErrorMessage(null);
      setRequiresPlan(false);
      setNeedsSignIn(false);
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const headers: Record<string, string> = { apikey: publishableKey };
      if (token) headers.Authorization = `Bearer ${token}`;
      let marketLoaded = false;

      try {
        const stockResponse = await fetch(
          `${supabaseUrl}/functions/v1/stock-data?symbol=${encodeURIComponent(symbol)}&range=3mo`,
          { headers }
        );
        if (!stockResponse.ok) {
          throw new Error('Market data is temporarily unavailable.');
        }
        const stockData: StockData = await stockResponse.json();
        if (!stockData.chart_data?.length) {
          throw new Error('Market data is temporarily unavailable.');
        }
        setStock(stockData);
        marketLoaded = true;

        if (!token) {
          setNeedsSignIn(true);
          return;
        }

        const estimateResponse = await fetch(`${supabaseUrl}/functions/v1/estimate-stock`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol }),
        });
        const estimateBody: EstimateResponse = await estimateResponse.json().catch(() => ({}));
        if (estimateResponse.status === 403) {
          setRequiresPlan(true);
          return;
        }
        if (estimateResponse.status === 429) {
          setEstimateUnavailable(true);
          setEstimateErrorMessage(estimateBody.error || 'Your estimate limit has been reached. Please try again later.');
          return;
        }
        if (!estimateResponse.ok) {
          setEstimateUnavailable(true);
          setEstimateErrorMessage(
            estimateResponse.status === 502
              ? estimateBody.error || 'The AI could not validate a forecast from the available market data. Your estimate quota was not used; please try again later.'
              : 'The AI forecast could not be completed right now. Your estimate quota was not used.'
          );
          return;
        }

        if (!estimateBody.estimate) {
          setEstimateUnavailable(true);
          setEstimateErrorMessage('The AI returned no validated forecast. Your estimate quota was not used.');
          return;
        }

        setEstimate(estimateBody.estimate);
      } catch {
        if (marketLoaded) {
          setEstimateUnavailable(true);
          setEstimateErrorMessage('The AI forecast could not be reached. Your estimate quota was not used.');
        }
        else setMarketUnavailable(true);
      } finally {
        setLoading(false);
      }
    };

    void loadEstimate();
  }, [authLoading, symbol, user]);

  const scenarios = buildScenarios(stock, estimate);

  const chartData: ChartPoint[] = (() => {
    if (!stock) return [];
    const points = stock.chart_data.map<ChartPoint>((point) => ({
      time: point.time * 1000,
      actualPrice: point.close,
      estimatePrice: null,
      optimisticPrice: null,
      pessimisticPrice: null,
      actualMarketData: point,
    }));
    if (!estimate) return points;

    const lastPoint = points[points.length - 1];
    lastPoint.actualPrice = estimate.input_price;
    lastPoint.estimatePrice = estimate.input_price;
    return [
      ...points,
      ...estimate.forecast.map((day, index) => ({
        time: Date.parse(`${day.date}T00:00:00Z`),
        actualPrice: null,
        estimatePrice: day.price,
        optimisticPrice: scenarios?.optimistic[index]?.price ?? null,
        pessimisticPrice: scenarios?.pessimistic[index]?.price ?? null,
      })),
    ];
  })();

  const priceDirection = estimate?.direction ?? stock?.signal;
  const actualColor = priceDirection === 'Bullish'
    ? 'hsl(var(--success))'
    : priceDirection === 'Bearish'
      ? 'hsl(var(--error))'
      : 'hsl(var(--muted-foreground))';

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-10">
      <Button variant="ghost" className="mb-6 gap-2" onClick={() => router.back()}>
        <ArrowLeft className="h-4 w-4" />
        Back
      </Button>

      <div className="mb-6">
        <div className="mb-2 flex items-center gap-2 text-sm text-primary">
          <Sparkles className="h-4 w-4" />
          AI Estimator
        </div>
        <h1 className="text-3xl font-bold tracking-tight">
          {stock?.company_name || symbol} <span className="text-muted-foreground">({symbol})</span>
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Actual market prices and a 30-day AI-generated estimate.
        </p>
      </div>

      {loading && !stock && (
        <div className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-2xl border border-border/50 bg-card/40">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Loading market prices…</p>
        </div>
      )}

      {!loading && !stock && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/50 bg-card/40 p-4">
          <p className="text-sm text-muted-foreground">
            {marketUnavailable ? 'Market prices are temporarily unavailable.' : 'Market prices are loading.'}
          </p>
          <Button variant="outline" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      )}

      {stock && (
        <>
          {estimate ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Metric label="Latest price used" value={formatPrice(estimate.input_price, stock.currency)} />
              <Metric
                label="AI base estimate · day 30"
                value={formatPrice(estimate.target_price_end, stock.currency)}
                valueClassName={estimate.direction === 'Bearish' ? 'text-error' : 'text-success'}
                detail={`${((estimate.target_price_end / estimate.input_price - 1) * 100) >= 0 ? '+' : ''}${((estimate.target_price_end / estimate.input_price - 1) * 100).toFixed(2)}% from current`}
              />
              <Metric
                label="Model trend"
                value={estimate.direction}
                icon={estimate.direction === 'Bearish'
                  ? <TrendingDown className="h-4 w-4" />
                  : <TrendingUp className="h-4 w-4" />}
              />
              <Metric label="AI confidence score" value={`${estimate.confidence}%`} />
              <Metric
                label="AI path high / low"
                value={`${formatPrice(estimate.target_high_30d, stock.currency)} / ${formatPrice(estimate.target_low_30d, stock.currency)}`}
                detail="Highest and lowest prices along the central path."
              />
              {scenarios && (
                <>
                  <Metric
                    label="Higher-price scenario · day 30"
                    value={formatPrice(scenarios.optimistic[29].price, stock.currency)}
                    valueClassName="text-success"
                    detail={`${((scenarios.optimistic[29].price / estimate.input_price - 1) * 100).toFixed(1)}% from current`}
                  />
                  <Metric
                    label="Lower-price scenario · day 30"
                    value={formatPrice(scenarios.pessimistic[29].price, stock.currency)}
                    valueClassName="text-error"
                    detail={`${((scenarios.pessimistic[29].price / estimate.input_price - 1) * 100).toFixed(1)}% from current`}
                  />
                </>
              )}
            </div>
          ) : (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/50 bg-card/40 p-4">
              <p className="text-sm text-muted-foreground">
                {loading
                  ? 'Your market chart is ready. Preparing the 30-day estimate…'
                  : needsSignIn
                    ? 'Sign in with a Pro or Expert account to see the AI forecast.'
                  : requiresPlan
                    ? 'AI estimates are available with a Pro or Expert plan.'
                    : estimateUnavailable
                        ? estimateErrorMessage || 'The AI forecast is temporarily unavailable. Historical prices are shown below.'
                      : 'Your market chart is shown below.'}
              </p>
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
              ) : needsSignIn ? (
                <Link href="/sign-in">
                  <Button variant="outline">Sign in</Button>
                </Link>
              ) : requiresPlan ? (
                <Link href="/plans">
                  <Button variant="outline">View plans</Button>
                </Link>
              ) : (
                <Button variant="outline" onClick={() => window.location.reload()}>
                  Try again
                </Button>
              )}
            </div>
          )}

          <section className="mb-4 grid gap-3 sm:grid-cols-3">
            {(() => {
              const history = stock.chart_data;
              const firstClose = history[0]?.close ?? stock.price;
              const lastClose = history[history.length - 1]?.close ?? stock.price;
              const high = Math.max(...history.map((point) => point.high));
              const low = Math.min(...history.map((point) => point.low));
              const periodChange = firstClose > 0 ? ((lastClose / firstClose) - 1) * 100 : 0;
              const lastObserved = history[history.length - 1]?.time;
              return (
                <>
                  <Metric
                    label={`${history.length}-bar observed change`}
                    value={`${periodChange >= 0 ? '+' : ''}${periodChange.toFixed(2)}%`}
                    valueClassName={periodChange >= 0 ? 'text-success' : 'text-error'}
                  />
                  <Metric
                    label="Observed high / low"
                    value={`${formatPrice(high, stock.currency)} / ${formatPrice(low, stock.currency)}`}
                  />
                  <Metric
                    label="Latest market bar"
                    value={lastObserved ? new Date(lastObserved * 1000).toLocaleString() : 'Unavailable'}
                    detail="Provider timestamps may be delayed."
                  />
                </>
              );
            })()}
          </section>

          <section className="mb-4 grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <PriceChart
              stock={stock}
              estimate={estimate}
              scenarios={scenarios}
              chartData={chartData}
              actualColor={actualColor}
            />
            <AIConfidenceScore stock={stock} />
          </section>
          <p className="mt-3 text-xs text-slate-500 font-mono leading-relaxed">
            TradeSignal models simulate structural statistical paths based on historical variance. This is strictly educational context and not personalized financial advice. Invest responsibly.
          </p>

          {estimate && (
            <>
              <section className="mt-4 grid gap-3 md:grid-cols-3">
                <ScenarioCard
                  title="AI base case · central estimate"
                  description="The model's central price path from recent market history. It is not a statistically proven probability ranking."
                  value={estimate.target_price_end}
                  startPrice={estimate.input_price}
                  currency={stock.currency}
                  tone="blue"
                />
                {scenarios && (
                  <>
                    <ScenarioCard
                      title="Higher-price alternative"
                      description="Illustrative path using the upper side of recent historical volatility."
                      value={scenarios.optimistic[29].price}
                      startPrice={estimate.input_price}
                      currency={stock.currency}
                      tone="green"
                    />
                    <ScenarioCard
                      title="Lower-price alternative"
                      description="Illustrative path using the lower side of recent historical volatility."
                      value={scenarios.pessimistic[29].price}
                      startPrice={estimate.input_price}
                      currency={stock.currency}
                      tone="red"
                    />
                  </>
                )}
              </section>
              <p className="mt-3 rounded-lg border border-border/50 bg-secondary/20 p-3 text-xs leading-relaxed text-muted-foreground">
                Scenarios are not probability-ranked and are not promises. The higher/lower paths apply one 30-day
                historical-volatility band from recent daily closes around the AI base path; actual moves can fall
                outside this range. The AI confidence score is not a calibrated chance of being correct. This model
                uses price history, not live news or verified company fundamentals.
              </p>
              <section className="mt-4 rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-blue-950 dark:text-blue-100">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-blue-500" />
                  AI&apos;s take
                </div>
                <p className="text-sm leading-relaxed">
                  {cleanRationale(estimate.rationale)}
                </p>
              </section>
              <p className="mt-3 text-right text-xs text-muted-foreground">
                {estimate.estimates_used_today ?? '—'} of {estimate.estimates_limit_per_day ?? '—'} Estimator forecasts used today
              </p>
            </>
          )}
          <p className="mt-4 rounded-xl border border-warning/20 bg-warning/5 p-4 text-sm text-muted-foreground">
            Treat them as speculative information, not financial advice.
          </p>
        </>
      )}
    </div>
  );
}

function PriceChart({
  stock,
  estimate,
  scenarios,
  chartData,
  actualColor,
}: {
  stock: StockData;
  estimate: StockEstimate | null;
  scenarios: ScenarioForecast | null;
  chartData: ChartPoint[];
  actualColor: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredPrice, setHoveredPrice] = useState<number | null>(null);
  const plot = { left: 104, right: 970, top: 20, bottom: 398 };
  const prices = chartData.flatMap((point) =>
    [point.actualPrice, point.estimatePrice, point.optimisticPrice, point.pessimisticPrice].filter(
      (price): price is number => price !== null && Number.isFinite(price)
    )
  );
  const minimum = prices.length ? Math.min(...prices) : 0;
  const maximum = prices.length ? Math.max(...prices) : 1;
  const priceRange = maximum - minimum || Math.max(Math.abs(maximum) * 0.05, 1);
  const timeStart = chartData[0]?.time ?? 0;
  const timeEnd = chartData[chartData.length - 1]?.time ?? timeStart + 1;
  const timeRange = timeEnd - timeStart || 1;
  const x = (time: number) => plot.left + ((time - timeStart) / timeRange) * (plot.right - plot.left);
  const y = (price: number) => plot.top + ((maximum - price) / priceRange) * (plot.bottom - plot.top);
  const linePath = (key: keyof Pick<ChartPoint, 'actualPrice' | 'estimatePrice' | 'optimisticPrice' | 'pessimisticPrice'>) =>
    chartData.reduce((path, point) => {
      const price = point[key];
      if (price === null || !Number.isFinite(price)) return path;
      return `${path}${path ? ' L' : 'M'} ${x(point.time).toFixed(2)} ${y(price).toFixed(2)}`;
    }, '');
  const yTicks = Array.from({ length: 7 }, (_, index) =>
    maximum - (priceRange * index) / 6
  );
  const xTicks = Array.from({ length: 5 }, (_, index) =>
    timeStart + (timeRange * index) / 4
  );
  const actualPath = linePath('actualPrice');
  const estimatePath = estimate ? linePath('estimatePrice') : '';
  const optimisticPath = scenarios ? linePath('optimisticPrice') : '';
  const pessimisticPath = scenarios ? linePath('pessimisticPrice') : '';
  const hoveredPoint = hoveredIndex === null ? null : chartData[hoveredIndex];
  const areaPath = (key: keyof Pick<ChartPoint, 'actualPrice' | 'estimatePrice' | 'optimisticPrice' | 'pessimisticPrice'>) => {
    const points = chartData.flatMap((point) => {
      const price = point[key];
      return price !== null && Number.isFinite(price)
        ? [{ x: x(point.time), y: y(price) }]
        : [];
    });
    if (points.length < 2) return '';
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath(key)} L ${last.x.toFixed(2)} ${plot.bottom} L ${first.x.toFixed(2)} ${plot.bottom} Z`;
  };
  const actualAreaPath = areaPath('actualPrice');
  const estimateAreaPath = estimate ? areaPath('estimatePrice') : '';
  const gradientId = stock.symbol.replace(/[^a-zA-Z0-9_-]/g, '-');

  return (
    <section className="rounded-2xl border border-border/50 bg-card/40 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="h-0.5 w-5 rounded" style={{ backgroundColor: actualColor }} />
          Actual price{estimate ? ` (${estimate.direction})` : ''}
        </span>
        {estimate && (
          <span className="flex items-center gap-2">
            <span className="h-0.5 w-5 rounded bg-chart-4" />
            AI base case
          </span>
        )}
        {scenarios && (
          <>
            <span className="flex items-center gap-2">
              <span className="h-0.5 w-5 rounded border-t-2 border-dashed border-success" />
              Higher alternative
            </span>
            <span className="flex items-center gap-2">
              <span className="h-0.5 w-5 rounded border-t-2 border-dashed border-error" />
              Lower alternative
            </span>
          </>
        )}
      </div>
      <div className="h-[360px] w-full">
        <svg
          viewBox="0 0 1000 450"
          preserveAspectRatio="none"
          className="h-full w-full"
          role="img"
          aria-label={`${stock.company_name} historical prices${estimate ? ' and 30-day AI estimate' : ''}`}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const svgX = ((event.clientX - bounds.left) / bounds.width) * 1000;
            const svgY = ((event.clientY - bounds.top) / bounds.height) * 450;
            const nearestIndex = chartData.reduce((nearest, point, index) =>
              Math.abs(x(point.time) - svgX) < Math.abs(x(chartData[nearest].time) - svgX)
                ? index
                : nearest, 0);
            setHoveredIndex(nearestIndex);
            const clampedY = Math.max(plot.top, Math.min(plot.bottom, svgY));
            setHoveredPrice(maximum - ((clampedY - plot.top) / (plot.bottom - plot.top)) * priceRange);
          }}
          onPointerLeave={() => {
            setHoveredIndex(null);
            setHoveredPrice(null);
          }}
        >
          <defs>
            <linearGradient id={`${gradientId}-actual-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={actualColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={actualColor} stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id={`${gradientId}-estimate-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="hsl(var(--chart-4))" stopOpacity="0.28" />
              <stop offset="100%" stopColor="hsl(var(--chart-4))" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {yTicks.map((tick, index) => {
            const tickY = plot.top + ((plot.bottom - plot.top) * index) / (yTicks.length - 1);
            return (
              <g key={index}>
                <line
                  x1={plot.left}
                  x2={plot.right}
                  y1={tickY}
                  y2={tickY}
                  stroke="hsl(var(--border) / 0.45)"
                />
                <text
                  x={plot.left - 10}
                  y={tickY + 4}
                  textAnchor="end"
                  fill="hsl(var(--muted-foreground))"
                  fontSize="12"
                >
                  {formatPrice(tick, stock.currency)}
                </text>
              </g>
            );
          })}
          {xTicks.map((tick, index) => (
            <text
              key={index}
              x={x(tick)}
              y={plot.bottom + 32}
              textAnchor={index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}
              fill="hsl(var(--muted-foreground))"
              fontSize="12"
            >
              {formatDate(tick)}
            </text>
          ))}
          {estimate && (
            <line
              x1={x(stock.chart_data[stock.chart_data.length - 1]?.time * 1000)}
              x2={x(stock.chart_data[stock.chart_data.length - 1]?.time * 1000)}
              y1={plot.top}
              y2={plot.bottom}
              stroke="hsl(var(--border))"
              strokeDasharray="4 4"
            />
          )}
          {actualAreaPath && (
            <path d={actualAreaPath} fill={`url(#${gradientId}-actual-fill)`} />
          )}
          {estimateAreaPath && (
            <path d={estimateAreaPath} fill={`url(#${gradientId}-estimate-fill)`} />
          )}
          {actualPath && (
            <path
              d={actualPath}
              fill="none"
              stroke={actualColor}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {chartData.map((point) => point.actualPrice !== null && (
            <circle
              key={`actual-${point.time}`}
              cx={x(point.time)}
              cy={y(point.actualPrice)}
              r="2.5"
              fill={actualColor}
            >
              <title>{`${formatDate(point.time)} actual price: ${formatPrice(point.actualPrice, stock.currency)}`}</title>
            </circle>
          ))}
          {estimatePath && (
            <path
              d={estimatePath}
              fill="none"
              stroke="hsl(var(--chart-4))"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {optimisticPath && (
            <path
              d={optimisticPath}
              fill="none"
              stroke="hsl(var(--success))"
              strokeWidth="2"
              strokeDasharray="7 5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {pessimisticPath && (
            <path
              d={pessimisticPath}
              fill="none"
              stroke="hsl(var(--error))"
              strokeWidth="2"
              strokeDasharray="7 5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {estimate && chartData.map((point) => point.estimatePrice !== null && (
            <circle
              key={`estimate-${point.time}`}
              cx={x(point.time)}
              cy={y(point.estimatePrice)}
              r="2.5"
              fill="hsl(var(--chart-4))"
            >
              <title>{`${formatDate(point.time)} AI estimate: ${formatPrice(point.estimatePrice, stock.currency)}`}</title>
            </circle>
          ))}
          {hoveredPoint && (
            <>
              {hoveredPrice !== null && (
                <>
                  <line
                    x1={plot.left}
                    x2={plot.right}
                    y1={y(hoveredPrice)}
                    y2={y(hoveredPrice)}
                    stroke="hsl(var(--muted-foreground))"
                    strokeDasharray="4 4"
                    pointerEvents="none"
                  />
                  <rect
                    x="0"
                    y={y(hoveredPrice) - 12}
                    width={plot.left - 10}
                    height="24"
                    rx="4"
                    fill="hsl(var(--card))"
                    stroke="hsl(var(--border))"
                    pointerEvents="none"
                  />
                  <text
                    x={plot.left - 16}
                    y={y(hoveredPrice) + 4}
                    textAnchor="end"
                    fill="hsl(var(--foreground))"
                    fontSize="12"
                    fontWeight="600"
                    pointerEvents="none"
                  >
                    {formatPrice(hoveredPrice, stock.currency)}
                  </text>
                </>
              )}
              <line
                x1={x(hoveredPoint.time)}
                x2={x(hoveredPoint.time)}
                y1={plot.top}
                y2={plot.bottom}
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="4 4"
                pointerEvents="none"
              />
              <circle
                cx={x(hoveredPoint.time)}
                cy={y(hoveredPoint.actualPrice ?? hoveredPoint.estimatePrice ?? minimum)}
                r="5"
                fill={hoveredPoint.actualPrice !== null ? actualColor : 'hsl(var(--chart-4))'}
                stroke="hsl(var(--background))"
                strokeWidth="2"
                pointerEvents="none"
              />
              <g pointerEvents="none">
                <rect
                  x={x(hoveredPoint.time) > 520 ? x(hoveredPoint.time) - 244 : x(hoveredPoint.time) + 12}
                  y={plot.top + 8}
                  width="232"
                  height={hoveredPoint.actualMarketData ? 184 : scenarios ? 126 : 76}
                  rx="8"
                  fill="hsl(var(--card))"
                  stroke="hsl(var(--border))"
                />
                <text
                  x={x(hoveredPoint.time) > 520 ? x(hoveredPoint.time) - 228 : x(hoveredPoint.time) + 28}
                  y={plot.top + 30}
                  fill="hsl(var(--foreground))"
                  fontSize="12"
                  fontWeight="600"
                >
                  {formatDate(hoveredPoint.time)}
                </text>
                {hoveredPoint.actualMarketData ? (
                  <>
                    {[
                      ['Close', hoveredPoint.actualMarketData.close],
                      ['Open', hoveredPoint.actualMarketData.open],
                      ['High', hoveredPoint.actualMarketData.high],
                      ['Low', hoveredPoint.actualMarketData.low],
                    ].map(([label, value], index) => (
                      <text
                        key={label}
                        x={x(hoveredPoint.time) > 520 ? x(hoveredPoint.time) - 228 : x(hoveredPoint.time) + 28}
                        y={plot.top + 52 + index * 20}
                        fill="hsl(var(--muted-foreground))"
                        fontSize="11"
                      >
                        {label}: {formatPrice(Number(value), stock.currency)}
                      </text>
                    ))}
                    <text
                      x={x(hoveredPoint.time) > 520 ? x(hoveredPoint.time) - 228 : x(hoveredPoint.time) + 28}
                      y={plot.top + 132}
                      fill="hsl(var(--muted-foreground))"
                      fontSize="11"
                    >
                      Volume: {formatVolume(hoveredPoint.actualMarketData.volume)}
                    </text>
                    <text
                      x={x(hoveredPoint.time) > 520 ? x(hoveredPoint.time) - 228 : x(hoveredPoint.time) + 28}
                      y={plot.top + 156}
                      fill="hsl(var(--muted-foreground))"
                      fontSize="11"
                    >
                      Cursor price: {formatPrice(hoveredPrice ?? 0, stock.currency)}
                    </text>
                  </>
                ) : (
                  <>
                    {[
                      ['AI base case', hoveredPoint.estimatePrice],
                      ['Higher alternative', hoveredPoint.optimisticPrice],
                      ['Lower alternative', hoveredPoint.pessimisticPrice],
                    ].filter(([, value]) => typeof value === 'number').map(([label, value], index) => (
                      <text
                        key={label}
                        x={x(hoveredPoint.time) > 520 ? x(hoveredPoint.time) - 228 : x(hoveredPoint.time) + 28}
                        y={plot.top + 50 + index * 22}
                        fill="hsl(var(--muted-foreground))"
                        fontSize="11"
                      >
                        {label}: {formatPrice(Number(value), stock.currency)}
                      </text>
                    ))}
                  </>
                )}
              </g>
            </>
          )}
        </svg>
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  valueClassName,
  icon,
  detail,
}: {
  label: string;
  value: string;
  valueClassName?: string;
  icon?: import('react').ReactNode;
  detail?: string;
}) {
  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 flex items-center gap-2 text-lg font-semibold ${valueClassName ?? ''}`}>
        {icon}
        {value}
      </p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

function ScenarioCard({
  title,
  description,
  value,
  startPrice,
  currency,
  tone,
}: {
  title: string;
  description: string;
  value: number;
  startPrice: number;
  currency: string;
  tone: 'blue' | 'green' | 'red';
}) {
  const toneClass = tone === 'green'
    ? 'border-success/30 bg-success/5'
    : tone === 'red'
      ? 'border-error/30 bg-error/5'
      : 'border-chart-4/30 bg-chart-4/5';
  const delta = ((value / startPrice) - 1) * 100;

  return (
    <div className={`rounded-xl border p-4 ${toneClass}`}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-2 text-xl font-bold tabular-nums">{formatPrice(value, currency)}</p>
      <p className={`mt-1 text-sm font-medium ${delta >= 0 ? 'text-success' : 'text-error'}`}>
        {delta >= 0 ? '+' : ''}{delta.toFixed(2)}% over 30 days
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{description}</p>
    </div>
  );
}

export default function EstimatorPage({ symbol }: { symbol: string }) {
  return <EstimatorContent symbol={symbol} />;
}
