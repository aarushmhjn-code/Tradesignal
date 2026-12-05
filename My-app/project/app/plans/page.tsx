'use client';

import { useEffect, useRef, useState } from 'react';
import { Activity, Check, Crown, Zap, Sparkles, TrendingUp, Lock, Infinity as InfinityIcon, AlertCircle, ShieldCheck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AuthGuard } from '@/components/auth-guard';
import { useTier } from '@/hooks/use-tier';
import { TIERS, TIER_ORDER } from '@/lib/tiers';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

const TIER_ICONS: Record<string, typeof Crown> = {
  free: Sparkles,
  pro: Zap,
  expert: Crown,
};

const INCLUDED_FEATURES = [
  {
    icon: ShieldCheck,
    title: 'Personalized onboarding',
    description: 'An optional 3-question learning profile with a matching example starter watchlist.',
  },
  {
    icon: Wallet,
    title: 'Paper trading sandbox',
    description: 'Practice with $10,000 virtual cash, mock orders, holdings, and simulated P&L.',
  },
  {
    icon: Activity,
    title: 'Volatility context gauge',
    description: 'See recent historical volatility alongside estimator charts, with clear model limitations.',
  },
];

function PlansContent() {
  const { tier, hasSubscription, startCheckout, openBillingPortal, loading, settingsError, refetch } = useTier();
  const [upgrading, setUpgrading] = useState<string | null>(null);
  const [upgradeError, setUpgradeError] = useState<string | null>(null);
  const switchingRef = useRef(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const checkoutResult = url.searchParams.get('checkout');
    if (!checkoutResult) return;

    url.searchParams.delete('checkout');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    if (checkoutResult === 'success') {
      toast.info('Payment received. Confirming your subscription with Stripe...');
      let checks = 0;
      const interval = window.setInterval(() => {
        checks += 1;
        void refetch();
        if (checks >= 8) window.clearInterval(interval);
      }, 2500);
      return () => window.clearInterval(interval);
    }
    if (checkoutResult === 'cancelled') toast.info('Checkout was cancelled. No payment was made.');
  }, [refetch]);

  const handleUpgrade = async (tierId: 'free' | 'pro' | 'expert') => {
    if (switchingRef.current) {
      toast.info('Please wait for the current plan switch to finish.');
      return;
    }

    switchingRef.current = true;
    setUpgrading(tierId);
    setUpgradeError(null);

    try {
      const result = hasSubscription
        ? await openBillingPortal()
        : tierId === 'free'
          ? { success: false, error: 'You are already on the Free plan.' }
          : await startCheckout(tierId);

      if (result.success) {
        toast.info('Opening secure Stripe billing…');
      } else {
        setUpgradeError(result.error);
        toast.error(result.error || 'Could not switch plans.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not switch plans. Please try again.';
      setUpgradeError(message);
      toast.error(message);
    } finally {
      switchingRef.current = false;
      setUpgrading(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <div className="mb-12 text-center animate-fade-in-up">
        <div className="mb-3 flex items-center justify-center gap-2 text-sm text-primary">
          <TrendingUp className="h-4 w-4" />
          Pricing Plans
        </div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Choose Your <span className="text-primary">Trading Edge</span>
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-base text-muted-foreground">
          Compare the research limits that fit your needs. Every plan includes the same learning and practice tools.
        </p>
      </div>

      <section aria-labelledby="included-features-title" className="mb-10">
        <div className="mb-4 text-center">
          <h2 id="included-features-title" className="text-lg font-semibold">Included with every plan</h2>
          <p className="mt-1 text-sm text-muted-foreground">Learn and practice before making real-world decisions.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {INCLUDED_FEATURES.map(({ icon: Icon, title, description }) => (
            <article key={title} className="rounded-2xl border border-border/50 bg-card/40 p-4">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
            </article>
          ))}
        </div>
        <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
          These tools are educational: the quiz is not a suitability assessment, paper trades are simulated,
          and the volatility gauge is not a probability that a forecast will be correct.
        </p>
      </section>

      {settingsError && (
        <div className="mb-6 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Could not load your current plan: {settingsError}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        {TIER_ORDER.map((tierId, idx) => {
          const config = TIERS[tierId];
          const Icon = TIER_ICONS[tierId];
          const isCurrent = !loading && tier === tierId;
          const isUpgrading = upgrading === tierId;

          return (
            <div
              key={tierId}
              className={cn(
                'relative flex flex-col rounded-2xl border p-6 transition-all animate-fade-in-up',
                config.highlight
                  ? 'border-primary/40 bg-card/60 shadow-lg shadow-primary/5'
                  : 'border-border/50 bg-card/30',
                isCurrent && 'ring-2 ring-primary/40'
              )}
              style={{ animationDelay: `${idx * 0.08}s` }}
            >
              {config.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
                  Best Deal
                </div>
              )}

              {isCurrent && (
                <div className="absolute -top-3 right-4 rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-foreground ring-1 ring-border/50">
                  Current Plan
                </div>
              )}

              <div className="mb-4 flex items-center gap-3">
                <div
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-xl',
                    config.highlight
                      ? 'bg-primary/10 ring-1 ring-primary/20'
                      : 'bg-secondary/50 ring-1 ring-border/50'
                  )}
                >
                  <Icon className={cn('h-5 w-5', config.highlight ? 'text-primary' : 'text-muted-foreground')} />
                </div>
                <div>
                  <h3 className="text-lg font-bold tracking-tight">{config.name}</h3>
                  <p className="text-xs text-muted-foreground">{config.tagline}</p>
                </div>
              </div>

              <div className="mb-5">
                <span className="text-4xl font-bold tracking-tight">{config.price}</span>
                <span className="ml-1 text-sm text-muted-foreground">{config.period}</span>
              </div>

              <div className="mb-6 flex flex-col gap-3">
                <div className="flex items-center gap-2 text-sm">
                  {config.maxStocks === null ? (
                    <InfinityIcon className="h-4 w-4 text-primary" />
                  ) : (
                    <span className="text-base font-semibold">{config.maxStocks}</span>
                  )}
                  <span className="text-muted-foreground">assets in watchlist</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  {config.maxPrompts === null ? (
                    <InfinityIcon className="h-4 w-4 text-primary" />
                  ) : (
                    <span className="text-base font-semibold">{config.maxPrompts}</span>
                  )}
                  <span className="text-muted-foreground">AI prompts / month</span>
                </div>
                {config.hasEstimator ? (
                  <div className="flex items-center gap-2 text-sm">
                    <Sparkles className="h-4 w-4 text-primary" />
                    <span className="text-muted-foreground">
                      {config.maxEstimatesPerDay} AI Estimator forecasts / day
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-sm">
                    <Lock className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">AI Estimator not included</span>
                  </div>
                )}
              </div>

              <ul className="mb-6 space-y-2.5 flex-1">
                {config.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    <span className="text-muted-foreground">{feature}</span>
                  </li>
                ))}
              </ul>

              {upgradeError && !isCurrent && upgrading !== tierId && (
                <div className="mb-3 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {upgradeError}
                </div>
              )}

              <Button
                className="w-full"
                variant={config.highlight ? 'default' : 'outline'}
                disabled={loading || isCurrent || isUpgrading}
                onClick={() => handleUpgrade(config.id)}
              >
                {isUpgrading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                    Switching...
                  </span>
                ) : isCurrent ? (
                  'Your Current Plan'
                ) : !hasSubscription ? (
                  `Subscribe to ${config.name}`
                ) : (
                  'Manage Subscription'
                )}
              </Button>
            </div>
          );
        })}
      </div>

      <p className="mt-10 text-center text-xs text-muted-foreground">
        Subscriptions are securely processed by Stripe. Manage or cancel an active subscription from the billing portal.
      </p>
    </div>
  );
}

export default function PricingPage() {
  return (
    <AuthGuard>
      <PlansContent />
    </AuthGuard>
  );
}
