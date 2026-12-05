'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity, ChevronLeft, ChevronRight, Crown, LayoutDashboard, Languages, LogIn, LogOut, Menu, MessageSquare, Moon, Palette, Settings, Sparkles, Sun, Wallet,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { useTier } from '@/hooks/use-tier';
import { TIERS } from '@/lib/tiers';
import { useAuth } from '@/components/auth-provider';
import { useJargon } from '@/components/jargon-provider';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

const links = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/assistant', label: 'Coach', icon: MessageSquare },
  { href: '/plans', label: 'Plans', icon: Sparkles },
  { href: '/portfolio', label: 'Portfolio', icon: Activity },
  { href: '/sandbox', label: 'Paper Trading', icon: Wallet },
  { href: '/dividends', label: 'Dividends', icon: Crown },
  { href: '/settings', label: 'Settings', icon: Settings },
];

const THEMES = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'midnight', label: 'Midnight blue', icon: Palette },
  { id: 'forest', label: 'Forest green', icon: Palette },
  { id: 'amber', label: 'Warm amber', icon: Palette },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { tier, loading: tierLoading } = useTier();
  const { user, loading: authLoading, signOut } = useAuth();
  const { enabled: jargonEnabled, setEnabled: setJargonEnabled } = useJargon();
  const tierConfig = TIERS[tier];
  const [compact, setCompact] = useState(false);
  const [theme, setTheme] = useState<(typeof THEMES)[number]['id']>('dark');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setCompact(localStorage.getItem('tradesignal-sidebar-compact') === 'true');
    const storedTheme = localStorage.getItem('tradesignal-theme');
    if (THEMES.some((option) => option.id === storedTheme)) {
      setTheme(storedTheme as (typeof THEMES)[number]['id']);
      document.documentElement.dataset.theme = storedTheme!;
    }
  }, []);

  const changeTheme = (newTheme: (typeof THEMES)[number]['id']) => {
    setTheme(newTheme);
    document.documentElement.dataset.theme = newTheme;
    localStorage.setItem('tradesignal-theme', newTheme);
  };

  const toggleCompact = () => {
    setCompact((current) => {
      localStorage.setItem('tradesignal-sidebar-compact', String(!current));
      return !current;
    });
  };

  const handleSignOut = async () => {
    setMobileMenuOpen(false);
    await signOut();
    router.push('/sign-in');
  };

  if (pathname === '/sign-in' && !user) {
    return (
      <header className="sticky top-0 z-40 border-b border-border/50 bg-background/90 px-5 py-4 backdrop-blur-xl lg:sticky lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/30 bg-primary/10">
            <Activity className="h-5 w-5 text-primary" />
          </div>
          <span className="text-lg font-semibold tracking-tight">
            Trade<span className="text-primary">Signal</span>
          </span>
        </Link>
      </header>
    );
  }

  return (
    <>
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-border/50 bg-background/90 px-4 py-3 backdrop-blur-xl lg:hidden">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileMenuOpen(false)}>
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/30 bg-primary/10">
            <Activity className="h-5 w-5 text-primary" />
          </div>
          <span className="text-lg font-semibold tracking-tight">
            Trade<span className="text-primary">Signal</span>
          </span>
        </Link>
        <button
          type="button"
          aria-label="Open navigation menu"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMobileMenuOpen(true)}
          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent
          id="mobile-navigation"
          side="left"
          className="scrollbar-refined flex max-h-dvh w-[min(20rem,85vw)] flex-col overflow-y-auto border-border/60 bg-background p-5 sm:max-w-sm lg:hidden"
        >
          <SheetHeader className="pr-8 text-left">
            <SheetTitle className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/30 bg-primary/10">
                <Activity className="h-5 w-5 text-primary" />
              </span>
              <span>Trade<span className="text-primary">Signal</span></span>
            </SheetTitle>
            <SheetDescription>Navigate your investing workspace.</SheetDescription>
          </SheetHeader>

          <nav aria-label="Main navigation" className="mt-6 flex flex-col gap-1">
            {links.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileMenuOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-colors',
                    active
                      ? 'bg-primary/10 text-foreground shadow-sm ring-1 ring-inset ring-primary/25'
                      : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </Link>
              );
            })}
          </nav>

          {!authLoading && user ? (
            <div className="mt-auto space-y-4 border-t border-border/50 pt-4">
              <div>
                <Link
                  href="/plans"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold',
                    tier === 'expert'
                      ? 'bg-primary/10 text-primary'
                      : tier === 'pro'
                        ? 'bg-chart-4/10 text-chart-4'
                        : 'bg-secondary/50 text-muted-foreground'
                  )}
                >
                  <Crown className="h-3.5 w-3.5" />
                  {tierLoading ? 'Loading plan…' : `${tierConfig.name} plan`}
                </Link>
                <p className="mt-2 truncate px-1 text-xs text-muted-foreground">{user.email}</p>
              </div>

              <button
                type="button"
                aria-pressed={jargonEnabled}
                onClick={() => setJargonEnabled(!jargonEnabled)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Languages className="h-4 w-4" />
                Easy terms {jargonEnabled ? 'On' : 'Off'}
              </button>

              <div className="flex items-center justify-between gap-3">
                <label htmlFor="mobile-theme-select" className="text-sm text-muted-foreground">Color theme</label>
                <select
                  id="mobile-theme-select"
                  value={theme}
                  onChange={(event) => changeTheme(event.target.value as (typeof THEMES)[number]['id'])}
                  className="h-9 max-w-36 rounded-lg border border-border bg-secondary/40 px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                >
                  {THEMES.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          ) : !authLoading ? (
            <Link
              href="/sign-in"
              onClick={() => setMobileMenuOpen(false)}
              className="mt-auto flex items-center gap-2 rounded-lg bg-primary px-3 py-2.5 text-sm font-medium text-primary-foreground"
            >
              <LogIn className="h-4 w-4" />
              Sign in
            </Link>
          ) : null}
        </SheetContent>
      </Sheet>

    <aside className={cn(
      'scrollbar-refined sticky top-0 z-50 hidden max-h-screen shrink-0 flex-col overflow-y-auto border-r border-primary/15 bg-background/95 px-3 py-5 lg:flex lg:h-screen',
      compact ? 'lg:w-[4.75rem]' : 'lg:w-64 lg:px-4'
    )}>
      <Link href="/" className={cn('mb-6 flex items-center gap-2.5 px-1 lg:mb-8', compact && 'lg:justify-center')}>
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 ring-1 ring-primary/20">
          <Activity className="h-5 w-5 text-primary" />
        </div>
        <span className={cn('text-lg font-semibold tracking-tight', compact && 'lg:hidden')}>
          Trade<span className="text-primary">Signal</span>
        </span>
      </Link>

      <nav aria-label="Main navigation" className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-x-hidden lg:pb-0">
        {links.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href === '/assistant' && pathname === '/assistant');
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                'relative flex shrink-0 items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-all duration-200 lg:w-full',
                compact && 'lg:justify-center lg:px-2',
                active
                  ? 'bg-primary/10 text-foreground shadow-sm ring-1 ring-inset ring-primary/25 before:absolute before:bottom-2 before:left-0 before:top-2 before:w-0.5 before:rounded-full before:bg-primary'
                  : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
              )}
            >
              <Icon className={cn('h-[1.125rem] w-[1.125rem] shrink-0', active ? 'text-primary' : 'text-muted-foreground')} />
              <span className={cn(compact && 'lg:hidden')}>{label}</span>
            </Link>
          );
        })}
      </nav>

      {!authLoading && user ? (
        <div className={cn('mt-auto rounded-xl border border-border/70 bg-card/60 p-3', compact && 'lg:flex lg:flex-col lg:items-center lg:p-2')}>
          <div className={cn('mb-3 min-w-0', compact && 'lg:hidden')}>
            <Link
              href="/plans"
              className={cn(
                'mb-2 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold',
                tier === 'expert'
                  ? 'bg-primary/10 text-primary'
                  : tier === 'pro'
                    ? 'bg-chart-4/10 text-chart-4'
                    : 'bg-secondary/50 text-muted-foreground'
              )}
            >
              <Crown className="h-3.5 w-3.5" />
              {tierLoading ? 'Loading plan…' : `${tierConfig.name} plan`}
            </Link>
            <p className="truncate px-2 text-xs text-muted-foreground lg:px-3">{user.email}</p>
          </div>
          <div className={cn('flex flex-col gap-1', compact && 'lg:w-full')}>
            <button
              type="button"
              aria-pressed={jargonEnabled}
              aria-label={jargonEnabled ? 'Turn beginner terms off' : 'Turn beginner terms on'}
              title={jargonEnabled ? 'Beginner terms: on' : 'Beginner terms: off'}
              onClick={() => setJargonEnabled(!jargonEnabled)}
              className={cn(
                'flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors hover:bg-accent',
                jargonEnabled ? 'text-primary' : 'text-muted-foreground'
              )}
            >
              <Languages className="h-4 w-4" />
              <span className={cn(compact && 'lg:hidden')}>Easy terms {jargonEnabled ? 'On' : 'Off'}</span>
            </button>
            <label className="sr-only" htmlFor="theme-select">Color theme</label>
            <div className={cn('flex items-center gap-2 px-3', compact && 'lg:flex-col lg:justify-center lg:gap-1 lg:px-0')}>
              <Palette className={cn('h-4 w-4 shrink-0 text-muted-foreground', compact && 'lg:hidden')} />
              <select
                id="theme-select"
                value={theme}
                onChange={(event) => changeTheme(event.target.value as (typeof THEMES)[number]['id'])}
                title="Choose color theme"
                aria-label="Choose color theme"
                className={cn('h-10 min-w-0 flex-1 rounded-lg border border-border bg-secondary/40 px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring', compact && 'lg:w-full lg:flex-none lg:px-1')}
              >
                {THEMES.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
              <button
                onClick={toggleCompact}
                aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
                title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
                className={cn('ml-auto hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground lg:flex', compact && 'lg:ml-0')}
              >
                {compact ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
            </div>
            <button
              onClick={handleSignOut}
              className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className={cn(compact ? 'lg:hidden' : 'lg:inline')}>Sign out</span>
            </button>
          </div>
        </div>
      ) : !authLoading ? (
        <Link
          href="/sign-in"
          className={cn('mt-3 flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground lg:mt-auto', compact && 'lg:justify-center')}
        >
          <LogIn className="h-4 w-4" />
          <span className={cn(compact && 'lg:hidden')}>Sign in</span>
        </Link>
      ) : null}
    </aside>
    </>
  );
}
