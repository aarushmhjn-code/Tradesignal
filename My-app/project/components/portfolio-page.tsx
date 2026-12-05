'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, FileSpreadsheet, Loader2, Trash2, Upload } from 'lucide-react';
import { AuthGuard } from '@/components/auth-guard';
import { Button } from '@/components/ui/button';
import { FeatureUpgradeDialog } from '@/components/feature-upgrade-dialog';
import { PortfolioImportInfo } from '@/components/portfolio-import-info';
import { useAuth } from '@/components/auth-provider';
import { useTier } from '@/hooks/use-tier';
import { hasMinimumTier } from '@/lib/feature-access';
import { parsePortfolioImport, summarizePortfolio, type PortfolioTransaction, type TransactionInput } from '@/lib/portfolio';
import { supabase, type StockData } from '@/lib/supabase-client';
import type { Tier } from '@/lib/tiers';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY'] as const;
type PortfolioCurrency = (typeof CURRENCIES)[number];

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

function PortfolioContent() {
  const { user } = useAuth();
  const { tier, loading: tierLoading } = useTier();
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeFeature, setUpgradeFeature] = useState('Portfolio imports');
  const [requiredTier, setRequiredTier] = useState<Tier>('pro');
  const [currency, setCurrency] = useState<PortfolioCurrency>('USD');
  const [quotes, setQuotes] = useState<Record<string, StockData>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [rates, setRates] = useState<Record<string, number>>({ USD: 1 });
  const [ratesLoading, setRatesLoading] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const canImport = hasMinimumTier(tier, 'pro');
  const canConvert = hasMinimumTier(tier, 'expert');
  const portfolioMetrics = useMemo(() => summarizePortfolio(transactions), [transactions]);
  const holdings = portfolioMetrics.current_holdings;

  const loadTransactions = useCallback(async () => {
    if (!user) {
      setTransactions([]);
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await supabase
      .from('portfolio_transactions')
      .select('id,user_id,symbol,side,quantity,unit_price,currency,traded_at,created_at')
      .eq('user_id', user.id)
      .order('traded_at', { ascending: false });
    if (queryError) {
      console.error('Could not load portfolio transactions:', queryError);
      setError('Could not load your portfolio transactions. Please try again.');
      setLoading(false);
      return;
    }
    setTransactions((data || []) as PortfolioTransaction[]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    if (!tierLoading && !canImport) setUpgradeOpen(true);
  }, [canImport, tierLoading]);

  useEffect(() => {
    if (tier !== 'expert') {
      setCurrency('USD');
      return;
    }
    const saved = localStorage.getItem('tradesignal-portfolio-currency');
    if (CURRENCIES.includes(saved as PortfolioCurrency)) setCurrency(saved as PortfolioCurrency);
  }, [tier]);

  useEffect(() => {
    if (!holdings.length || !user) {
      setQuotes({});
      setQuotesLoading(false);
      setQuoteError(null);
      return;
    }
    let active = true;
    const loadQuotes = async () => {
      setQuotesLoading(true);
      setQuoteError(null);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
        const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
        const results = await Promise.all(holdings.map(async ({ symbol }) => {
          try {
            const response = await fetch(
              `${publicUrl}/functions/v1/stock-data?symbol=${encodeURIComponent(symbol)}`,
              {
                headers: {
                  apikey: publishableKey,
                  ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
                },
              }
            );
            if (!response.ok) throw new Error(`Market data request failed for ${symbol}.`);
            const stock = await response.json() as StockData;
            if (!Number.isFinite(stock.price) || stock.price <= 0) throw new Error(`No current price for ${symbol}.`);
            return [symbol, stock] as const;
          } catch (quoteLoadError) {
            console.error(`Could not load portfolio quote for ${symbol}:`, quoteLoadError);
            return [symbol, null] as const;
          }
        }));
        if (!active) return;
        const loaded = Object.fromEntries(results.filter((result): result is readonly [string, StockData] => result[1] !== null));
        setQuotes(loaded);
        setQuoteError(results.some((result) => result[1] === null)
          ? 'Some current prices could not be loaded; those holdings are not included in the total.'
          : null);
        setQuotesLoading(false);
      } catch (quoteLoadError) {
        if (!active) return;
        console.error('Could not load portfolio market prices:', quoteLoadError);
        setQuotes({});
        setQuoteError('Current prices could not be loaded. Please refresh to try again.');
        setQuotesLoading(false);
      }
    };
    void loadQuotes();
    return () => { active = false; };
  }, [holdings, user]);

  const rateSymbols = useMemo(() => Array.from(new Set([
    currency,
    ...Object.values(quotes).map((quote) => quote.currency),
  ])).filter((code) => code !== 'USD' && /^[A-Z]{3}$/.test(code)).sort(), [currency, quotes]);

  useEffect(() => {
    if (!canConvert || rateSymbols.length === 0) {
      setRates({ USD: 1 });
      setRatesLoading(false);
      setRateError(null);
      return;
    }
    const controller = new AbortController();
    const loadRates = async () => {
      setRatesLoading(true);
      setRateError(null);
      setRates({ USD: 1 });
      try {
        const response = await fetch(
          `https://api.frankfurter.dev/v1/latest?base=USD&symbols=${encodeURIComponent(rateSymbols.join(','))}`,
          { signal: controller.signal }
        );
        if (!response.ok) throw new Error('Could not load current exchange rates.');
        const data = await response.json() as { rates?: Record<string, number>; date?: string };
        if (!data.rates || !rateSymbols.every((code) => Number.isFinite(data.rates?.[code]))) {
          throw new Error('The exchange-rate service returned incomplete data.');
        }
        setRates({ USD: 1, ...data.rates });
      } catch (rateLoadError) {
        if (controller.signal.aborted) return;
        console.error('Could not load portfolio exchange rates:', rateLoadError);
        setRateError('Currency conversion is unavailable. Showing native asset values.');
      } finally {
        if (!controller.signal.aborted) setRatesLoading(false);
      }
    };
    void loadRates();
    return () => controller.abort();
  }, [canConvert, rateSymbols]);

  const handleCurrencyChange = (nextCurrency: PortfolioCurrency) => {
    if (nextCurrency !== 'USD' && !canConvert) {
      setCurrency('USD');
      setUpgradeFeature('Multi-currency conversion');
      setRequiredTier('expert');
      setUpgradeOpen(true);
      return;
    }
    setCurrency(nextCurrency);
    localStorage.setItem('tradesignal-portfolio-currency', nextCurrency);
  };

  const importTransactions = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!canImport) {
      setUpgradeFeature('Portfolio imports');
      setRequiredTier('pro');
      setUpgradeOpen(true);
      return;
    }
    if (!user) {
      setError('Sign in to import portfolio transactions.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const parsed: TransactionInput[] = await parsePortfolioImport(file);
      const fileHashBuffer = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const fileHash = Array.from(new Uint8Array(fileHashBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const { data, error: importError } = await supabase.rpc('import_portfolio_transactions', {
        p_file_hash: fileHash,
        p_file_name: file.name,
        p_transactions: parsed,
      });
      if (importError) {
        console.error('Could not import portfolio transactions:', importError);
        throw new Error(importError.message.includes('plan')
          ? 'A Pro or Expert plan is required to import transactions.'
          : 'The transactions could not be saved. Check the file and try again.');
      }
      const result = data as { duplicate?: boolean; imported_count?: number } | null;
      if (!result || typeof result.duplicate !== 'boolean' || typeof result.imported_count !== 'number' ||
          !Number.isInteger(result.imported_count)) {
        throw new Error('The import completed without a valid confirmation. Refresh your portfolio before retrying.');
      }
      if (result.duplicate) {
        setNotice('This exact file was already imported; no transactions were added.');
      } else {
        await loadTransactions();
        setNotice(`Imported ${result.imported_count} transaction${result.imported_count === 1 ? '' : 's'} from ${file.name}.`);
      }
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Could not import this file.');
    } finally {
      setSaving(false);
    }
  };

  const deleteTransaction = async (transaction: PortfolioTransaction) => {
    const { error: deleteError } = await supabase
      .from('portfolio_transactions')
      .delete()
      .eq('id', transaction.id)
      .eq('user_id', user?.id);
    if (deleteError) {
      console.error('Could not delete portfolio transaction:', deleteError);
      setError('Could not remove this transaction.');
      return;
    }
    setTransactions((current) => current.filter((item) => item.id !== transaction.id));
  };

  const totalValue = holdings.reduce((total, holding) => {
    const quote = quotes[holding.symbol];
    if (!quote) return total;
    const sourceRate = rates[quote.currency];
    const targetRate = rates[currency];
    if (!sourceRate || !targetRate) return total;
    return total + holding.quantity * quote.price / sourceRate * targetRate;
  }, 0);
  const nativeTotals = holdings.reduce<Record<string, number>>((totals, holding) => {
    const quote = quotes[holding.symbol];
    if (quote) totals[quote.currency] = (totals[quote.currency] || 0) + holding.quantity * quote.price;
    return totals;
  }, {});
  const convertedTotalReady = canConvert && !ratesLoading && !rateError &&
    rateSymbols.every((code) => Number.isFinite(rates[code])) &&
    (holdings.length === 0 || !quotesLoading);

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Portfolio</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Import transactions to track your net holdings and their latest market value.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="portfolio-currency" className="text-sm text-muted-foreground">
            Display currency{!canConvert && ' (Expert)'}
          </label>
          <select
            id="portfolio-currency"
            value={currency}
            onChange={(event) => handleCurrencyChange(event.target.value as PortfolioCurrency)}
            className="h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label="Choose transaction CSV or Excel workbook"
            onChange={importTransactions}
          />
          <Button onClick={() => {
            if (canImport) inputRef.current?.click();
            else {
              setUpgradeFeature('Portfolio imports');
              setRequiredTier('pro');
              setUpgradeOpen(true);
            }
          }} disabled={saving || tierLoading}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            Import transactions
          </Button>
        </div>
      </div>

      {error && <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success">{notice}</p>}

      <section className="mb-6 rounded-xl border border-border/50 bg-card/40 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Estimated current portfolio value</p>
            <p className="mt-1 text-3xl font-bold tabular-nums">
              {holdings.length === 0
                ? '—'
                : canConvert
                  ? convertedTotalReady
                    ? money(totalValue, currency)
                    : '—'
                  : quotesLoading
                    ? '—'
                    : Object.entries(nativeTotals).map(([code, amount]) => money(amount, code)).join(' · ') || '—'}
              {(loading || quotesLoading || ratesLoading) && holdings.length > 0 && (
                <Loader2 className="ml-2 inline h-5 w-5 animate-spin text-muted-foreground" />
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {holdings.length} current holdings · {transactions.length} imported transactions
              {!canConvert && ' · values remain in each asset currency'}
            </p>
            {Object.keys(portfolioMetrics.total_investment).length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                Net invested (buys minus sales):{' '}
                {Object.entries(portfolioMetrics.total_investment)
                  .map(([code, amount]) => money(amount, code))
                  .join(' · ')}
              </p>
            )}
          </div>
          <Link href="/dividends" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            Dividend calendar <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        {quoteError && <p className="mt-3 text-xs text-warning">{quoteError}</p>}
        {rateError && <p className="mt-2 text-xs text-warning">{rateError}</p>}
        {currency !== 'USD' && <p className="mt-2 text-xs text-muted-foreground">FX rates are from Frankfurter and may be delayed.</p>}
      </section>

      <div className="mb-6 overflow-x-auto rounded-xl border border-border/50 bg-card/30">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="border-b border-border/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Holding</th>
              <th className="px-4 py-3 text-right">Net quantity</th>
              <th className="px-4 py-3 text-right">Latest price</th>
              <th className="px-4 py-3 text-right">{canConvert ? `Estimated value (${currency})` : 'Estimated value (native)'}</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((holding) => {
              const quote = quotes[holding.symbol];
              const sourceRate = quote ? rates[quote.currency] : undefined;
              const targetRate = rates[currency];
              const converted = canConvert && quote && sourceRate && targetRate
                ? holding.quantity * quote.price / sourceRate * targetRate
                : null;
              const nativeValue = quote ? holding.quantity * quote.price : null;
              return (
                <tr key={holding.symbol} className="border-b border-border/30 last:border-0">
                  <td className="px-4 py-3 font-semibold">{holding.symbol}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{holding.quantity.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {quote ? money(quote.price, quote.currency) : 'Unavailable'}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {!canConvert
                      ? nativeValue === null ? '—' : money(nativeValue, quote.currency)
                      : converted !== null
                        ? money(converted, currency)
                        : nativeValue === null ? '—' : `${money(nativeValue, quote.currency)} native`}
                  </td>
                </tr>
              );
            })}
            {!loading && holdings.length === 0 && (
              <tr><td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">
                No imported holdings yet. Upload a transaction file to get started.
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      <section className="rounded-xl border border-border/50 bg-card/30 p-5">
        <div className="mb-4 flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-primary" />
          <h2 className="font-semibold">Import transaction history</h2>
          <PortfolioImportInfo />
        </div>
        <p className="text-sm text-muted-foreground">
          Use a CSV or .xlsx file with columns <code>symbol</code>, <code>side</code> (buy or sell),
          {' '}<code>quantity</code>, <code>price</code>, <code>date</code> (YYYY-MM-DD), and optional
          {' '}<code>currency</code> (USD, EUR, GBP, or JPY).
        </p>
        <a
          className="mt-3 inline-block text-sm text-primary hover:underline"
          download="tradesignal-portfolio-template.csv"
          href="data:text/csv;charset=utf-8,symbol%2Cside%2Cquantity%2Cprice%2Cdate%2Ccurrency%0AAAPL%2Cbuy%2C10%2C150%2C2026-01-15%2CUSD"
        >
          Download sample CSV template
        </a>
        {loading ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading transactions</div>
        ) : transactions.length > 0 ? (
          <div className="mt-4 divide-y divide-border/40">
            {transactions.slice(0, 12).map((transaction) => (
              <div key={transaction.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span>
                  <span className="font-medium">{transaction.side.toUpperCase()} {transaction.symbol}</span>
                  <span className="ml-2 text-muted-foreground">{Number(transaction.quantity).toLocaleString()} @ {money(Number(transaction.unit_price), transaction.currency)}</span>
                </span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {transaction.traded_at}
                  <button
                    type="button"
                    aria-label={`Remove ${transaction.side} transaction for ${transaction.symbol}`}
                    className="rounded p-1 hover:text-destructive"
                    onClick={() => void deleteTransaction(transaction)}
                  ><Trash2 className="h-3.5 w-3.5" /></button>
                </span>
              </div>
            ))}
            {transactions.length > 12 && <p className="pt-3 text-xs text-muted-foreground">Showing the 12 most recent of {transactions.length} transactions.</p>}
          </div>
        ) : null}
      </section>

      <FeatureUpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        feature={upgradeFeature}
        requiredTier={requiredTier}
      />
    </div>
  );
}

export default function PortfolioPage() {
  return <AuthGuard><PortfolioContent /></AuthGuard>;
}
