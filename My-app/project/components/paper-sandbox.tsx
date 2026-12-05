'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDownToLine, ArrowUpFromLine, RefreshCw, Wallet } from 'lucide-react';
import { AuthGuard } from '@/components/auth-guard';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-provider';
import { usePaperTrading } from '@/components/paper-trading-provider';
import { PAPER_STARTING_CASH } from '@/lib/paper-trading';
import { supabase, type StockData } from '@/lib/supabase-client';
import { cn } from '@/lib/utils';

const dollars = (amount: number) => new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
}).format(amount);

function PaperSandboxContent() {
  const { user } = useAuth();
  const { cash, holdings, trades, ready, storageError } = usePaperTrading();
  const [quotes, setQuotes] = useState<Record<string, StockData>>({});
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const symbols = useMemo(() => Object.keys(holdings).sort(), [holdings]);
  const holdingsKey = symbols.map((symbol) => `${symbol}:${holdings[symbol].quantity}`).join('|');

  useEffect(() => {
    if (!ready || !user || symbols.length === 0) {
      setQuotes({});
      setQuoteError(null);
      setQuotesLoading(false);
      return;
    }

    let active = true;
    const loadQuotes = async () => {
      setQuotesLoading(true);
      setQuotes({});
      setQuoteError(null);
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        if (active) {
          setQuoteError('Your sign-in session could not be checked. Refresh and try again.');
          setQuotesLoading(false);
        }
        return;
      }
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
      const results = await Promise.all(symbols.map(async (symbol) => {
        try {
          const response = await fetch(
            `${supabaseUrl}/functions/v1/stock-data?symbol=${encodeURIComponent(symbol)}`,
            {
              headers: {
                apikey: publishableKey,
                ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
              },
            }
          );
          if (!response.ok) throw new Error(`Could not load a current price for ${symbol}.`);
          const quote = await response.json() as StockData;
          if (!Number.isFinite(quote.price) || quote.price <= 0 || quote.currency !== 'USD') {
            throw new Error(`${symbol} does not have a supported USD quote.`);
          }
          return { symbol, quote, error: null };
        } catch (error) {
          console.error(`Could not load paper-trading quote for ${symbol}:`, error);
          return {
            symbol,
            quote: null,
            error: error instanceof Error ? error.message : `Could not load ${symbol}.`,
          };
        }
      }));
      if (!active) return;
      setQuotes(Object.fromEntries(
        results.flatMap(({ symbol, quote }) => quote ? [[symbol, quote]] : [])
      ));
      const failures = results.flatMap(({ error }) => error ? [error] : []);
      setQuoteError(failures.length ? failures.join(' ') : null);
      setQuotesLoading(false);
    };

    void loadQuotes().catch((error: unknown) => {
      if (!active) return;
      console.error('Could not load paper-trading prices:', error);
      setQuoteError('Current prices could not be loaded. Please try again.');
      setQuotesLoading(false);
    });
    return () => { active = false; };
  }, [holdingsKey, ready, refreshKey, symbols, user]);

  const allQuotesLoaded = symbols.every((symbol) => !!quotes[symbol]);
  const totalAssetValue = symbols.reduce(
    (total, symbol) => total + (quotes[symbol]?.price ?? 0) * holdings[symbol].quantity,
    0
  );
  const totalPnl = allQuotesLoaded ? cash + totalAssetValue - PAPER_STARTING_CASH : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm text-primary">
            <Wallet className="h-4 w-4" /> Practice mode
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Paper Trading Sandbox</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Practice with a virtual $10,000 balance using current market quotes. No real orders or money are involved.
          </p>
        </div>
        <Button
          variant="outline"
          disabled={quotesLoading || symbols.length === 0}
          onClick={() => setRefreshKey((key) => key + 1)}
        >
          <RefreshCw className={cn('mr-2 h-4 w-4', quotesLoading && 'animate-spin')} />
          Refresh prices
        </Button>
      </div>

      {storageError && (
        <p role="alert" className="mb-4 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-muted-foreground">
          {storageError}
        </p>
      )}
      {quoteError && (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-muted-foreground">
          {quoteError}
        </p>
      )}

      <section aria-label="Paper portfolio summary" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Available cash" value={ready ? dollars(cash) : 'Loading…'} />
        <SummaryCard
          label="Total asset value"
          value={!ready ? 'Loading…' : allQuotesLoaded ? dollars(totalAssetValue) : 'Price unavailable'}
          detail={quotesLoading ? 'Updating market quotes…' : undefined}
        />
        <SummaryCard
          label="Total P&L"
          value={totalPnl === null ? 'Price unavailable' : `${totalPnl >= 0 ? '+' : ''}${dollars(totalPnl)}`}
          valueClassName={totalPnl === null ? undefined : totalPnl >= 0 ? 'text-success' : 'text-error'}
          detail="Compared with your starting $10,000"
        />
        <SummaryCard label="Starting balance" value={dollars(PAPER_STARTING_CASH)} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <section className="rounded-2xl border border-border/50 bg-card/40 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Mock holdings</h2>
              <p className="mt-1 text-xs text-muted-foreground">Values use the latest available USD quote.</p>
            </div>
            {quotesLoading && <span className="text-xs text-muted-foreground">Updating…</span>}
          </div>
          {symbols.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/60 p-6 text-center">
              <p className="text-sm text-muted-foreground">You have no mock holdings yet.</p>
              <Link href="/" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
                Open an asset and buy mock shares
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {symbols.map((symbol) => {
                const holding = holdings[symbol];
                const quote = quotes[symbol];
                const marketValue = quote ? quote.price * holding.quantity : null;
                const pnl = marketValue === null ? null : marketValue - holding.average_cost * holding.quantity;
                return (
                  <div key={symbol} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <Link href={`/estimator/${encodeURIComponent(symbol)}`} className="font-semibold hover:text-primary">
                        {quote?.company_name || symbol}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {symbol} · {holding.quantity.toLocaleString(undefined, { maximumFractionDigits: 6 })} shares
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium tabular-nums">{marketValue === null ? '—' : dollars(marketValue)}</p>
                      <p className={cn('text-xs tabular-nums', pnl === null ? 'text-muted-foreground' : pnl >= 0 ? 'text-success' : 'text-error')}>
                        {pnl === null ? 'P&L unavailable' : `${pnl >= 0 ? '+' : ''}${dollars(pnl)}`}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-border/50 bg-card/40 p-4 sm:p-5">
          <h2 className="mb-1 font-semibold">Trade history</h2>
          <p className="mb-4 text-xs text-muted-foreground">Your latest simulated orders.</p>
          {trades.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/60 p-6 text-center text-sm text-muted-foreground">
              Executed paper trades will appear here.
            </p>
          ) : (
            <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
              {trades.map((trade) => (
                <div key={trade.id} className="flex items-start gap-3 rounded-xl border border-border/40 bg-secondary/15 p-3">
                  <div className={cn('mt-0.5 rounded-lg p-2', trade.side === 'buy' ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning')}>
                    {trade.side === 'buy' ? <ArrowDownToLine className="h-4 w-4" /> : <ArrowUpFromLine className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {trade.side === 'buy' ? 'Bought' : 'Sold'} {trade.symbol}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {trade.quantity.toLocaleString(undefined, { maximumFractionDigits: 6 })} shares at {dollars(trade.price)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(trade.traded_at).toLocaleString()}
                    </p>
                  </div>
                  <p className="text-sm font-medium tabular-nums">{dollars(trade.total)}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
        Paper results are simulations. Quotes may be delayed or unavailable, and simulated performance does not predict
        real trading outcomes. No real orders are placed.
      </p>
    </main>
  );
}

function SummaryCard({
  label,
  value,
  detail,
  valueClassName,
}: {
  label: string;
  value: string;
  detail?: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('mt-2 text-xl font-semibold tabular-nums', valueClassName)}>{value}</p>
      {detail && <p className="mt-1 text-[11px] text-muted-foreground">{detail}</p>}
    </div>
  );
}

export default function PaperSandbox() {
  return (
    <AuthGuard>
      <PaperSandboxContent />
    </AuthGuard>
  );
}
