'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { Search, Trash2, ArrowRight, TrendingUp, TrendingDown, Plus, AlertCircle, Lock, Clock, RefreshCw, ChevronRight, Radio, Pause, Play, DollarSign, Coins, BarChart3, Bell, EyeOff, Eye, Star, History, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Sparkline } from '@/components/sparkline';
import { AuthGuard } from '@/components/auth-guard';
import { StockDetailModal } from '@/components/stock-detail-modal';
import { supabase, type WatchlistItem, type StockData } from '@/lib/supabase-client';
import { useTier } from '@/hooks/use-tier';
import { useAuth } from '@/components/auth-provider';
import { cn } from '@/lib/utils';
import { AssetComparison } from '@/components/asset-comparison';
import { FeatureUpgradeDialog } from '@/components/feature-upgrade-dialog';
import { hasMinimumTier } from '@/lib/feature-access';
import { RiskAssessment, type RiskProfile } from '@/components/risk-assessment';

const POLL_INTERVAL = 5 * 60 * 1000;
const POLL_JITTER = 30 * 1000;
const MAX_REFRESH_CONCURRENCY = 4;

type AssetCategory = 'stocks' | 'forex' | 'crypto';

function isWeekend(): boolean {
  const day = new Date().getDay();
  return day === 0 || day === 6;
}

function isValidSymbol(symbol: string): boolean {
  if (!symbol) return false;
  if (/^[A-Z]{1,6}$/.test(symbol)) return true;
  if (/^[A-Z]{6}=X$/.test(symbol)) return true;
  if (/^[A-Z0-9]{2,10}-[A-Z]{2,6}$/.test(symbol)) return true;
  return false;
}

function currencySymbol(currency: string): string {
  const map: Record<string, string> = {
    USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥',
    CAD: 'C$', AUD: 'A$', CHF: 'Fr', INR: '₹', KRW: '₩',
    BTC: '₿', ETH: 'Ξ', USDC: '$', USDT: '$', SOL: '◎',
  };
  return map[currency] || '$';
}

function formatPrice(value: number, currency?: string): string {
  const sym = currency ? currencySymbol(currency) : '$';
  const decimals = value >= 100 ? 2 : value >= 1 ? 2 : 6;
  return `${sym}${value.toFixed(decimals)}`;
}

function detectCategory(symbol: string): AssetCategory {
  if (symbol.includes('-')) return 'crypto';
  if (symbol.endsWith('=X')) return 'forex';
  return 'stocks';
}

const STOCK_SUGGESTIONS = ['AAPL', 'TSLA', 'NVDA', 'MSFT', 'AMZN'];
const QUICK_STOCK_DETAILS: Record<string, string> = {
  AAPL: 'Apple Inc.',
  TSLA: 'Tesla, Inc.',
  NVDA: 'NVIDIA Corporation',
  MSFT: 'Microsoft Corporation',
  AMZN: 'Amazon.com, Inc.',
};
const FOREX_SUGGESTIONS = ['EURUSD=X', 'GBPUSD=X', 'USDJPY=X', 'AUDUSD=X', 'USDCAD=X'];
const CRYPTO_SUGGESTIONS = ['BTC-USD', 'ETH-USD', 'SOL-USD', 'BNB-USD', 'XRP-USD'];

interface PriceFlash {
  direction: 'up' | 'down' | null;
  key: number;
}

interface StockSuggestion {
  symbol: string;
  company_name: string;
}

interface PriceAlert {
  id: string;
  symbol: string;
  target_price: number;
  direction: 'above' | 'below';
  triggered_at: string | null;
  triggered_price: number | null;
}

const stockSearchCache = new Map<string, StockSuggestion[]>();

function DashboardContent() {
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [stockSuggestions, setStockSuggestions] = useState<StockSuggestion[]>([]);
  const [searchingStocks, setSearchingStocks] = useState(false);
  const [stockSearchError, setStockSearchError] = useState<string | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>([]);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [editingAlertSymbol, setEditingAlertSymbol] = useState<string | null>(null);
  const [alertTarget, setAlertTarget] = useState('');
  const [alertDirection, setAlertDirection] = useState<'above' | 'below'>('above');
  const [featureUpgradeOpen, setFeatureUpgradeOpen] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>('default');
  const [hiddenSymbols, setHiddenSymbols] = useState<string[]>([]);
  const [recentSymbols, setRecentSymbols] = useState<string[]>([]);
  const [quietUntil, setQuietUntil] = useState<number | null>(null);
  const [groupFilter, setGroupFilter] = useState('All groups');
  const [showHidden, setShowHidden] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'symbol' | 'price-high' | 'change'>('recent');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [priceFlashes, setPriceFlashes] = useState<Record<string, PriceFlash>>({});
  const [activeCategory, setActiveCategory] = useState<AssetCategory>('stocks');
  const [riskAssessmentOpen, setRiskAssessmentOpen] = useState(false);
  const { user } = useAuth();
  const { tier, tierConfig, loading: tierLoading } = useTier();
  const weekend = isWeekend();
  const watchlistRef = useRef<WatchlistItem[]>([]);
  const priceAlertsRef = useRef<PriceAlert[]>([]);
  const userIdRef = useRef<string | undefined>(user?.id);
  const refreshingRef = useRef(false);
  const tierRef = useRef(tier);
  const quietUntilRef = useRef<number | null>(null);

  useEffect(() => {
    if (!user || loading) return;
    try {
      const savedAssessment = localStorage.getItem(`tradesignal-risk-assessment-${user.id}`);
      setRiskAssessmentOpen(!savedAssessment);
    } catch (storageError) {
      console.error('Could not check risk assessment status:', storageError);
      setError('Your onboarding status could not be read. You can still use the dashboard.');
    }
  }, [loading, user]);

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isTyping = target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || isTyping) return;
      event.preventDefault();
      searchInputRef.current?.focus();
      setSuggestionsOpen(true);
    };

    window.addEventListener('keydown', handleSearchShortcut);
    return () => window.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  watchlistRef.current = watchlist;
  priceAlertsRef.current = priceAlerts;
  userIdRef.current = user?.id;
  tierRef.current = tier;
  quietUntilRef.current = quietUntil;

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('tradesignal-hidden-symbols') || '[]');
      if (Array.isArray(stored) && stored.every((symbol) => typeof symbol === 'string')) {
        setHiddenSymbols(stored);
      }
    } catch {
      localStorage.removeItem('tradesignal-hidden-symbols');
    }
  }, []);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('tradesignal-recent-symbols') || '[]');
      if (Array.isArray(stored) && stored.every((symbol) => typeof symbol === 'string')) {
        setRecentSymbols(stored.slice(0, 5));
      }
      const storedQuietUntil = Number(localStorage.getItem('tradesignal-quiet-until'));
      if (Number.isFinite(storedQuietUntil) && storedQuietUntil > Date.now()) {
        quietUntilRef.current = storedQuietUntil;
        setQuietUntil(storedQuietUntil);
      } else {
        localStorage.removeItem('tradesignal-quiet-until');
      }
    } catch {
      localStorage.removeItem('tradesignal-recent-symbols');
      localStorage.removeItem('tradesignal-quiet-until');
    }
  }, []);

  useEffect(() => {
    if (!quietUntil) return;
    const remaining = quietUntil - Date.now();
    if (remaining <= 0) {
      localStorage.removeItem('tradesignal-quiet-until');
      quietUntilRef.current = null;
      setQuietUntil(null);
      return;
    }
    const timeout = setTimeout(() => {
      localStorage.removeItem('tradesignal-quiet-until');
      quietUntilRef.current = null;
      setQuietUntil(null);
    }, remaining);
    return () => clearTimeout(timeout);
  }, [quietUntil]);

  useEffect(() => {
    if ('Notification' in window) setNotificationPermission(Notification.permission);
  }, []);

  useEffect(() => {
    if (!user || !hasMinimumTier(tier, 'pro')) {
      setPriceAlerts([]);
      return;
    }
    let active = true;
    const loadAlerts = async () => {
      const { data, error: fetchError } = await supabase
        .from('price_alerts')
        .select('id,symbol,target_price,direction,triggered_at,triggered_price')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (!active) return;
      if (fetchError) {
        console.error('Could not load price alerts:', fetchError);
        setAlertError('Price alerts are temporarily unavailable. Please try again later.');
        return;
      }
      setAlertError(null);
      setPriceAlerts((data || []) as PriceAlert[]);
    };
    loadAlerts();
    return () => { active = false; };
  }, [tier, user]);

  useEffect(() => {
    const prefix = searchQuery.trim().toUpperCase();
    if (activeCategory !== 'stocks' || prefix.length < 2 || !suggestionsOpen) {
      setStockSuggestions([]);
      setSearchingStocks(false);
      setStockSearchError(null);
      return;
    }

    if (STOCK_SUGGESTIONS.includes(prefix)) {
      setStockSuggestions([]);
      setSearchingStocks(false);
      setStockSearchError(null);
      return;
    }

    const cachedResults = stockSearchCache.get(prefix);
    if (cachedResults) {
      setStockSuggestions(cachedResults);
      setSearchingStocks(false);
      setStockSearchError(null);
      return;
    }

    const controller = new AbortController();
    setSearchingStocks(true);
    setStockSearchError(null);
    setStockSuggestions([]);
    const timeout = setTimeout(async () => {
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
        const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
        const { data: { session } } = await supabase.auth.getSession();
        const headers: Record<string, string> = { apikey: publishableKey };
        if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

        const response = await fetch(
          `${supabaseUrl}/functions/v1/stock-data?search=${encodeURIComponent(prefix)}`,
          { headers, signal: controller.signal }
        );
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || 'Could not search stocks.');
        }

        const results = Array.isArray(result.results) ? result.results as StockSuggestion[] : [];
        stockSearchCache.set(prefix, results);
        setStockSuggestions(results);
      } catch (searchError) {
        if (searchError instanceof Error && searchError.name === 'AbortError') return;
        setStockSearchError(searchError instanceof Error ? searchError.message : 'Could not search stocks.');
      } finally {
        if (!controller.signal.aborted) setSearchingStocks(false);
      }
    }, 100);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [activeCategory, searchQuery, suggestionsOpen]);

  const prefix = searchQuery.trim().toUpperCase();
  const quickMatches: StockSuggestion[] = activeCategory === 'stocks'
    ? STOCK_SUGGESTIONS
      .filter((symbol) => symbol.startsWith(prefix) && prefix.length >= 2)
      .map((symbol) => ({ symbol, company_name: QUICK_STOCK_DETAILS[symbol] }))
    : [];
  const visibleStockSuggestions = [
    ...quickMatches,
    ...stockSuggestions.filter((suggestion) => !quickMatches.some((match) => match.symbol === suggestion.symbol)),
  ].slice(0, 10);

  const fetchRealStockData = async (symbol: string): Promise<StockData> => {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const response = await fetch(
      `${supabaseUrl}/functions/v1/stock-data?symbol=${encodeURIComponent(symbol)}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
        },
      }
    );

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `Could not fetch data for ${symbol}.`);
    }

    const data: StockData = await response.json();

    if (!data || typeof data.price !== 'number') {
      throw new Error(`Could not fetch data for ${symbol}.`);
    }

    return data;
  };

  const completeRiskAssessment = async (profile: RiskProfile, starterSymbols: string[]) => {
    if (!user) throw new Error('Please sign in again before saving your starter watchlist.');

    const knownSymbols = new Set(watchlist.map((item) => item.symbol));
    for (const symbol of starterSymbols) {
      if (knownSymbols.has(symbol)) continue;
      const stockData = await fetchRealStockData(symbol);
      const { data, error: insertError } = await supabase
        .from('watchlist')
        .insert({
          user_id: user.id,
          symbol: stockData.symbol,
          company_name: stockData.company_name,
          price: stockData.price,
          change_percent: stockData.change_percent,
          signal: stockData.signal,
          sparkline: stockData.sparkline,
        })
        .select()
        .single();

      if (insertError) {
        console.error(`Could not add onboarding asset ${symbol}:`, insertError);
        throw new Error(`Could not add ${symbol} to your starter watchlist. Please try again.`);
      }
      if (!data) throw new Error(`The database did not return the saved ${symbol} watchlist item.`);

      knownSymbols.add(symbol);
      setWatchlist((current) => [data as WatchlistItem, ...current]);
    }

    try {
      localStorage.setItem(
        `tradesignal-risk-assessment-${user.id}`,
        JSON.stringify({ profile, completed_at: new Date().toISOString() })
      );
    } catch (storageError) {
      console.error('Could not save risk assessment status:', storageError);
      throw new Error('Your starter watchlist is ready, but onboarding status could not be saved in this browser.');
    }

    setRiskAssessmentOpen(false);
  };

  const dismissRiskAssessment = () => {
    if (user) {
      try {
        localStorage.setItem(
          `tradesignal-risk-assessment-${user.id}`,
          JSON.stringify({ status: 'skipped' })
        );
      } catch (storageError) {
        console.error('Could not save skipped onboarding status:', storageError);
        setError('Onboarding could not be marked as skipped and may appear again next time.');
      }
    }
    setRiskAssessmentOpen(false);
  };

  const openStock = (symbol: string) => {
    const updated = [symbol, ...recentSymbols.filter((recentSymbol) => recentSymbol !== symbol)].slice(0, 5);
    setRecentSymbols(updated);
    try {
      localStorage.setItem('tradesignal-recent-symbols', JSON.stringify(updated));
    } catch (storageError) {
      console.error('Could not save recently viewed assets:', storageError);
    }
    setSelectedSymbol(symbol);
  };

  const updateWatchlistItem = async (
    item: WatchlistItem,
    changes: Partial<Pick<WatchlistItem, 'is_favorite' | 'group_name' | 'note'>>
  ) => {
    if (!user) return;
    const { error: updateError } = await supabase
      .from('watchlist')
      .update(changes)
      .eq('id', item.id)
      .eq('user_id', user.id);
    if (updateError) {
      console.error(`Could not update watchlist item ${item.symbol}:`, updateError);
      throw new Error('Could not save this change. Please try again.');
    }
    setWatchlist((current) =>
      current.map((currentItem) => currentItem.id === item.id ? { ...currentItem, ...changes } : currentItem)
    );
  };

  const updateItemGroup = async (item: WatchlistItem, groupName: string) => {
    const normalizedName = groupName.trim().slice(0, 40);
    if (!normalizedName) return;
    try {
      await updateWatchlistItem(item, { group_name: normalizedName });
    } catch {
      setError('Could not update the asset group. Please try again.');
    }
  };

  const createGroupForItem = (item: WatchlistItem) => {
    const enteredName = window.prompt('Name this group (up to 40 characters):');
    if (enteredName === null) return;
    const normalizedName = enteredName.trim().slice(0, 40);
    if (!normalizedName) {
      setError('Enter a group name to create it.');
      return;
    }
    const existingGroup = groups.find((group) => group.toLowerCase() === normalizedName.toLowerCase());
    void updateItemGroup(item, existingGroup || normalizedName);
  };

  const toggleFavorite = async (item: WatchlistItem) => {
    try {
      await updateWatchlistItem(item, { is_favorite: !item.is_favorite });
    } catch {
      setError('Could not update the favorite. Please try again.');
    }
  };

  const saveAssetNote = async (symbol: string, note: string) => {
    const item = watchlist.find((watchlistItem) => watchlistItem.symbol === symbol);
    if (!item || !user) throw new Error('This asset is no longer in your watchlist.');
    await updateWatchlistItem(item, { note: note.trim() || null });
  };

  const startQuietMode = () => {
    const until = Date.now() + 60 * 60 * 1000;
    quietUntilRef.current = until;
    setQuietUntil(until);
    try {
      localStorage.setItem('tradesignal-quiet-until', String(until));
    } catch (storageError) {
      console.error('Could not save quiet mode preference:', storageError);
      setAlertError('Quiet mode is active until this page is closed, but could not be saved.');
    }
  };

  const endQuietMode = () => {
    quietUntilRef.current = null;
    setQuietUntil(null);
    try {
      localStorage.removeItem('tradesignal-quiet-until');
    } catch (storageError) {
      console.error('Could not clear quiet mode preference:', storageError);
      setAlertError('Could not save your quiet mode change. Please check browser storage settings.');
    }
  };

  const refreshPrices = useCallback(async (items: WatchlistItem[], silent = false) => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;

    if (!silent) setRefreshing(true);
    const userId = userIdRef.current;

    const updates = new Map<string, StockData>();
    let failedUpdates = 0;
    let nextIndex = 0;
    const workers = Array.from(
      { length: Math.min(MAX_REFRESH_CONCURRENCY, items.length) },
      async () => {
        while (nextIndex < items.length) {
          const item = items[nextIndex];
          nextIndex += 1;
          try {
            const stockData = await fetchRealStockData(item.symbol);
            const { error: updateError } = await supabase
              .from('watchlist')
              .update({
                price: stockData.price,
                change_percent: stockData.change_percent,
                signal: stockData.signal,
                sparkline: stockData.sparkline,
              })
              .eq('id', item.id)
              .eq('user_id', userId ?? '');
            if (updateError) {
              failedUpdates += 1;
              console.error(`Could not update watchlist price for ${item.symbol}:`, updateError);
              continue;
            }
            updates.set(item.id, stockData);
          } catch (refreshError) {
            failedUpdates += 1;
            console.error(`Could not refresh watchlist price for ${item.symbol}:`, refreshError);
          }
        }
      }
    );
    await Promise.all(workers);
    setRefreshError(
      failedUpdates > 0
        ? 'Some prices could not be updated. Use Refresh to try again.'
        : null
    );

    if (updates.size > 0) {
      setWatchlist((prev) =>
        prev.map((item) => {
          const updated = updates.get(item.id);
          if (!updated) return item;
          return {
            ...item,
            price: updated.price,
            change_percent: updated.change_percent,
            signal: updated.signal,
            sparkline: updated.sparkline,
          };
        })
      );

      // Flash prices that changed
      setPriceFlashes((prev) => {
        const next = { ...prev };
        updates.forEach((stockData, id) => {
          const oldItem = items.find((it) => it.id === id);
          if (oldItem && stockData.price !== oldItem.price) {
            next[id] = {
              direction: stockData.price > oldItem.price ? 'up' : 'down',
              key: Date.now(),
            };
          }
        });
        return next;
      });

      setLastUpdated(new Date());

      for (const [id, stockData] of Array.from(updates.entries())) {
        const item = items.find((watchItem) => watchItem.id === id);
        const userId = userIdRef.current;
        if (!item || !userId || !hasMinimumTier(tierRef.current, 'pro')) continue;
        const dueAlerts = priceAlertsRef.current.filter((alert) =>
          alert.symbol === item.symbol && !alert.triggered_at &&
          (alert.direction === 'above'
            ? stockData.price >= alert.target_price
            : stockData.price <= alert.target_price)
        );
        for (const alert of dueAlerts) {
          const { data: triggered, error: triggerError } = await supabase
            .from('price_alerts')
            .update({ triggered_at: new Date().toISOString(), triggered_price: stockData.price })
            .eq('id', alert.id)
            .eq('user_id', userId)
            .is('triggered_at', null)
            .select('id')
            .maybeSingle();
          if (triggerError) {
            console.error('Could not mark price alert as triggered:', triggerError);
            setAlertError('A price alert was reached but could not be saved. Please refresh.');
          } else if (triggered) {
            setPriceAlerts((current) => current.map((currentAlert) =>
              currentAlert.id === alert.id
                ? { ...currentAlert, triggered_at: new Date().toISOString(), triggered_price: stockData.price }
                : currentAlert
            ));
            if (
              'Notification' in window &&
              Notification.permission === 'granted' &&
              !(quietUntilRef.current && quietUntilRef.current > Date.now())
            ) {
              try {
                new Notification(`${alert.symbol} price alert reached`, {
                  body: `${alert.symbol} is ${alert.direction === 'above' ? 'at or above' : 'at or below'} ${formatPrice(alert.target_price)}.`,
                });
              } catch (notificationError) {
                console.error('Could not display the price alert notification:', notificationError);
              }
            }
          }
        }
      }
    }

    setRefreshing(false);
    refreshingRef.current = false;
  }, []);

  const fetchWatchlist = useCallback(async () => {
    if (!user) {
      setWatchlist([]);
      setLoading(false);
      return;
    }

    const { data, error: fetchError } = await supabase
      .from('watchlist')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (fetchError) {
      setError('Could not load your watchlist. Please try again.');
      setLoading(false);
      return;
    }

    const items = (data || []) as WatchlistItem[];
    setWatchlist(items);
    setLoading(false);

    if (items.length > 0) {
      refreshPrices(items);
    }
  }, [refreshPrices, user]);

  const handleRefresh = () => {
    if (watchlistRef.current.length === 0 || refreshingRef.current) return;
    refreshPrices(watchlistRef.current);
  };

  useEffect(() => {
    fetchWatchlist();
  }, [fetchWatchlist]);

  // Stagger polling and pause work in background tabs to reduce provider load.
  useEffect(() => {
    if (!autoRefresh || weekend || loading) return;
    if (watchlistRef.current.length === 0) return;

    let timer: ReturnType<typeof setTimeout>;
    const scheduleRefresh = () => {
      timer = setTimeout(() => {
        if (
          document.visibilityState === 'visible' &&
          !refreshingRef.current &&
          watchlistRef.current.length > 0
        ) {
          refreshPrices(watchlistRef.current, true);
        }
        scheduleRefresh();
      }, POLL_INTERVAL + Math.random() * POLL_JITTER);
    };
    scheduleRefresh();

    return () => clearTimeout(timer);
  }, [autoRefresh, weekend, loading, refreshPrices]);

  // Clear price flash after animation
  useEffect(() => {
    const flashIds = Object.keys(priceFlashes);
    if (flashIds.length === 0) return;
    const timeout = setTimeout(() => {
      setPriceFlashes({});
    }, 1500);
    return () => clearTimeout(timeout);
  }, [priceFlashes]);

  const atStockLimit = tierConfig.maxStocks !== null && watchlist.length >= tierConfig.maxStocks;
  const groups = Array.from(new Set(watchlist.map((item) => item.group_name || 'General'))).sort((a, b) =>
    a.localeCompare(b)
  );
  const visibleWatchlist = watchlist
    .filter((item) => showHidden || !hiddenSymbols.includes(item.symbol))
    .filter((item) => groupFilter === 'All groups' || (item.group_name || 'General') === groupFilter)
    .sort((a, b) => {
      if (Boolean(a.is_favorite) !== Boolean(b.is_favorite)) {
        return Number(Boolean(b.is_favorite)) - Number(Boolean(a.is_favorite));
      }
      if (sortBy === 'symbol') return a.symbol.localeCompare(b.symbol);
      if (sortBy === 'price-high') return b.price - a.price;
      if (sortBy === 'change') return b.change_percent - a.change_percent;
      return 0;
    });

  const createPriceAlert = async (symbol: string) => {
    if (tierLoading || !hasMinimumTier(tier, 'pro')) {
      setFeatureUpgradeOpen(true);
      return;
    }
    const targetPrice = Number(alertTarget);
    if (!user || !Number.isFinite(targetPrice) || targetPrice <= 0) {
      setAlertError('Enter a price greater than zero.');
      return;
    }
    const { data, error: insertError } = await supabase
      .from('price_alerts')
      .insert({
        user_id: user.id,
        symbol,
        target_price: targetPrice,
        direction: alertDirection,
      })
      .select('id,symbol,target_price,direction,triggered_at,triggered_price')
      .single();
    if (insertError || !data) {
      console.error('Could not create price alert:', insertError);
      setAlertError('Could not create this price alert. Please try again.');
      return;
    }
    setPriceAlerts((current) => [data as PriceAlert, ...current]);
    setAlertTarget('');
    setEditingAlertSymbol(null);
    setAlertError(null);
  };

  const requestPriceAlert = (symbol: string) => {
    if (tierLoading || !hasMinimumTier(tier, 'pro')) {
      setFeatureUpgradeOpen(true);
      return;
    }
    setEditingAlertSymbol(symbol);
    setAlertTarget('');
    setAlertError(null);
  };

  const enableBrowserNotifications = async () => {
    if (!('Notification' in window)) {
      setAlertError('This browser does not support system notifications.');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      if (permission === 'denied') {
        setAlertError('Notifications are blocked by your browser. Change the site permission in browser settings to enable them.');
      } else if (permission === 'granted') {
        setAlertError(null);
      }
    } catch (notificationError) {
      console.error('Could not request browser notification permission:', notificationError);
      setAlertError('Could not request notification permission. Check your browser settings and try again.');
    }
  };

  const removePriceAlert = async (alert: PriceAlert) => {
    if (!user) return;
    const { error: deleteError } = await supabase
      .from('price_alerts')
      .delete()
      .eq('id', alert.id)
      .eq('user_id', user.id);
    if (deleteError) {
      console.error('Could not delete price alert:', deleteError);
      setAlertError('Could not remove this price alert.');
      return;
    }
    setPriceAlerts((current) => current.filter((item) => item.id !== alert.id));
  };

  const toggleHidden = (symbol: string) => {
    setHiddenSymbols((current) => {
      const updated = current.includes(symbol)
        ? current.filter((item) => item !== symbol)
        : [...current, symbol];
      localStorage.setItem('tradesignal-hidden-symbols', JSON.stringify(updated));
      return updated;
    });
  };

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuggestionsOpen(false);
    const symbol = searchQuery.trim().toUpperCase();

    if (!symbol) return;
    if (!isValidSymbol(symbol)) {
      setError('Please enter a valid symbol: stock (AAPL), forex (EURUSD=X), or crypto (BTC-USD).');
      return;
    }

    const existing = watchlist.find((item) => item.symbol === symbol);
    if (existing) {
      setError(`${symbol} is already in your watchlist.`);
      return;
    }

    if (atStockLimit) {
      setError(
        `You've reached the ${tierConfig.maxStocks} asset limit on the ${tierConfig.name} plan. Upgrade to add more.`
      );
      return;
    }

    if (!user) {
      setError('Please sign in to add a stock to your watchlist.');
      return;
    }

    setAdding(true);
    setError(null);

    try {
      const stockData = await fetchRealStockData(symbol);

      const { data, error: insertError } = await supabase
        .from('watchlist')
        .insert({
          user_id: user.id,
          symbol: stockData.symbol,
          company_name: stockData.company_name,
          price: stockData.price,
          change_percent: stockData.change_percent,
          signal: stockData.signal,
          sparkline: stockData.sparkline,
        })
        .select()
        .single();

      if (insertError) {
        console.error('Could not add watchlist item:', insertError);
        setError(`Could not add ${symbol}: ${insertError.message}`);
        setAdding(false);
        return;
      }

      if (!data) {
        setError(`Could not add ${symbol}: the database returned no saved item.`);
        setAdding(false);
        return;
      }

      setWatchlist((prev) => [data as WatchlistItem, ...prev]);
      setSearchQuery('');
      setAdding(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not add this stock.';
      setError(message);
      setAdding(false);
    }
  };

  const handleRemove = async (id: string) => {
    if (!user) {
      setError('Please sign in to remove a stock from your watchlist.');
      return;
    }

    const { error: deleteError } = await supabase
      .from('watchlist')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (deleteError) {
      setError('Could not remove this stock. Please try again.');
      return;
    }

    setWatchlist((prev) => prev.filter((item) => item.id !== id));
  };

  const formatTimeAgo = (date: Date) => {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 5) return 'just now';
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    return date.toLocaleTimeString();
  };

  return (
    <div className="workspace-page mx-auto w-full max-w-[88rem] px-4 py-6 sm:px-6 sm:py-8 lg:px-10 2xl:px-12">
      <section
        className="workspace-panel mb-8 p-5 sm:p-7"
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium">
            {weekend ? (
              <>
                <span className="flex h-2 w-2 rounded-full bg-warning animate-pulse-dot" />
                <span className="flex items-center gap-1.5 rounded-full border border-warning/20 bg-warning/10 px-3 py-1.5 text-warning">
                  <Clock className="h-3.5 w-3.5" /> Market is closed (weekend)
                </span>
              </>
            ) : (
              <>
                <span className="flex h-2 w-2 rounded-full bg-success animate-pulse-dot" />
                <span className="flex items-center gap-1.5 rounded-full border border-success/20 bg-success/10 px-3 py-1.5 text-success">
                  Market is live
                </span>
                {autoRefresh && watchlist.length > 0 && (
                  <span className="flex items-center gap-1.5 rounded-full border border-border/60 bg-background/40 px-3 py-1.5 text-muted-foreground">
                    <Radio className="h-3.5 w-3.5 animate-pulse" />
                    Auto-updating every 5 min
                  </span>
                )}
              </>
            )}
            </div>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Market watch
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
              Your market at a glance. Track the assets you care about and make sense of every move.
            </p>
            <p className="mt-4 max-w-3xl text-xs leading-5 text-muted-foreground/80">
              Quotes may be delayed by the data provider. Daily change compares with the previous close; signals are summaries, not buy or sell advice.
              {lastUpdated && <> Last watchlist refresh: {formatTimeAgo(lastUpdated)}.</>}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <div className="min-w-32 rounded-lg border border-border/70 bg-background/40 px-4 py-3">
              <p className="text-2xl font-semibold tabular-nums">{watchlist.length}</p>
              <p className="mt-1 text-xs text-muted-foreground">Assets tracked</p>
            </div>
            <div className="min-w-32 rounded-lg border border-border/70 bg-background/40 px-4 py-3">
              <p className="text-2xl font-semibold tabular-nums text-success">
                {watchlist.filter((item) => item.change_percent > 0).length}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Moving up today</p>
            </div>
          </div>
        </div>
      </section>

      {recentSymbols.some((symbol) => watchlist.some((item) => item.symbol === symbol)) && (
        <section className="mb-6 flex flex-wrap items-center gap-2" aria-label="Recently viewed assets">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <History className="h-3.5 w-3.5" /> Recent
          </span>
          {recentSymbols
            .map((symbol) => watchlist.find((item) => item.symbol === symbol))
            .filter((item): item is WatchlistItem => Boolean(item))
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openStock(item.symbol)}
                className="rounded-md border border-border/50 bg-card/40 px-3 py-1.5 text-xs font-medium transition-colors hover:border-primary/40 hover:text-primary"
              >
                {item.symbol}
              </button>
            ))}
        </section>
      )}

      {/* Search */}
      <div className="workspace-panel relative z-20 mb-8 p-4 sm:p-6">
        <form onSubmit={handleAddStock} className="flex gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value.toUpperCase());
                setSuggestionsOpen(true);
              }}
              onFocus={() => setSuggestionsOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  if (suggestionsOpen) {
                    setSuggestionsOpen(false);
                  } else {
                    setSearchQuery('');
                  }
                }
              }}
              placeholder="Search stocks, forex, or crypto"
              className="h-12 border-border/60 bg-card/50 pl-12 pr-20 text-base placeholder:text-muted-foreground/60 focus-visible:ring-primary/40"
              disabled={adding}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={suggestionsOpen && activeCategory === 'stocks' && searchQuery.trim().length >= 2}
              aria-controls="stock-search-suggestions"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  setSuggestionsOpen(true);
                  searchInputRef.current?.focus();
                }}
                className="absolute right-12 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <span className="absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded border border-border/60 px-1.5 py-0.5 text-[10px] text-muted-foreground sm:flex">
                <kbd>/</kbd>
                to search
              </span>
            )}
            {suggestionsOpen && activeCategory === 'stocks' && searchQuery.trim().length >= 2 && (
              <div
                id="stock-search-suggestions"
                className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
              >
                {searchingStocks && visibleStockSuggestions.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-muted-foreground">Searching stocks...</p>
                ) : stockSearchError && visibleStockSuggestions.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-destructive">{stockSearchError}</p>
                ) : visibleStockSuggestions.length ? (
                  <>
                    {visibleStockSuggestions.map((suggestion) => (
                    <button
                      key={suggestion.symbol}
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setSearchQuery(suggestion.symbol);
                        setSuggestionsOpen(false);
                      }}
                    >
                      <span className="font-semibold">{suggestion.symbol}</span>
                      <span className="truncate text-xs text-muted-foreground">{suggestion.company_name}</span>
                    </button>
                    ))}
                    {searchingStocks && (
                      <p className="px-3 py-2 text-xs text-muted-foreground">Searching for more stocks...</p>
                    )}
                    {stockSearchError && (
                      <p className="px-3 py-2 text-xs text-destructive">{stockSearchError}</p>
                    )}
                  </>
                ) : (
                  <div className="px-3 py-2">
                    <p className="text-sm text-muted-foreground">No matching stocks found.</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Try a company name or ticker, or press Add to check an exact symbol.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
          <Button
            type="submit"
            size="lg"
            disabled={adding || !searchQuery.trim() || atStockLimit}
            className="h-12 px-6"
          >
            {adding ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                Fetching
              </span>
            ) : atStockLimit ? (
              <span className="flex items-center gap-2">
                <Lock className="h-4 w-4" />
                Limit Reached
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Plus className="h-4 w-4" />
                Add
              </span>
            )}
          </Button>
        </form>

        {/* Usage counter */}
        {!tierLoading && (
          <div className="mt-3 flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Watchlist usage:</span>
            <span className="font-medium">
              {watchlist.length}
              {tierConfig.maxStocks !== null && (
                <span className="text-muted-foreground"> / {tierConfig.maxStocks}</span>
              )}
            </span>
            {tierConfig.maxStocks !== null && (
              <div className="ml-1 h-1.5 w-24 overflow-hidden rounded-full bg-secondary/50">
                <div
                  className={cn('h-full rounded-full transition-all', atStockLimit ? 'bg-error' : 'bg-primary')}
                  style={{
                    width: `${Math.min(100, (watchlist.length / tierConfig.maxStocks) * 100)}%`,
                  }}
                />
              </div>
            )}
            {atStockLimit && (
              <Link href="/plans" className="ml-auto text-primary hover:underline">
                Upgrade for more
              </Link>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Asset category tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Quick add:</span>
          <button
            onClick={() => setActiveCategory('stocks')}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
              activeCategory === 'stocks'
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-border/50 bg-card/40 text-muted-foreground hover:border-primary/30 hover:text-foreground'
            )}
          >
            <BarChart3 className="h-3 w-3" /> Stocks
          </button>
          <button
            onClick={() => setActiveCategory('forex')}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
              activeCategory === 'forex'
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-border/50 bg-card/40 text-muted-foreground hover:border-primary/30 hover:text-foreground'
            )}
          >
            <DollarSign className="h-3 w-3" /> Forex
          </button>
          <button
            onClick={() => setActiveCategory('crypto')}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
              activeCategory === 'crypto'
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-border/50 bg-card/40 text-muted-foreground hover:border-primary/30 hover:text-foreground'
            )}
          >
            <Coins className="h-3 w-3" /> Crypto
          </button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setAutoRefresh((prev) => !prev)}
            className={cn('h-8 gap-1.5', autoRefresh ? 'text-success' : 'text-muted-foreground')}
            title={weekend ? 'Automatic updates resume when the market opens.' : undefined}
          >
            {autoRefresh ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                {weekend ? 'Auto-update on (market closed)' : 'Pause auto-update'}
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Resume auto-update
              </>
            )}
          </Button>
        </div>

        {/* Quick suggestions */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(activeCategory === 'stocks' ? STOCK_SUGGESTIONS : activeCategory === 'forex' ? FOREX_SUGGESTIONS : CRYPTO_SUGGESTIONS).map((ticker) => (
            <button
              key={ticker}
              onClick={() => {
                setSearchQuery(ticker);
                setSuggestionsOpen(activeCategory === 'stocks');
              }}
              className="rounded-md border border-border/50 bg-card/40 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
            >
              {ticker}
            </button>
          ))}
        </div>
      </div>

      {/* Watchlist */}
      <div className="animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Your Watchlist</h2>
            {refreshing && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Updating...
              </span>
            )}
            {!refreshing && lastUpdated && (
              <span className="text-xs text-muted-foreground">
                Updated {formatTimeAgo(lastUpdated)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {watchlist.length > 0 && (
              <>
                <label className="sr-only" htmlFor="watchlist-sort">Sort watchlist</label>
                <select
                  id="watchlist-sort"
                  value={sortBy}
                  onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
                  className="h-8 rounded-md border border-border bg-secondary/30 px-2 text-xs text-foreground"
                >
                  <option value="recent">Recently added</option>
                  <option value="symbol">Symbol A–Z</option>
                  <option value="price-high">Price: high to low</option>
                  <option value="change">Daily change</option>
                </select>
                {(groups.length > 1 || groupFilter !== 'All groups') && (
                  <>
                    <label className="sr-only" htmlFor="watchlist-group">Filter by group</label>
                    <select
                      id="watchlist-group"
                      value={groupFilter}
                      onChange={(event) => setGroupFilter(event.target.value)}
                      className="h-8 rounded-md border border-border bg-secondary/30 px-2 text-xs text-foreground"
                    >
                      <option value="All groups">All groups</option>
                      {groups.map((group) => <option key={group} value={group}>{group}</option>)}
                    </select>
                  </>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-muted-foreground"
                  onClick={() => setShowHidden((current) => !current)}
                  disabled={hiddenSymbols.length === 0}
                >
                  {showHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {showHidden ? 'Hide hidden assets' : `Show hidden (${hiddenSymbols.length})`}
                </Button>
              </>
            )}
            {watchlist.length > 0 && !loading && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleRefresh}
                disabled={refreshing}
                className="h-8 gap-1.5 text-muted-foreground"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
                Refresh
              </Button>
            )}
            <span className="text-sm text-muted-foreground">
              {watchlist.length} {watchlist.length === 1 ? 'asset' : 'assets'}
            </span>
          </div>
        </div>
        {refreshError && (
          <p role="status" className="mb-3 text-xs text-warning">{refreshError}</p>
        )}

        {(priceAlerts.length > 0 || alertError || hasMinimumTier(tier, 'pro')) && (
          <section className="mb-4 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Bell className="h-4 w-4 text-primary" /> Price alerts
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Thresholds are checked when the dashboard refreshes. Keep it open for browser notifications.
                  {quietUntil && quietUntil > Date.now() && ` Quiet until ${new Date(quietUntil).toLocaleTimeString()}.`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {quietUntil && quietUntil > Date.now() ? (
                  <Button size="sm" variant="outline" onClick={endQuietMode}>
                    Resume notifications
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={startQuietMode}>
                    Quiet for 1 hour
                  </Button>
                )}
                {notificationPermission !== 'granted' && (
                  <Button size="sm" variant="outline" onClick={() => void enableBrowserNotifications()}>
                    Enable notifications
                  </Button>
                )}
              </div>
            </div>
            {alertError && <p role="alert" className="mt-2 text-xs text-destructive">{alertError}</p>}
            {priceAlerts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {priceAlerts.map((alert) => (
                  <div key={alert.id} className="flex items-center gap-2 rounded-lg border border-border/60 bg-card/60 px-3 py-2 text-xs">
                    <span className="font-semibold">{alert.symbol}</span>
                    <span>{alert.direction === 'above' ? 'at or above' : 'at or below'} {formatPrice(alert.target_price)}</span>
                    {alert.triggered_at && (
                      <span className="text-success">Reached at {formatPrice(alert.triggered_price ?? alert.target_price)}</span>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${alert.symbol} price alert`}
                      onClick={() => removePriceAlert(alert)}
                      className="ml-1 text-muted-foreground hover:text-destructive"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {editingAlertSymbol && (
          <form
            className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              createPriceAlert(editingAlertSymbol);
            }}
          >
            <div>
              <label className="mb-1 block text-xs font-medium" htmlFor="alert-price">
                Alert price for {editingAlertSymbol}
              </label>
              <Input
                id="alert-price"
                type="number"
                min="0.000001"
                step="any"
                required
                value={alertTarget}
                onChange={(event) => setAlertTarget(event.target.value)}
                className="h-9 w-36"
                placeholder="e.g. 150"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <span className="sr-only">Trigger direction</span>
              <select
                value={alertDirection}
                onChange={(event) => setAlertDirection(event.target.value as 'above' | 'below')}
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
              >
                <option value="above">At or above</option>
                <option value="below">At or below</option>
              </select>
            </label>
            <Button type="submit" size="sm">Save alert</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditingAlertSymbol(null)}>Cancel</Button>
          </form>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-border/40 bg-card/30"
              />
            ))}
          </div>
        ) : watchlist.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/50 bg-card/20 py-20 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/5 ring-1 ring-primary/10">
              <TrendingUp className="h-7 w-7 text-primary/40" />
            </div>
            <p className="text-base font-medium text-muted-foreground">Your watchlist is empty</p>
            <p className="mt-1 text-sm text-muted-foreground/70">
              Search for a stock, forex pair, or crypto above to get started.
            </p>
          </div>
        ) : visibleWatchlist.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/50 bg-card/20 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              {groupFilter !== 'All groups'
                ? `No assets in ${groupFilter}.`
                : watchlist.length ? 'All watchlist assets are hidden.' : 'Your watchlist is empty.'}
            </p>
            {watchlist.length > 0 && (
              groupFilter !== 'All groups' ? (
                <Button variant="link" onClick={() => setGroupFilter('All groups')}>Show all groups</Button>
              ) : (
                <Button variant="link" onClick={() => setShowHidden(true)}>Show hidden assets</Button>
              )
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleWatchlist.map((item) => {
              const isPositive = item.change_percent >= 0;
              const flash = priceFlashes[item.id];
              const category = detectCategory(item.symbol);
              const catBadge =
                category === 'forex' ? (
                  <span className="ml-1 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium text-blue-500 ring-1 ring-blue-500/20">FX</span>
                ) : category === 'crypto' ? (
                  <span className="ml-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 ring-1 ring-amber-500/20">CRYPTO</span>
                ) : null;
              const badgeText = category === 'forex'
                ? item.symbol.slice(0, 6).slice(0, 2)
                : category === 'crypto'
                  ? item.symbol.split('-')[0].slice(0, 2)
                  : item.symbol.slice(0, 2);
              return (
                <div
                  key={item.id}
                  className="group flex cursor-pointer items-center gap-4 rounded-xl border border-border/50 bg-card/40 p-4 transition-all hover:border-primary/30 hover:bg-card/60 animate-fade-in-up"
                  onClick={() => openStock(item.symbol)}
                >
                  {/* Symbol + name */}
                  <div className="flex min-w-0 flex-1 items-center gap-4">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${
                        isPositive
                          ? 'bg-success/10 text-success ring-1 ring-success/20'
                          : 'bg-error/10 text-error ring-1 ring-error/20'
                      }`}
                    >
                      {badgeText}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold tracking-tight flex items-center">
                        {item.symbol}
                        {catBadge}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {item.company_name || '—'}
                      </p>
                      <select
                        aria-label={`Group for ${item.symbol}`}
                        value={item.group_name || 'General'}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          event.stopPropagation();
                          if (event.target.value === '__new_group__') createGroupForItem(item);
                          else void updateItemGroup(item, event.target.value);
                        }}
                        className="mt-1 max-w-32 rounded border border-border/50 bg-secondary/30 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                      >
                        {groups.map((group) => <option key={group} value={group}>{group}</option>)}
                        <option value="__new_group__">+ New group…</option>
                      </select>
                    </div>
                  </div>

                  {/* Sparkline */}
                  <div className="hidden sm:block">
                    <Sparkline data={item.sparkline} isPositive={isPositive} />
                  </div>

                  {/* Price + change */}
                  <div className="text-right">
                    <p
                      className={cn(
                        'rounded px-1 font-semibold tabular-nums transition-colors duration-700',
                        flash?.direction === 'up' && 'bg-success/20 text-success',
                        flash?.direction === 'down' && 'bg-error/20 text-error'
                      )}
                      key={flash?.key}
                    >
                      {formatPrice(item.price)}
                    </p>
                    <p
                      className={`flex items-center justify-end gap-0.5 text-sm tabular-nums ${
                        isPositive ? 'text-success' : 'text-error'
                      }`}
                    >
                      {isPositive ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
                      )}
                      {isPositive ? '+' : ''}
                      {item.change_percent.toFixed(2)}%
                    </p>
                  </div>

                  {/* Signal tag */}
                  <div
                    className={`hidden rounded-md px-3 py-1.5 text-xs font-semibold md:block ${
                      item.signal === 'Bullish'
                        ? 'bg-success/10 text-success ring-1 ring-success/20'
                        : 'bg-error/10 text-error ring-1 ring-error/20'
                    }`}
                  >
                    {item.signal}
                  </div>
                  <span className="hidden text-[10px] text-muted-foreground lg:inline" title="Signal summarizes recent price movement, not a recommendation.">
                    Daily movement
                  </span>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn('h-9 w-9 text-muted-foreground', item.is_favorite && 'text-primary')}
                      aria-label={`${item.is_favorite ? 'Remove' : 'Add'} ${item.symbol} ${item.is_favorite ? 'from' : 'to'} favorites`}
                      title={item.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
                      onClick={(event) => {
                        event.stopPropagation();
                        void toggleFavorite(item);
                      }}
                    >
                      <Star className="h-4 w-4" fill={item.is_favorite ? 'currentColor' : 'none'} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-muted-foreground"
                      aria-label={`Create price alert for ${item.symbol}`}
                      title="Create price alert"
                      onClick={(event) => {
                        event.stopPropagation();
                        requestPriceAlert(item.symbol);
                      }}
                    >
                      <Bell className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-muted-foreground"
                      aria-label={`${hiddenSymbols.includes(item.symbol) ? 'Restore' : 'Hide'} ${item.symbol}`}
                      title={hiddenSymbols.includes(item.symbol) ? 'Restore to watchlist' : 'Hide asset'}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleHidden(item.symbol);
                      }}
                    >
                      {hiddenSymbols.includes(item.symbol)
                        ? <Eye className="h-4 w-4" />
                        : <EyeOff className="h-4 w-4" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-muted-foreground hover:text-error"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemove(item.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    <Link
                      href={`/assistant?stock=${item.symbol}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button size="sm" className="h-9 gap-1.5">
                        Analyze
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-muted-foreground" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {visibleWatchlist.length > 1 && <AssetComparison items={visibleWatchlist} />}

      {/* Stock detail modal */}
      <StockDetailModal
        symbol={selectedSymbol}
        note={watchlist.find((item) => item.symbol === selectedSymbol)?.note ?? ''}
        onSaveNote={saveAssetNote}
        onClose={() => setSelectedSymbol(null)}
      />
      <RiskAssessment
        open={riskAssessmentOpen}
        onComplete={completeRiskAssessment}
        onDismiss={dismissRiskAssessment}
      />
      <FeatureUpgradeDialog
        open={featureUpgradeOpen}
        onOpenChange={setFeatureUpgradeOpen}
        feature="Smart price alerts"
        requiredTier="pro"
      />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AuthGuard>
      <DashboardContent />
    </AuthGuard>
  );
}
