export type PayoutFrequency = 'monthly' | 'quarterly' | 'semiannual' | 'annual';
export type DividendSetting = {
  user_id: string;
  symbol: string;
  annual_dividend_per_share: number;
  currency: string;
  payout_frequency: PayoutFrequency;
  dividend_growth_percent: number;
};
export type ProjectionYear = {
  year: number;
  dividends: Record<string, number>;
  cumulative: Record<string, number>;
  portfolioValue: Record<string, number>;
  calendar: Record<string, number[]>;
};
export type MarketQuote = { price: number; currency: string };

const FREQUENCY_MONTHS: Record<PayoutFrequency, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

export function createProjection(
  holdings: Array<{ symbol: string; quantity: number }>,
  settings: Record<string, DividendSetting>,
  quotes: Record<string, MarketQuote>,
  now = new Date()
): ProjectionYear[] {
  const nextMonth = (now.getMonth() + 1) % 12;
  const startYear = now.getFullYear() + (nextMonth === 0 ? 1 : 0);
  const years = Array.from({ length: Math.ceil((nextMonth + 60) / 12) }, (_, index) => ({
    year: startYear + index,
    dividends: {} as Record<string, number>,
    cumulative: {} as Record<string, number>,
    portfolioValue: {} as Record<string, number>,
    calendar: {} as Record<string, number[]>,
  }));

  for (const holding of holdings) {
    const setting = settings[holding.symbol];
    const quote = quotes[holding.symbol];
    if (!setting || !quote || quote.currency !== setting.currency ||
        holding.quantity <= 0 || setting.annual_dividend_per_share <= 0) continue;

    let shares = holding.quantity;
    const monthsBetweenPayments = FREQUENCY_MONTHS[setting.payout_frequency];
    const paymentsPerYear = 12 / monthsBetweenPayments;
    for (let offset = 0; offset < 60; offset += 1) {
      const calendarMonth = (nextMonth + offset) % 12;
      const yearIndex = Math.floor((nextMonth + offset) / 12);
      const monthNumber = calendarMonth + 1;
      const yearDividendPerShare = setting.annual_dividend_per_share *
        ((1 + setting.dividend_growth_percent / 100) ** yearIndex);
      if (monthNumber % monthsBetweenPayments === 0) {
        const payout = shares * yearDividendPerShare / paymentsPerYear;
        years[yearIndex].dividends[setting.currency] =
          (years[yearIndex].dividends[setting.currency] || 0) + payout;
        const monthlyPayouts = years[yearIndex].calendar[setting.currency] ||
          (years[yearIndex].calendar[setting.currency] = Array(12).fill(0));
        monthlyPayouts[calendarMonth] += payout;
        shares += payout / quote.price;
      }
      if (calendarMonth === 11) {
        years[yearIndex].portfolioValue[setting.currency] =
          (years[yearIndex].portfolioValue[setting.currency] || 0) + shares * quote.price;
      }
    }
  }

  const cumulative: Record<string, number> = {};
  return years.map((year) => {
    for (const currency of Array.from(new Set([
      ...Object.keys(cumulative),
      ...Object.keys(year.dividends),
      ...Object.keys(year.portfolioValue),
    ]))) {
      cumulative[currency] = (cumulative[currency] || 0) + (year.dividends[currency] || 0);
      year.cumulative[currency] = cumulative[currency];
    }
    return year;
  });
}
