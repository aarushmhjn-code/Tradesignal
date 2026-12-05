const COMPANY_NAMES: Record<string, string> = {
  AAPL: 'Apple Inc.',
  MSFT: 'Microsoft Corporation',
  GOOGL: 'Alphabet Inc.',
  AMZN: 'Amazon.com Inc.',
  NVDA: 'NVIDIA Corporation',
  TSLA: 'Tesla Inc.',
  META: 'Meta Platforms Inc.',
  NFLX: 'Netflix Inc.',
  AMD: 'Advanced Micro Devices',
  INTC: 'Intel Corporation',
  JPM: 'JPMorgan Chase',
  V: 'Visa Inc.',
  JNJ: 'Johnson & Johnson',
  WMT: 'Walmart Inc.',
  DIS: 'Walt Disney Co.',
  BAC: 'Bank of America',
  PFE: 'Pfizer Inc.',
  KO: 'Coca-Cola Co.',
  PEPSI: 'PepsiCo Inc.',
  XOM: 'Exxon Mobil',
  'EURUSD=X': 'Euro / US Dollar',
  'GBPUSD=X': 'British Pound / US Dollar',
  'USDJPY=X': 'US Dollar / Japanese Yen',
  'AUDUSD=X': 'Australian Dollar / US Dollar',
  'USDCAD=X': 'US Dollar / Canadian Dollar',
  'USDCHF=X': 'US Dollar / Swiss Franc',
  'NZDUSD=X': 'New Zealand Dollar / US Dollar',
  'EURGBP=X': 'Euro / British Pound',
  'EURJPY=X': 'Euro / Japanese Yen',
  'GBPJPY=X': 'British Pound / Japanese Yen',
  'BTC-USD': 'Bitcoin / USD',
  'ETH-USD': 'Ethereum / USD',
  'SOL-USD': 'Solana / USD',
  'BNB-USD': 'BNB / USD',
  'XRP-USD': 'XRP / USD',
  'ADA-USD': 'Cardano / USD',
  'DOGE-USD': 'Dogecoin / USD',
  'AVAX-USD': 'Avalanche / USD',
  'DOT-USD': 'Polkadot / USD',
  'LINK-USD': 'Chainlink / USD',
  'MATIC-USD': 'Polygon / USD',
  'LTC-USD': 'Litecoin / USD',
  'BCH-USD': 'Bitcoin Cash / USD',
  'ATOM-USD': 'Cosmos / USD',
  'UNI-USD': 'Uniswap / USD',
};

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

export function generateStockData(symbol: string) {
  const upperSymbol = symbol.toUpperCase();
  const seed = upperSymbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const rand = seededRandom(seed);

  const basePrice = 50 + Math.floor(rand() * 400);
  const changePercent = (rand() - 0.45) * 6;
  const currentPrice = basePrice * (1 + changePercent / 100);

  const sparkline: number[] = [];
  let price = basePrice;
  const volatility = basePrice * 0.015;
  for (let i = 0; i < 20; i++) {
    price += (rand() - 0.5) * volatility;
    sparkline.push(parseFloat(price.toFixed(2)));
  }
  sparkline[sparkline.length - 1] = parseFloat(currentPrice.toFixed(2));

  const signal: 'Bullish' | 'Bearish' = changePercent >= 0 ? 'Bullish' : 'Bearish';
  const companyName = COMPANY_NAMES[upperSymbol] || `${upperSymbol} Corp.`;

  return {
    symbol: upperSymbol,
    company_name: companyName,
    price: parseFloat(currentPrice.toFixed(2)),
    change_percent: parseFloat(changePercent.toFixed(2)),
    signal,
    sparkline,
  };
}
