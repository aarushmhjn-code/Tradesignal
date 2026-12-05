'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/components/auth-provider';
import { PAPER_STARTING_CASH } from '@/lib/paper-trading';

export type PaperHolding = {
  quantity: number;
  average_cost: number;
};

export type PaperTrade = {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  total: number;
  traded_at: string;
};

type PaperAccount = {
  cash: number;
  holdings: Record<string, PaperHolding>;
  trades: PaperTrade[];
};

type TradeResult = { success: true } | { success: false; error: string };

type PaperTradingContextValue = PaperAccount & {
  ready: boolean;
  storageError: string | null;
  buy: (symbol: string, quantity: number, price: number) => TradeResult;
  sell: (symbol: string, quantity: number, price: number) => TradeResult;
};

const createAccount = (): PaperAccount => ({
  cash: PAPER_STARTING_CASH,
  holdings: {},
  trades: [],
});

const PaperTradingContext = createContext<PaperTradingContextValue | null>(null);

function isPaperAccount(value: unknown): value is PaperAccount {
  if (!value || typeof value !== 'object') return false;
  const account = value as Partial<PaperAccount>;
  return Number.isFinite(account.cash) && Number(account.cash) >= 0 &&
    !!account.holdings && typeof account.holdings === 'object' &&
    Array.isArray(account.trades) &&
    Object.values(account.holdings).every((holding) =>
      !!holding && Number.isFinite(holding.quantity) && holding.quantity > 0 &&
      Number.isFinite(holding.average_cost) && holding.average_cost > 0
    ) &&
    account.trades.every((trade) =>
      !!trade && typeof trade.symbol === 'string' &&
      (trade.side === 'buy' || trade.side === 'sell') &&
      Number.isFinite(trade.quantity) && trade.quantity > 0 &&
      Number.isFinite(trade.price) && trade.price > 0 &&
      Number.isFinite(trade.total) && trade.total > 0 &&
      typeof trade.traded_at === 'string'
    );
}

export function PaperTradingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [account, setAccount] = useState<PaperAccount>(createAccount);
  const accountRef = useRef(account);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageWritable, setStorageWritable] = useState(true);
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null);
  const storageKey = user ? `tradesignal-paper-account-${user.id}` : null;

  useEffect(() => {
    setReady(false);
    setStorageError(null);
    setStorageWritable(true);
    if (!storageKey) {
      const emptyAccount = createAccount();
      accountRef.current = emptyAccount;
      setAccount(emptyAccount);
      setLoadedStorageKey(null);
      setReady(true);
      return;
    }

    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === null) {
        const emptyAccount = createAccount();
        accountRef.current = emptyAccount;
        setAccount(emptyAccount);
      } else {
        const parsed: unknown = JSON.parse(saved);
        if (!isPaperAccount(parsed)) throw new Error('Saved paper account has an invalid format.');
        accountRef.current = parsed;
        setAccount(parsed);
      }
      setLoadedStorageKey(storageKey);
    } catch (loadError) {
      console.error('Could not load paper trading account:', loadError);
      const emptyAccount = createAccount();
      accountRef.current = emptyAccount;
      setAccount(emptyAccount);
      setLoadedStorageKey(storageKey);
      setStorageWritable(false);
      setStorageError('Saved paper account could not be loaded. This session starts with a fresh $10,000 balance and will not be saved.');
    } finally {
      setReady(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!ready || !storageKey || loadedStorageKey !== storageKey || !storageWritable) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(account));
    } catch (saveError) {
      console.error('Could not save paper trading account:', saveError);
      setStorageWritable(false);
      setStorageError('Browser storage is unavailable. Paper trades will only remain until you leave this session.');
    }
  }, [account, loadedStorageKey, ready, storageKey, storageWritable]);

  const accountBelongsToCurrentUser = loadedStorageKey === storageKey;
  const accountReady = ready && accountBelongsToCurrentUser;

  const executeTrade = useCallback((
    side: PaperTrade['side'],
    symbol: string,
    quantity: number,
    price: number
  ): TradeResult => {
    const normalizedSymbol = symbol.trim().toUpperCase();
    if (!accountReady) return { success: false, error: 'Your paper account is still loading.' };
    if (!normalizedSymbol || !Number.isFinite(quantity) || quantity <= 0 ||
      !Number.isFinite(price) || price <= 0) {
      return { success: false, error: 'Enter a valid quantity and current price.' };
    }

    const total = quantity * price;
    if (!Number.isFinite(total) || total <= 0) {
      return { success: false, error: 'This order amount is not valid.' };
    }

    const current = accountRef.current;
    const existing = current.holdings[normalizedSymbol];
    if (side === 'buy' && total > current.cash) {
      return { success: false, error: 'Not enough paper cash for this order.' };
    }
    if (side === 'sell' && (!existing || quantity > existing.quantity + 1e-10)) {
      return { success: false, error: 'You do not have enough mock shares to sell.' };
    }

    const holdings = { ...current.holdings };
    if (side === 'buy') {
      const nextQuantity = (existing?.quantity ?? 0) + quantity;
      const nextAverageCost = (
        (existing?.quantity ?? 0) * (existing?.average_cost ?? 0) + total
      ) / nextQuantity;
      holdings[normalizedSymbol] = { quantity: nextQuantity, average_cost: nextAverageCost };
    } else if (existing) {
      const remaining = existing.quantity - quantity;
      if (remaining <= 1e-10) delete holdings[normalizedSymbol];
      else holdings[normalizedSymbol] = { ...existing, quantity: remaining };
    }

    const nextAccount: PaperAccount = {
      cash: side === 'buy' ? current.cash - total : current.cash + total,
      holdings,
      trades: [{
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        symbol: normalizedSymbol,
        side,
        quantity,
        price,
        total,
        traded_at: new Date().toISOString(),
      }, ...current.trades],
    };
    accountRef.current = nextAccount;
    setAccount(nextAccount);
    return { success: true };
  }, [accountReady]);

  const buy = useCallback((symbol: string, quantity: number, price: number) =>
    executeTrade('buy', symbol, quantity, price), [executeTrade]);
  const sell = useCallback((symbol: string, quantity: number, price: number) =>
    executeTrade('sell', symbol, quantity, price), [executeTrade]);

  return (
    <PaperTradingContext.Provider value={{
      ...(accountBelongsToCurrentUser ? account : createAccount()),
      ready: accountReady,
      storageError: accountBelongsToCurrentUser ? storageError : null,
      buy,
      sell,
    }}>
      {children}
    </PaperTradingContext.Provider>
  );
}

export function usePaperTrading() {
  const context = useContext(PaperTradingContext);
  if (!context) throw new Error('usePaperTrading must be used within a PaperTradingProvider.');
  return context;
}
