'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, AlertCircle, Loader2, TrendingUp, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-provider';
import { cn } from '@/lib/utils';

type View = 'welcome' | 'auth';

export default function SignInPage() {
  const router = useRouter();
  const { signUp, signIn } = useAuth();

  const [view, setView] = useState<View>('welcome');
  const [mode, setMode] = useState<'signup' | 'signin'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (view === 'auth') {
      emailInputRef.current?.focus();
    }
  }, [view]);

  const startAuth = (authMode: 'signup' | 'signin') => {
    setMode(authMode);
    setView('auth');
    setError(null);
  };

  const handleBackToWelcome = () => {
    setView('welcome');
    setEmail('');
    setPassword('');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    setError(null);

    const result = mode === 'signup'
      ? await signUp(email.trim(), password)
      : await signIn(email.trim(), password);

    if (result.success) {
      router.push('/');
    } else {
      setError(result.error);
    }
    setLoading(false);
  };

  const switchMode = () => {
    const next = mode === 'signup' ? 'signin' : 'signup';
    setMode(next);
    setError(null);
  };

  // ===== WELCOME / LANDING VIEW =====
  if (view === 'welcome') {
    return (
      <div className="landing-page relative min-h-[calc(100vh-4rem)] overflow-hidden px-4 py-10 sm:px-6 lg:min-h-screen lg:px-10 lg:py-12">
        <div className="landing-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto grid min-h-[inherit] w-full max-w-[88rem] items-center gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
          <section className="relative z-10 mx-auto w-full max-w-2xl lg:mx-0">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary animate-fade-in-up">
              <TrendingUp className="h-3.5 w-3.5" />
              MARKET INSIGHTS, MADE CLEAR
            </div>
            <h1 className="max-w-3xl text-5xl font-semibold leading-[1.05] tracking-[-0.045em] animate-fade-in-up sm:text-6xl xl:text-7xl">
              A clearer view
              <br />
              of the <span className="text-primary">market.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground animate-fade-in-up sm:text-lg">
              Follow stocks, forex, and crypto with a calmer view of what is moving—and the context to understand why.
            </p>

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border/70 bg-card/65 p-4">
                <p className="text-sm font-semibold text-foreground">Your watchlist</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">Keep the assets you follow in one place.</p>
              </div>
              <div className="rounded-xl border border-border/70 bg-card/65 p-4">
                <p className="text-sm font-semibold text-foreground">Useful context</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">Understand price moves without the noise.</p>
              </div>
              <div className="rounded-xl border border-border/70 bg-card/65 p-4">
                <p className="text-sm font-semibold text-foreground">Practice safely</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">Explore paper trading with no real orders.</p>
              </div>
            </div>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button
                size="lg"
                className="h-12 w-full px-6 text-sm font-semibold shadow-lg shadow-primary/15 transition-transform hover:-translate-y-0.5 sm:w-auto"
                onClick={() => startAuth('signup')}
              >
                Get started
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              <button
                onClick={() => startAuth('signin')}
                className="h-12 rounded-lg border border-border/70 bg-card/40 px-5 text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-card/80"
              >
                Sign in to your account
              </button>
            </div>

            <p className="mt-6 text-xs text-muted-foreground/80">
              Market information is educational and is not financial advice.
            </p>
          </section>

          <section className="landing-preview relative mx-auto w-full max-w-2xl animate-fade-in-up" aria-label="Market dashboard preview">
            <div className="landing-preview-glow pointer-events-none absolute -inset-8 rounded-[3rem]" aria-hidden="true" />
            <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-card/90 p-5 shadow-2xl shadow-black/30 backdrop-blur-xl sm:rounded-3xl sm:p-7">
              <div className="mb-6 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Market snapshot</p>
                  <p className="mt-1 text-sm text-foreground">A quick look at a familiar name</p>
                </div>
                <span className="rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-primary">
                  Preview
                </span>
              </div>

              <div className="relative mb-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/20">
                    <TrendingUp className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-bold tracking-tight">AAPL</span>
                      <span className="flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success ring-1 ring-success/20">
                        <TrendingUp className="h-3 w-3" />
                        +1.24%
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">Apple Inc.</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold tabular-nums">$189.42</p>
                  <p className="flex items-center justify-end gap-0.5 text-xs text-success tabular-nums">
                    <TrendingUp className="h-3 w-3" />
                    +$2.32
                  </p>
                </div>
              </div>

              <div className="relative h-44 w-full rounded-xl border border-border/50 bg-background/45 p-2 sm:h-56 sm:p-3">
                <svg viewBox="0 0 400 160" className="h-full w-full" preserveAspectRatio="none" aria-label="Illustrative rising stock chart">
                  <defs>
                    <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(158 64% 42%)" stopOpacity="0.25" />
                      <stop offset="100%" stopColor="hsl(158 64% 42%)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {[40, 80, 120].map((y) => (
                    <line key={y} x1="0" y1={y} x2="400" y2={y} stroke="hsl(222 35% 16%)" strokeWidth="1" strokeDasharray="4 4" />
                  ))}
                  <path
                    d="M 0 120 L 40 110 L 80 115 L 120 95 L 160 100 L 200 80 L 240 70 L 280 75 L 320 55 L 360 45 L 400 50 L 400 160 L 0 160 Z"
                    fill="url(#chartGradient)"
                    className="animate-chart-area"
                  />
                  <path
                    d="M 0 120 L 40 110 L 80 115 L 120 95 L 160 100 L 200 80 L 240 70 L 280 75 L 320 55 L 360 45 L 400 50"
                    fill="none"
                    stroke="hsl(158 64% 42%)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="animate-chart-line"
                  />
                  <circle cx="400" cy="50" r="5" fill="hsl(158 64% 42%)" className="animate-chart-dot" />
                </svg>
              </div>

              <div className="relative mt-4 flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">Bullish</span>
                <span className="rounded-md border border-border/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">30-day trend</span>
                <span className="ml-auto text-xs text-muted-foreground">Illustrative data</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // ===== AUTH FORM VIEW =====
  return (
    <div className="flex min-h-[calc(100vh-73px)] items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center animate-fade-in-up">
          <h1 className="text-2xl font-bold tracking-tight">
            {mode === 'signup' ? 'Create your account' : 'Welcome back'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {mode === 'signup'
              ? 'Enter your email and choose a password to get started.'
              : 'Enter your email and password to sign in.'}
          </p>
        </div>

        <div className="rounded-lg border border-border/60 bg-card p-8 animate-fade-in-up" style={{ animationDelay: '0.05s' }}>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email */}
            <div>
              <label className="mb-2 block text-sm font-medium">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={emailInputRef}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-12 pl-12 text-base"
                  disabled={loading}
                  autoFocus
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="mb-2 block text-sm font-medium">
                {mode === 'signup' ? 'Choose a Password' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                  className="h-12 pl-12 pr-12 text-base"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground transition-all hover:text-foreground"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full h-12"
              disabled={loading || !email.trim() || !password.trim()}
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {mode === 'signup' ? 'Creating account...' : 'Signing in...'}
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  {mode === 'signup' ? 'Create Account' : 'Sign In'}
                  <ArrowRight className="h-4 w-4" />
                </span>
              )}
            </Button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={switchMode}
                className="text-primary hover:underline"
                disabled={loading}
              >
                {mode === 'signup' ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
              </button>
              <button
                type="button"
                onClick={handleBackToWelcome}
                className={cn('text-muted-foreground hover:text-foreground', loading && 'pointer-events-none opacity-50')}
                disabled={loading}
              >
                Home
              </button>
            </div>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          ⚠️ Educational estimate only. Not guaranteed financial advice.
        </p>
      </div>
    </div>
  );
}
