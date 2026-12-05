'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  TrendingUp, TrendingDown, ArrowRight, Loader2, AlertCircle,
  Newspaper, CalendarDays, User as UserIcon, ExternalLink,
  Sparkles,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import Link from 'next/link';
import type { StockData } from '@/lib/supabase-client';
import { cn } from '@/lib/utils';
import { useJargon } from '@/components/jargon-provider';
import { usePaperTrading } from '@/components/paper-trading-provider';

type TimeRange = '1d' | '5d' | '1mo' | '3mo' | '6mo' | '1y' | '2y' | '5y' | '10y';

const TIME_RANGES: { key: TimeRange; label: string }[] = [
  { key: '1d', label: '1D' },
  { key: '5d', label: '5D' },
  { key: '1mo', label: '1M' },
  { key: '3mo', label: '3M' },
  { key: '6mo', label: '6M' },
  { key: '1y', label: '1Y' },
  { key: '2y', label: '2Y' },
  { key: '5y', label: '5Y' },
  { key: '10y', label: '10Y' },
];

interface StockDetailModalProps {
  symbol: string | null;
  note: string;
  onSaveNote: (symbol: string, note: string) => Promise<void>;
  onClose: () => void;
}

function formatLargeNumber(value: number | null, currency: string = 'USD'): string {
  if (value === null || value === undefined) return '—';
  const symbol = currencySymbol(currency);
  if (value >= 1e12) return `${symbol}${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `${symbol}${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${symbol}${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${symbol}${(value / 1e3).toFixed(2)}K`;
  return `${symbol}${value.toFixed(2)}`;
}

function formatVolume(value: number | null): string {
  if (value === null || value === undefined) return '—';
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return value.toString();
}

function currencySymbol(currency: string): string {
  const map: Record<string, string> = {
    USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥',
    CAD: 'C$', AUD: 'A$', CHF: 'Fr', INR: '₹', KRW: '₩',
    BTC: '₿', ETH: 'Ξ', USDC: '$', USDT: '$',
  };
  return map[currency] || '$';
}

function formatPrice(value: number | null, currency: string = 'USD'): string {
  if (value === null || value === undefined) return '—';
  const sym = currencySymbol(currency);
  const decimals = value >= 100 ? 2 : value >= 1 ? 2 : 6;
  return `${sym}${value.toFixed(decimals)}`;
}

function formatRelativeTime(isoDate: string): string {
  try {
    const date = new Date(isoDate);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d ago`;
    return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear().toString().slice(-2)}`;
  } catch {
    return isoDate?.slice(0, 10) ?? '—';
  }
}

export function StockDetailModal({ symbol, note, onSaveNote, onClose }: StockDetailModalProps) {
  const { enabled: jargonEnabled, translate } = useJargon();
  const { cash, holdings, buy, sell } = usePaperTrading();
  const [data, setData] = useState<StockData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<TimeRange>('3mo');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [noteText, setNoteText] = useState(note);
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteSaved, setNoteSaved] = useState(false);
  const [paperQuantity, setPaperQuantity] = useState('1');
  const [paperTradeMessage, setPaperTradeMessage] = useState<string | null>(null);
  const [paperTradeError, setPaperTradeError] = useState(false);

  useEffect(() => {
    setNoteText(note);
    setNoteError(null);
  }, [note, symbol]);

  useEffect(() => {
    setNoteSaved(false);
    setPaperQuantity('1');
    setPaperTradeMessage(null);
  }, [symbol]);

  const fetchData = useCallback(async (sym: string, rng: TimeRange = '3mo') => {
    setLoading(true);
    setError(null);

    try {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const response = await fetch(
        `${supabaseUrl}/functions/v1/stock-data?symbol=${encodeURIComponent(sym)}&range=${rng}`,
        {
          headers: {
            Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
          },
        }
      );

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Could not fetch data for ${sym}.`);
      }

      const result: StockData = await response.json();
      if (!result || typeof result.price !== 'number') {
        throw new Error(`Could not fetch data for ${sym}.`);
      }
      setData(result);
      setUpdatedAt(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stock data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (symbol) {
      setData(null);
      setRange('3mo');
      fetchData(symbol, '3mo');
    }
  }, [symbol, fetchData]);

  const handleRangeChange = (newRange: TimeRange) => {
    setRange(newRange);
    if (symbol) {
      fetchData(symbol, newRange);
    }
  };

  const isOpen = symbol !== null;
  const isPositive = data ? data.change_percent >= 0 : true;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="scrollbar-refined max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto overscroll-contain border-border/50 bg-card/95 backdrop-blur-xl">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" onClick={() => symbol && fetchData(symbol)}>
              Try again
            </Button>
          </div>
        ) : data ? (
          <>
            <DialogHeader>
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    'flex h-12 w-12 items-center justify-center rounded-xl text-base font-bold',
                    isPositive
                      ? 'bg-success/10 text-success ring-1 ring-success/20'
                      : 'bg-error/10 text-error ring-1 ring-error/20'
                  )}
                >
                  {data.symbol.slice(0, 2)}
                </div>
                <div className="flex-1">
                  <DialogTitle className="text-xl font-bold tracking-tight">
                    {data.symbol}
                  </DialogTitle>
                  <p className="truncate text-sm text-muted-foreground">{data.company_name}</p>
                  {updatedAt && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Retrieved {updatedAt.toLocaleTimeString()} · prices may be delayed by the provider
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold tabular-nums">
                    {formatPrice(data.price, data.currency)}
                  </p>
                  <p
                    className={cn(
                      'flex items-center justify-end gap-0.5 text-sm font-medium tabular-nums',
                      isPositive ? 'text-success' : 'text-error'
                    )}
                  >
                    {isPositive ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                    {isPositive ? '+' : ''}
                    {data.change_amount.toFixed(data.price >= 1 ? 2 : 6)} ({isPositive ? '+' : ''}
                    {data.change_percent.toFixed(2)}%)
                  </p>
                </div>
              </div>
            </DialogHeader>

            {/* Time range selector */}
            <div className="mt-4 flex flex-wrap gap-1.5">
              {TIME_RANGES.map((t) => (
                <Button
                  key={t.key}
                  variant={range === t.key ? 'default' : 'ghost'}
                  size="sm"
                  className={cn(
                    'h-8 px-3 text-xs',
                    range !== t.key && 'bg-secondary/20 text-muted-foreground hover:text-foreground'
                  )}
                  onClick={() => handleRangeChange(t.key)}
                >
                  {t.label}
                </Button>
              ))}
            </div>

            {/* Large chart */}
            <div className="mt-2">
              <LargeChart data={data.chart_data} isPositive={isPositive} range={range} currency={data.currency} />
            </div>

            {/* Key stats grid */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatBox label="Prev Close" value={formatPrice(data.previous_close, data.currency)} />
              <StatBox
                label={range === '1d' ? 'Day Range' : `${range.toUpperCase()} Range`}
                value={data.day_high !== null && data.day_low !== null
                  ? `${formatPrice(data.day_low, data.currency)} - ${formatPrice(data.day_high, data.currency)}`
                  : '—'}
              />
              <StatBox label={translate('Volume')} value={formatVolume(data.volume)} />
              <StatBox label={translate('Market Cap')} value={formatLargeNumber(data.market_cap, data.currency)} />
              <StatBox label="52w High" value={formatPrice(data.fifty_two_week_high, data.currency)} />
              <StatBox label="52w Low" value={formatPrice(data.fifty_two_week_low, data.currency)} />
              <StatBox
                label="Signal"
                value={data.signal}
                valueClassName={data.signal === 'Bullish' ? 'text-success' : 'text-error'}
              />
              <StatBox label="Exchange" value={data.exchange || '—'} />
            </div>
            {jargonEnabled && (
              <div className="mt-3 rounded-lg border border-primary/15 bg-primary/5 p-3 text-xs text-muted-foreground">
                <p className="mb-1 font-medium text-foreground">Market words, made simpler</p>
                <p>{translate('Market Cap')}: how large the company is · {translate('P/E Ratio')}: share price compared with company earnings · {translate('Volume')}: how many units traded</p>
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              Daily change compares the latest price with the previous close. Bullish/Bearish summarizes price movement; it is not a recommendation.
            </p>

            <section className="mt-5 rounded-xl border border-primary/20 bg-primary/5 p-4">
              <div className="mb-3">
                <h3 className="text-sm font-semibold tracking-tight">Practice with paper trading</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Mock orders only. Available virtual cash: {formatPrice(cash, 'USD')}.
                </p>
              </div>
              {data.currency !== 'USD' ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Paper orders currently require a USD-denominated market quote. This asset is quoted in {data.currency}.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="min-w-32 flex-1 text-xs font-medium">
                      Mock shares
                      <input
                        type="number"
                        min="0.000001"
                        step="any"
                        inputMode="decimal"
                        value={paperQuantity}
                        onChange={(event) => {
                          setPaperQuantity(event.target.value);
                          setPaperTradeMessage(null);
                        }}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                      />
                    </label>
                    <Button
                      size="sm"
                      disabled={!paperQuantity || Number(paperQuantity) <= 0}
                      onClick={() => {
                        const result = buy(data.symbol, Number(paperQuantity), data.price);
                        setPaperTradeError(!result.success);
                        setPaperTradeMessage(result.success
                          ? `Bought ${paperQuantity} mock shares of ${data.symbol}.`
                          : result.error);
                      }}
                    >
                      Buy Mock Shares
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!paperQuantity || Number(paperQuantity) <= 0 || !holdings[data.symbol]}
                      onClick={() => {
                        const result = sell(data.symbol, Number(paperQuantity), data.price);
                        setPaperTradeError(!result.success);
                        setPaperTradeMessage(result.success
                          ? `Sold ${paperQuantity} mock shares of ${data.symbol}.`
                          : result.error);
                      }}
                    >
                      Sell Mock Shares
                    </Button>
                  </div>
                  {holdings[data.symbol] && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      You hold {holdings[data.symbol].quantity.toLocaleString(undefined, { maximumFractionDigits: 6 })} mock shares.
                    </p>
                  )}
                  {paperTradeMessage && (
                    <p role={paperTradeError ? 'alert' : 'status'} className={cn(
                      'mt-2 text-xs',
                      paperTradeError ? 'text-destructive' : 'text-success'
                    )}>
                      {paperTradeMessage}
                    </p>
                  )}
                </>
              )}
              <Link href="/sandbox" onClick={onClose} className="mt-3 inline-block text-xs font-medium text-primary hover:underline">
                View paper portfolio
              </Link>
            </section>

            <section className="mt-5 rounded-xl border border-border/40 bg-secondary/10 p-4">
              <label htmlFor="asset-note" className="mb-2 block text-sm font-semibold">My note</label>
              <Textarea
                id="asset-note"
                value={noteText}
                onChange={(event) => {
                  setNoteText(event.target.value);
                  setNoteSaved(false);
                }}
                maxLength={280}
                placeholder="A short reminder for this asset…"
                className="min-h-20 resize-y"
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  {noteError || (noteSaved ? 'Note saved.' : `${noteText.length}/280`)}
                </span>
                <Button
                  size="sm"
                  disabled={savingNote || noteText.trim() === note.trim()}
                  onClick={async () => {
                    if (!symbol) return;
                    setSavingNote(true);
                    setNoteError(null);
                    try {
                      await onSaveNote(symbol, noteText);
                      setNoteSaved(true);
                    } catch (saveError) {
                      setNoteError(saveError instanceof Error ? saveError.message : 'Could not save this note.');
                    } finally {
                      setSavingNote(false);
                    }
                  }}
                >
                  {savingNote ? 'Saving…' : 'Save note'}
                </Button>
              </div>
            </section>

            <div className="mt-6 rounded-xl border border-border/40 bg-secondary/10 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">30-day AI Estimator</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    View the market trend and an AI-generated 30-day price estimate.
                  </p>
                </div>
                <Button
                  className="gap-2"
                  onClick={() => {
                    window.open(`/estimator/${encodeURIComponent(data.symbol)}`, '_blank', 'noopener,noreferrer');
                  }}
                >
                  <Sparkles className="h-4 w-4" />
                  Estimate with AI
                </Button>
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">
                Estimate only. Results are not guaranteed. For educational purposes, not financial advice.
              </p>
            </div>

            {/* News section */}
            <div className="mt-6">
              <div className="mb-3 flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold tracking-tight">Latest News</h3>
              </div>
              <p className="mb-3 text-xs text-muted-foreground">
                Headlines provide context, but do not prove why a price moved or predict what happens next.
              </p>
              {data.news && data.news.length > 0 ? (
                <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                  {data.news.map((article) => (
                    <a
                      key={article.id}
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex gap-3 rounded-lg border border-border/40 bg-secondary/15 p-3 transition-all hover:border-primary/30 hover:bg-secondary/30"
                    >
                      {article.image_url ? (
                        <div className="h-16 w-20 shrink-0 overflow-hidden rounded-md border border-border/40 bg-secondary/50">
                          <img
                            src={article.image_url}
                            alt=""
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            loading="lazy"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        </div>
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-semibold leading-snug group-hover:text-primary">
                          {article.headline}
                        </p>
                        {article.summary ? (
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {article.summary}
                          </p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                          <span className="flex items-center gap-1 font-medium text-foreground/70">
                            {article.source}
                          </span>
                          {article.author ? (
                            <span className="flex items-center gap-1">
                              <UserIcon className="h-3 w-3" />
                              {article.author}
                            </span>
                          ) : null}
                          <span className="flex items-center gap-1">
                            <CalendarDays className="h-3 w-3" />
                            {formatRelativeTime(article.published_at)}
                          </span>
                          <ExternalLink className="ml-auto h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border/30 bg-secondary/10 py-8 text-center">
                  <Newspaper className="h-6 w-6 text-muted-foreground/40" />
                  <p className="text-xs text-muted-foreground">
                    No recent news for this asset
                  </p>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <Link href={`/assistant?stock=${data.symbol}`}>
                <Button className="gap-1.5">
                  Analyze with AI Coach
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </>
        ) : (
          <div className="py-20" />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StatBox({ label, value, valueClassName }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div className="rounded-lg border border-border/40 bg-secondary/20 px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('mt-0.5 truncate text-sm font-semibold tabular-nums', valueClassName)}>{value}</p>
    </div>
  );
}

function formatXLabel(time: number, range: TimeRange): string {
  const d = new Date(time * 1000);
  switch (range) {
    case '1d': {
      const h = d.getHours();
      const m = d.getMinutes().toString().padStart(2, '0');
      return `${h}:${m}`;
    }
    case '5d': {
      return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${d.getMinutes().toString().padStart(2, '0')}`;
    }
    case '1mo':
    case '3mo':
    case '6mo':
    case '1y':
      return `${d.getMonth() + 1}/${d.getDate()}`;
    case '2y':
    case '5y':
    case '10y':
      return `${d.getMonth() + 1}/${d.getFullYear().toString().slice(-2)}`;
    default:
      return `${d.getMonth() + 1}/${d.getDate()}`;
  }
}

function LargeChart({
  data,
  isPositive,
  range,
  currency = 'USD',
}: {
  data: StockData['chart_data'];
  isPositive: boolean;
  range: TimeRange;
  currency?: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredY, setHoveredY] = useState<number | null>(null);
  const { translate } = useJargon();

  if (!data || data.length < 2) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-border/40 bg-secondary/10 text-sm text-muted-foreground">
        No chart data available
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padding = { top: 16, right: 8, bottom: 28, left: 52 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const prices = data.map((d) => d.close);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const priceRange = max - min || 1;
  const padded = priceRange * 0.1;
  const yMin = min - padded;
  const yMax = max + padded;
  const yRange = yMax - yMin;
  const sym = currencySymbol(currency);

  const points = data.map((d, i) => {
    const x = padding.left + (i / (data.length - 1)) * chartW;
    const y = padding.top + (1 - (d.close - yMin) / yRange) * chartH;
    return { x, y, ...d };
  });
  const hoveredPoint = hoveredIndex === null ? null : points[hoveredIndex];

  const linePath = `M ${points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' L ')}`;
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(2)},${padding.top + chartH} L ${padding.left},${padding.top + chartH} Z`;
  const color = isPositive ? 'hsl(158 64% 42%)' : 'hsl(0 72% 51%)';
  const gradientId = `detail-chart-${isPositive ? 'up' : 'down'}-${range}`;

  const yTicks = 4;
  const yLabels: { value: number; y: number }[] = [];
  for (let i = 0; i <= yTicks; i++) {
    const value = yMax - (i / yTicks) * yRange;
    const y = padding.top + (i / yTicks) * chartH;
    yLabels.push({ value, y });
  }

  const xLabelCount = Math.min(5, data.length);
  const xLabels: { label: string; x: number }[] = [];
  for (let i = 0; i < xLabelCount; i++) {
    const idx = Math.floor((i / (xLabelCount - 1)) * (data.length - 1));
    const d = data[idx];
    const label = formatXLabel(d.time, range);
    xLabels.push({ label, x: padding.left + (idx / (data.length - 1)) * chartW });
  }

  const yDecimals = min >= 100 ? 0 : min >= 1 ? 2 : 4;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full touch-none"
      preserveAspectRatio="none"
      onPointerMove={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const svgX = ((event.clientX - bounds.left) / bounds.width) * width;
        const svgY = ((event.clientY - bounds.top) / bounds.height) * height;
        const nearestIndex = points.reduce((nearest, point, index) =>
          Math.abs(point.x - svgX) < Math.abs(points[nearest].x - svgX) ? index : nearest, 0);
        setHoveredIndex(nearestIndex);
        setHoveredY(Math.max(padding.top, Math.min(padding.top + chartH, svgY)));
      }}
      onPointerLeave={() => {
        setHoveredIndex(null);
        setHoveredY(null);
      }}
      role="img"
      aria-label="Interactive stock price chart. Move the pointer to inspect prices."
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.3} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>

      {/* Y-axis grid lines */}
      {yLabels.map((tick, i) => (
        <g key={`y-${i}`}>
          <line
            x1={padding.left}
            y1={tick.y}
            x2={width - padding.right}
            y2={tick.y}
            stroke="hsl(var(--border) / 0.3)"
            strokeWidth={1}
          />
          <text
            x={padding.left - 8}
            y={tick.y + 4}
            textAnchor="end"
            fontSize={11}
            fill="hsl(var(--muted-foreground))"
            className="tabular-nums"
          >
            {sym}{tick.value.toFixed(yDecimals)}
          </text>
        </g>
      ))}

      {/* X-axis labels */}
      {xLabels.map((tick, i) => (
        <text
          key={`x-${i}`}
          x={tick.x}
          y={height - 8}
          textAnchor="middle"
          fontSize={11}
          fill="hsl(var(--muted-foreground))"
        >
          {tick.label}
        </text>
      ))}

      {/* Area fill */}
      <path d={areaPath} fill={`url(#${gradientId})`} />

      {/* Line */}
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {hoveredPoint && (
        <g pointerEvents="none">
          <line
            x1={hoveredPoint.x}
            x2={hoveredPoint.x}
            y1={padding.top}
            y2={padding.top + chartH}
            stroke="hsl(var(--muted-foreground))"
            strokeDasharray="4 4"
          />
          <circle
            cx={hoveredPoint.x}
            cy={hoveredPoint.y}
            r={5}
            fill={color}
            stroke="hsl(var(--background))"
            strokeWidth={2}
          />
          {hoveredY !== null && (
            <>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={hoveredY}
                y2={hoveredY}
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="4 4"
              />
              <rect
                x={0}
                y={hoveredY - 10}
                width={padding.left - 3}
                height={20}
                rx={4}
                fill="hsl(var(--card))"
                stroke="hsl(var(--border))"
              />
              <text
                x={padding.left - 6}
                y={hoveredY + 3}
                textAnchor="end"
                fill="hsl(var(--foreground))"
                fontSize={9}
                fontWeight={600}
              >
                {formatPrice(yMax - ((hoveredY - padding.top) / chartH) * yRange, currency)}
              </text>
            </>
          )}
          <rect
            x={hoveredPoint.x > width / 2 ? hoveredPoint.x - 194 : hoveredPoint.x + 10}
            y={padding.top + 6}
            width={184}
            height={126}
            rx={7}
            fill="hsl(var(--card))"
            stroke="hsl(var(--border))"
          />
          <text
            x={hoveredPoint.x > width / 2 ? hoveredPoint.x - 182 : hoveredPoint.x + 22}
            y={padding.top + 26}
            fill="hsl(var(--foreground))"
            fontSize={11}
            fontWeight={600}
          >
            {formatXLabel(hoveredPoint.time, range)}
          </text>
          {[
            ['Close', hoveredPoint.close],
            ['Open', hoveredPoint.open],
            ['High', hoveredPoint.high],
            ['Low', hoveredPoint.low],
            [translate('Volume'), formatVolume(hoveredPoint.volume)],
          ].map(([label, value], index) => (
            <text
              key={label}
              x={hoveredPoint.x > width / 2 ? hoveredPoint.x - 182 : hoveredPoint.x + 22}
              y={padding.top + 46 + index * 16}
              fill="hsl(var(--muted-foreground))"
              fontSize={10}
            >
              {label}: {typeof value === 'number' ? formatPrice(value, currency) : value}
            </text>
          ))}
        </g>
      )}

      {/* Last point dot */}
      {points.length > 0 && (
        <circle
          cx={points[points.length - 1].x}
          cy={points[points.length - 1].y}
          r={3.5}
          fill={color}
          stroke="hsl(var(--background))"
          strokeWidth={1.5}
        />
      )}
    </svg>
  );
}
