'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

const MARKET_TERM_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bmarket capitalization\b/gi, 'Company Size'],
  [/\bmarket cap\b/gi, 'Company Size'],
  [/\bp\/e ratio\b/gi, 'Price Rating'],
  [/\bprice[- ]to[- ]earnings ratio\b/gi, 'Price Rating'],
  [/\bvolume\b/gi, 'Trading Activity'],
  [/\bvolatility\b/gi, 'How Much Prices Move'],
  [/\bliquidity\b/gi, 'How Easily It Trades'],
  [/\bdividend yield\b/gi, 'Yearly Cash Payout Compared to Price'],
];

type JargonContextValue = {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  translate: (text: string) => string;
};

const JargonContext = createContext<JargonContextValue>({
  enabled: false,
  setEnabled: () => {},
  translate: (text) => text,
});

export function JargonProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    setEnabled(localStorage.getItem('tradesignal-jargon-translator') === 'true');
  }, []);

  const updateEnabled = useCallback((next: boolean) => {
    setEnabled(next);
    localStorage.setItem('tradesignal-jargon-translator', String(next));
  }, []);

  const translate = useCallback((text: string) => {
    if (!enabled) return text;
    return MARKET_TERM_REPLACEMENTS.reduce(
      (result, [pattern, replacement]) => result.replace(pattern, replacement),
      text
    );
  }, [enabled]);

  return (
    <JargonContext.Provider value={{ enabled, setEnabled: updateEnabled, translate }}>
      {children}
    </JargonContext.Provider>
  );
}

export function useJargon() {
  return useContext(JargonContext);
}
