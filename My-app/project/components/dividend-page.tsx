'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { AuthGuard } from '@/components/auth-guard';
import { FeatureUpgradeDialog } from '@/components/feature-upgrade-dialog';
import { useAuth } from '@/components/auth-provider';
import { useTier } from '@/hooks/use-tier';
import { summarizePortfolio, type PortfolioTransaction } from '@/lib/portfolio';
import { supabase } from '@/lib/supabase-client';
import { hasMinimumTier } from '@/lib/feature-access';
import { Button } from '@/components/ui/button';
import {
  createProjection,
  type DividendSetting,
  type MarketQuote,
  type PayoutFrequency,
} from '@/lib/dividends';

type DividendFormValue = {
  annualDividend: string;
  currency: string;
  frequency: PayoutFrequency;
  growth: string;
};

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function DividendContent() {
  const { user } = useAuth();
  const { tier, loading: tierLoading } = useTier();
  const canUseFeature = hasMinimumTier(tier, 'expert');
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>([]);
  const [settings, setSettings] = useState<Record<string, DividendSetting>>({});
  const [forms, setForms] = useState<Record<string, DividendFormValue>>({});
  const [quotes, setQuotes] = useState<Record<string, MarketQuote>>({});
  const [loading, setLoading] = useState(true);
  const [savingSymbol, setSavingSymbol] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const portfolioMetrics = useMemo(
    () => summarizePortfolio(transactions, Object.keys(settings)),
    [transactions, settings]
  );
  const holdings = useMemo(
    () => portfolioMetrics.current_holdings.filter((holding) => holding.quantity > 0),
    [portfolioMetrics.current_holdings]
  );

  const loadPortfolio = useCallback(async () => {
    if (!user || !canUseFeature) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [transactionResult, settingResult] = await Promise.all([
      supabase
        .from('portfolio_transactions')
        .select('id,user_id,symbol,side,quantity,unit_price,currency,traded_at,created_at')
        .eq('user_id', user.id)
        .order('traded_at', { ascending: true }),
      supabase
        .from('portfolio_dividend_settings')
        .select('user_id,symbol,annual_dividend_per_share,currency,payout_frequency,dividend_growth_percent')
        .eq('user_id', user.id),
    ]);
    if (transactionResult.error || settingResult.error) {
      console.error('Could not load the dividend portfolio:', transactionResult.error || settingResult.error);
      setError('Could not load dividend settings or imported holdings. Please try again.');
      setLoading(false);
      return;
    }
    const nextTransactions = (transactionResult.data || []) as PortfolioTransaction[];
    const nextSettings = Object.fromEntries(
      ((settingResult.data || []) as DividendSetting[]).map((setting) => [setting.symbol, setting])
    );
    setTransactions(nextTransactions);
    setSettings(nextSettings);
    setForms(Object.fromEntries(
      summarizePortfolio(nextTransactions).current_holdings
        .filter((holding) => holding.quantity > 0)
        .map(({ symbol }) => {
          const setting = nextSettings[symbol];
          return [symbol, {
            annualDividend: setting?.annual_dividend_per_share.toString() || '0',
            currency: setting?.currency || 'USD',
            frequency: setting?.payout_frequency || 'quarterly',
            growth: setting?.dividend_growth_percent.toString() || '0',
          }];
        })
    ));
    setLoading(false);
  }, [canUseFeature, user]);

  useEffect(() => { void loadPortfolio(); }, [loadPortfolio]);

  useEffect(() => {
    if (!canUseFeature || holdings.length === 0 || !user) return;
    let active = true;
    const loadPrices = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const results = await Promise.all(holdings.map(async ({ symbol }) => {
        try {
          const response = await fetch(
            `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/stock-data?symbol=${encodeURIComponent(symbol)}`,
            {
              headers: {
                apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
                ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
              },
            }
          );
          if (!response.ok) throw new Error(`Could not load ${symbol} market price.`);
          const quote = await response.json() as MarketQuote;
          if (!Number.isFinite(quote.price) || quote.price <= 0) throw new Error(`No current price for ${symbol}.`);
          return [symbol, quote] as const;
        } catch (priceError) {
          console.error(`Could not load dividend price for ${symbol}:`, priceError);
          return [symbol, null] as const;
        }
      }));
      if (!active) return;
      const loadedQuotes = Object.fromEntries(results.filter((result): result is readonly [string, MarketQuote] => result[1] !== null));
      setQuotes(loadedQuotes);
      setForms((current) => {
        const next = { ...current };
        for (const [symbol, quote] of Object.entries(loadedQuotes)) {
          if (!settings[symbol] && next[symbol]) next[symbol] = { ...next[symbol], currency: quote.currency };
        }
        return next;
      });
      if (results.some((result) => result[1] === null)) {
        setError('Some current prices are unavailable; those assets are excluded from projections.');
      }
    };
    void loadPrices();
    return () => { active = false; };
  }, [canUseFeature, holdings, settings, user]);

  const saveSetting = async (symbol: string) => {
    if (!user) return;
    const form = forms[symbol];
    const annualDividend = Number(form?.annualDividend);
    const growth = Number(form?.growth);
    if (!Number.isFinite(annualDividend) || annualDividend < 0 ||
        !Number.isFinite(growth) || growth < -100 || growth > 100) {
      setError('Annual dividend per share must be zero or more. Annual dividend growth must be between -100% and 100%.');
      return;
    }
    setSavingSymbol(symbol);
    setError(null);
    const setting: DividendSetting = {
      user_id: user.id,
      symbol,
      annual_dividend_per_share: annualDividend,
      currency: form.currency,
      payout_frequency: form.frequency,
      dividend_growth_percent: growth,
    };
    const { error: saveError } = await supabase
      .from('portfolio_dividend_settings')
      .upsert(setting, { onConflict: 'user_id,symbol' });
    if (saveError) {
      console.error(`Could not save dividend settings for ${symbol}:`, saveError);
      setError('Could not save this dividend assumption. Check your Expert plan and try again.');
    } else {
      setSettings((current) => ({ ...current, [symbol]: setting }));
    }
    setSavingSymbol(null);
  };

  const projection = useMemo(
    () => createProjection(portfolioMetrics.dividend_shares, settings, quotes),
    [portfolioMetrics.dividend_shares, settings, quotes]
  );
  const projectionCurrencies = Array.from(new Set(
    Object.values(settings).map((setting) => setting.currency)
  )).sort();
  const maximumDividend = Math.max(
    ...projection.flatMap((year) => Object.values(year.dividends)),
    1
  );
  const currencyMismatch = holdings.some((holding) =>
    settings[holding.symbol] && quotes[holding.symbol] &&
    settings[holding.symbol].currency !== quotes[holding.symbol].currency
  );

  useEffect(() => {
    if (!tierLoading && !canUseFeature) setUpgradeOpen(true);
  }, [canUseFeature, tierLoading]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <Link href="/portfolio" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to portfolio
      </Link>
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">Dividend calendar ladder</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Project potential dividend payments from your imported holdings. Add annual dividends per share and payout frequency for each asset.
        </p>
      </div>

      {!tierLoading && !canUseFeature && (
        <section className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-5">
          <h2 className="font-semibold">Expert feature</h2>
          <p className="mt-1 text-sm text-muted-foreground">The multi-year dividend ladder is available on the Expert plan.</p>
          <Button className="mt-3" onClick={() => setUpgradeOpen(true)}>Unlock with Expert</Button>
        </section>
      )}

      {error && <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {loading && canUseFeature ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading holdings</div>
      ) : canUseFeature && holdings.length === 0 ? (
        <section className="rounded-xl border border-dashed border-border/50 p-8 text-center">
          <p className="text-sm text-muted-foreground">No imported holdings to project yet.</p>
          <Link href="/portfolio" className="mt-3 inline-block text-sm text-primary hover:underline">Import transaction history</Link>
        </section>
      ) : canUseFeature ? (
        <>
          <section className="mb-6 rounded-xl border border-border/50 bg-card/30 p-5">
            <h2 className="mb-4 font-semibold">Dividend inputs by holding</h2>
            <p className="mb-4 text-xs text-muted-foreground">
              Enter each asset’s annual dividend per share in the same currency as its latest market quote. Growth and reinvestment are assumptions, not guaranteed outcomes.
            </p>
            <div className="space-y-3">
              {holdings.map((holding) => {
                const form = forms[holding.symbol] || { annualDividend: '0', currency: 'USD', frequency: 'quarterly' as const, growth: '0' };
                return (
                  <div key={holding.symbol} className="grid gap-3 rounded-lg border border-border/40 p-3 sm:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] sm:items-end">
                    <div>
                      <p className="font-semibold">{holding.symbol}</p>
                      <p className="text-xs text-muted-foreground">
                        {holding.quantity.toLocaleString()} shares · {quotes[holding.symbol]?.currency || 'quote unavailable'}
                      </p>
                    </div>
                    <label className="text-xs text-muted-foreground">
                      Annual dividend / share
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={form.annualDividend}
                        onChange={(event) => setForms((current) => ({
                          ...current,
                          [holding.symbol]: { ...form, annualDividend: event.target.value },
                        }))}
                        className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
                      />
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Dividend currency
                      <select
                        value={form.currency}
                        onChange={(event) => setForms((current) => ({
                          ...current,
                          [holding.symbol]: { ...form, currency: event.target.value },
                        }))}
                        className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
                      >
                        {Array.from(new Set(['USD', 'EUR', 'GBP', 'JPY', quotes[holding.symbol]?.currency].filter(Boolean))).map((code) => (
                          <option key={code} value={code}>{code}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Payout frequency
                      <select
                        value={form.frequency}
                        onChange={(event) => setForms((current) => ({
                          ...current,
                          [holding.symbol]: { ...form, frequency: event.target.value as PayoutFrequency },
                        }))}
                        className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
                      >
                        <option value="monthly">Monthly</option>
                        <option value="quarterly">Quarterly</option>
                        <option value="semiannual">Twice a year</option>
                        <option value="annual">Once a year</option>
                      </select>
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Annual dividend growth %
                      <input
                        type="number"
                        min="-100"
                        max="100"
                        step="any"
                        value={form.growth}
                        onChange={(event) => setForms((current) => ({
                          ...current,
                          [holding.symbol]: { ...form, growth: event.target.value },
                        }))}
                        className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
                      />
                    </label>
                    <Button size="sm" variant="outline" disabled={savingSymbol === holding.symbol} onClick={() => void saveSetting(holding.symbol)}>
                      {savingSymbol === holding.symbol ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      <span className="ml-1">Save</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          </section>

          {currencyMismatch && (
            <p className="mb-4 text-sm text-warning">
              Some dividend inputs use a different currency than the latest quote. Update those inputs to the quote currency to include them in the projection.
            </p>
          )}
          <section className="mb-5 rounded-xl border border-border/50 bg-card/30 p-5">
            <h2 className="mb-5 font-semibold">Five-year payout ladder starting next month</h2>
            <div className="space-y-4">
              {projection.map((year) => (
                <div key={year.year} className="grid gap-3 rounded-lg border border-border/40 p-3 sm:grid-cols-[5rem_1fr] sm:items-start">
                  <span className="pt-1 text-sm font-semibold">{year.year}</span>
                  <div className="space-y-2">
                    {projectionCurrencies.map((code) => {
                      const payout = year.dividends[code] || 0;
                      return (
                        <div key={code} className="grid gap-1 sm:grid-cols-[5rem_1fr_11rem] sm:items-center">
                          <span className="text-xs text-muted-foreground">{code}</span>
                          <div
                            className="h-4 overflow-hidden rounded-full bg-secondary/60"
                            role="img"
                            aria-label={`${year.year}: projected ${code} dividends ${payout.toFixed(2)}`}
                          >
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${Math.max(0, Math.min(100, payout / maximumDividend * 100))}%` }}
                            />
                          </div>
                          <span className="text-sm tabular-nums sm:text-right">{money(payout, code)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {projection.map((year) => (
                <div key={`${year.year}-summary`} className="rounded-lg border border-border/40 p-3 text-sm">
                  <p className="font-medium">{year.year}</p>
                  {projectionCurrencies.map((code) => (
                    <p key={code} className="mt-1 text-muted-foreground">
                      {code}: cumulative payouts {money(year.cumulative[code] || 0, code)} · reinvested value {money(year.portfolioValue[code] || 0, code)}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </section>
          <section className="mb-5 overflow-x-auto rounded-xl border border-border/50 bg-card/30 p-5">
            <h2 className="mb-3 font-semibold">Estimated payout calendar by month</h2>
            <p className="mb-4 text-xs text-muted-foreground">Months are evenly spaced using the selected frequency, not actual issuer payment dates.</p>
            {projectionCurrencies.map((code) => (
              <div key={code} className="mb-5 last:mb-0">
                <h3 className="mb-2 text-sm font-medium">{code}</h3>
                <table className="w-full min-w-[780px] text-right text-xs">
                  <thead>
                    <tr className="text-muted-foreground">
                      <th className="px-2 py-2 text-left">Year</th>
                      {Array.from({ length: 12 }, (_, index) => (
                        <th key={index} className="px-2 py-2">{new Date(2000, index, 1).toLocaleString(undefined, { month: 'short' })}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {projection.map((year) => (
                      <tr key={`${code}-${year.year}`} className="border-t border-border/30">
                        <th className="px-2 py-2 text-left font-medium">{year.year}</th>
                        {Array.from({ length: 12 }, (_, index) => (
                          <td key={index} className="px-2 py-2 tabular-nums">
                            {year.calendar[code]?.[index] ? money(year.calendar[code][index], code) : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </section>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Projection uses your imported net share counts, user-entered annual dividends per share and growth rates, today’s quote held constant, and reinvests each modeled payout at that quote. Payout months are evenly spaced by the selected frequency. Taxes, fees, price changes, dividend cuts, and payment dates are not modeled. Values are illustrative, not a promise or financial advice.
          </p>
        </>
      ) : null}

      <FeatureUpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        feature="Dividend calendar ladder"
        requiredTier="expert"
      />
    </div>
  );
}

export default function DividendPage() {
  return <AuthGuard><DividendContent /></AuthGuard>;
}
