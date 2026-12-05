import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Alpaca credentials — MUST be set via `supabase secrets set ALPACA_API_KEY=... ALPACA_API_SECRET=...`
// DO NOT commit real keys to source or hardcode as fallbacks — keys in this file ship to the deployed edge bundle.
const ALPACA_API_KEY = Deno.env.get("ALPACA_API_KEY") || "";
const ALPACA_API_SECRET = Deno.env.get("ALPACA_API_SECRET") || "";
const ALPACA_BASE = "https://data.alpaca.markets";
const ALPACA_NEWS_BASE = "https://data.alpaca.markets"; // news lives on same v1beta1 endpoint

type AssetCategory = "stocks" | "forex" | "crypto";
type TimeRange = "1d" | "5d" | "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y" | "10y";

const VALID_RANGES: TimeRange[] = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y"];

// Alpaca uses ISO 8601 durations for bars timeframe: 1Min, 5Min, 15Min, 1Hour, 4Hour, 1Day, 1Week, 1Month
interface AlpacaRangeCfg {
  timeframe: string;
  limit: number;
  sparklineCount: number;
}

const RANGE_MAP: Record<TimeRange, AlpacaRangeCfg> = {
  "1d":   { timeframe: "5Min",  limit: 120, sparklineCount: 78 },
  "5d":   { timeframe: "15Min", limit: 180, sparklineCount: 100 },
  "1mo":  { timeframe: "1Day",  limit: 35,  sparklineCount: 22 },
  "3mo":  { timeframe: "1Day",  limit: 80,  sparklineCount: 65 },
  "6mo":  { timeframe: "1Day",  limit: 160, sparklineCount: 130 },
  "1y":   { timeframe: "1Day",  limit: 280, sparklineCount: 252 },
  "2y":   { timeframe: "1Week", limit: 120, sparklineCount: 104 },
  "5y":   { timeframe: "1Week", limit: 300, sparklineCount: 260 },
  "10y":  { timeframe: "1Month", limit: 130, sparklineCount: 120 },
};

// Known name fallbacks (Alpaca doesn't always return full names)
const ASSET_NAMES: Record<string, string> = {
  AAPL: "Apple Inc.",
  MSFT: "Microsoft Corporation",
  GOOGL: "Alphabet Inc.",
  AMZN: "Amazon.com Inc.",
  NVDA: "NVIDIA Corporation",
  TSLA: "Tesla Inc.",
  META: "Meta Platforms Inc.",
  NFLX: "Netflix Inc.",
  AMD: "Advanced Micro Devices",
  INTC: "Intel Corporation",
  JPM: "JPMorgan Chase",
  V: "Visa Inc.",
  JNJ: "Johnson & Johnson",
  WMT: "Walmart Inc.",
  DIS: "Walt Disney Co.",
  BAC: "Bank of America",
  PFE: "Pfizer Inc.",
  KO: "Coca-Cola Co.",
  XOM: "Exxon Mobil",
  "EUR/USD": "Euro / US Dollar",
  "GBP/USD": "British Pound / US Dollar",
  "USD/JPY": "US Dollar / Japanese Yen",
  "AUD/USD": "Australian Dollar / US Dollar",
  "USD/CAD": "US Dollar / Canadian Dollar",
  "USD/CHF": "US Dollar / Swiss Franc",
  "NZD/USD": "New Zealand Dollar / US Dollar",
  "EUR/GBP": "Euro / British Pound",
  "EUR/JPY": "Euro / Japanese Yen",
  "GBP/JPY": "British Pound / Japanese Yen",
  "BTC/USD": "Bitcoin / USD",
  "ETH/USD": "Ethereum / USD",
  "SOL/USD": "Solana / USD",
  "BNB/USD": "BNB / USD",
  "XRP/USD": "XRP / USD",
  "ADA/USD": "Cardano / USD",
  "DOGE/USD": "Dogecoin / USD",
  "AVAX/USD": "Avalanche / USD",
  "DOT/USD": "Polkadot / USD",
  "LINK/USD": "Chainlink / USD",
  "MATIC/USD": "Polygon / USD",
  "LTC/USD": "Litecoin / USD",
  "BCH/USD": "Bitcoin Cash / USD",
};

// Forex pairs use the =X Yahoo format but Alpaca expects EUR/USD
// Crypto pairs use the dash format (BTC-USD) but Alpaca expects BTC/USD
function normalizeSymbolToAlpaca(rawSymbol: string): { symbol: string; category: AssetCategory } {
  const s = rawSymbol.trim().toUpperCase();

  // Forex: EURUSD=X -> EUR/USD
  if (s.endsWith("=X")) {
    const pair = s.slice(0, -2);
    if (pair.length === 6) {
      return { symbol: `${pair.slice(0, 3)}/${pair.slice(3)}`, category: "forex" };
    }
  }
  // Crypto: BTC-USD -> BTC/USD
  if (s.includes("-") && !s.includes("/")) {
    return { symbol: s.replace(/-/g, "/"), category: "crypto" };
  }
  // Otherwise treat as stock
  return { symbol: s, category: "stocks" };
}

function defaultNameFor(symbol: string, originalSymbol: string): string {
  return ASSET_NAMES[symbol] || ASSET_NAMES[originalSymbol] || originalSymbol;
}

function defaultExchangeFor(category: AssetCategory): string {
  switch (category) {
    case "forex":  return "FOREX";
    case "crypto": return "CRYPTO";
    default:       return "NYSE / NASDAQ";
  }
}

function defaultCurrencyFor(symbol: string, category: AssetCategory): string {
  if (category === "forex" || category === "crypto") {
    const parts = symbol.split("/");
    return parts.length === 2 ? parts[1] : "USD";
  }
  return "USD";
}

// ---- Alpaca REST helpers ----
const alpacaHeaders = {
  "APCA-API-KEY-ID": ALPACA_API_KEY,
  "APCA-API-SECRET-KEY": ALPACA_API_SECRET,
  "Accept": "application/json",
};

interface AlpacaBar {
  t: string; // time RFC3339
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  vw?: number;
  n?: number;
}

interface AlpacaQuote {
  t: string;
  ap: number; // ask price
  bp: number; // bid price
  as: number;
  bs: number;
}

interface AlpacaForexRate {
  t: string;
  ap: number;
  bp: number;
  mp: number;
}

interface AlpacaBarResponse {
  bars: AlpacaBar[];
  next_page_token?: string | null;
  symbol?: string;
}

interface AlpacaQuoteResponse {
  quote?: AlpacaQuote;
  quotes?: AlpacaQuote[];
  symbol?: string;
}

interface AlpacaNewsArticle {
  id: number;
  headline: string;
  summary: string;
  author: string | null;
  source: string;
  url: string;
  created_at: string;
  updated_at: string;
  published_at: string;
  symbols: string[];
  images: { url: string; size?: string }[];
  content?: string;
}

interface AlpacaNewsResponse {
  news: AlpacaNewsArticle[];
  next_page_token?: string | null;
}

interface AlpacaLatestQuoteSingleResponse {
  quotes: Record<string, AlpacaQuote>;
}

interface AlpacaAsset {
  symbol: string;
  name: string;
  status: string;
  tradable: boolean;
  class: string;
}

let stockAssetsCache: { assets: AlpacaAsset[]; expiresAt: number } | null = null;
let stockAssetsRequest: Promise<AlpacaAsset[]> | null = null;

async function fetchStockAssets(): Promise<AlpacaAsset[]> {
  if (stockAssetsCache && stockAssetsCache.expiresAt > Date.now()) {
    return stockAssetsCache.assets;
  }
  if (stockAssetsRequest) return stockAssetsRequest;

  stockAssetsRequest = (async () => {
    const urls = [
      "https://api.alpaca.markets/v2/assets?status=active&asset_class=us_equity",
      "https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity",
    ];

    for (const url of urls) {
      const response = await fetch(url, { headers: alpacaHeaders });
      if (!response.ok) continue;
      const assets: unknown = await response.json();
      if (!Array.isArray(assets)) {
        throw new Error("Alpaca returned an invalid stock symbol catalog.");
      }

      const stockAssets = assets.filter((asset): asset is AlpacaAsset =>
        typeof asset?.symbol === "string" &&
        typeof asset?.name === "string" &&
        asset.status === "active" &&
        asset.tradable === true &&
        asset.class === "us_equity"
      );
      stockAssetsCache = { assets: stockAssets, expiresAt: Date.now() + 10 * 60 * 1000 };
      return stockAssets;
    }

    throw new Error("Could not load the stock symbol catalog from Alpaca.");
  })();

  try {
    return await stockAssetsRequest;
  } catch (error) {
    console.error("Alpaca stock symbol catalog error:", error);
    throw error;
  } finally {
    stockAssetsRequest = null;
  }
}

async function searchStocks(prefix: string): Promise<{ symbol: string; company_name: string }[]> {
  const assets = await fetchStockAssets();
  return assets
    .filter((asset) => asset.symbol.startsWith(prefix))
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
    .slice(0, 10)
    .map(({ symbol, name }) => ({ symbol, company_name: name }));
}

function dateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  // Return ISO date (YYYY-MM-DD) for Alpaca start param
  return d.toISOString().slice(0, 10);
}

function dateYearsAgo(years: number): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 10);
}

const RANGE_START_DAYS: Record<TimeRange, string> = {
  "1d":  dateDaysAgo(1),
  "5d":  dateDaysAgo(6),
  "1mo": dateDaysAgo(40),
  "3mo": dateDaysAgo(100),
  "6mo": dateDaysAgo(190),
  "1y":  dateDaysAgo(380),
  "2y":  dateYearsAgo(2),
  "5y":  dateYearsAgo(5),
  "10y": dateYearsAgo(10),
};

interface MarketData {
  price: number;
  changePercent: number;
  changeAmount: number;
  companyName: string;
  sparkline: number[];
  chartData: { time: number; close: number; open: number; high: number; low: number; volume: number }[];
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  marketCap: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  currency: string;
  exchange: string;
  previousClose: number | null;
  news: {
    id: string;
    headline: string;
    summary: string;
    author: string | null;
    source: string;
    url: string;
    published_at: string;
    image_url: string | null;
  }[];
}

function barsBasePath(category: AssetCategory): string {
  if (category === "stocks") return `${ALPACA_BASE}/v2/stocks/bars`;
  if (category === "crypto") return `${ALPACA_BASE}/v1beta3/crypto/us/bars`;
  return `${ALPACA_BASE}/v1beta1/forex/rates`;
}

function quotesLatestPath(category: AssetCategory): string {
  if (category === "stocks") return `${ALPACA_BASE}/v2/stocks/quotes/latest`;
  if (category === "crypto") return `${ALPACA_BASE}/v1beta3/crypto/us/latest/quotes`;
  return `${ALPACA_BASE}/v1beta1/forex/latest/rates`;
}

function forexPair(symbol: string): string {
  return symbol.replace(/\//g, "");
}

function forexRatesToBars(rates: unknown, apiSymbol: string): AlpacaBar[] {
  if (!rates || typeof rates !== "object") return [];
  const ratesBySymbol = rates as Record<string, AlpacaForexRate[]>;
  const rows = ratesBySymbol[apiSymbol] || Object.values(ratesBySymbol)[0];
  if (!Array.isArray(rows)) return [];

  return rows.map((rate) => ({
    t: rate.t,
    o: rate.mp,
    h: rate.ap,
    l: rate.bp,
    c: rate.mp,
    v: 0,
  }));
}

async function fetchYahooForexData(
  symbol: string,
  range: TimeRange
): Promise<{ bars: AlpacaBar[]; price: number | null }> {
  const rangeConfig: Record<TimeRange, { range: string; interval: string }> = {
    "1d": { range: "1d", interval: "5m" },
    "5d": { range: "5d", interval: "15m" },
    "1mo": { range: "1mo", interval: "1d" },
    "3mo": { range: "3mo", interval: "1d" },
    "6mo": { range: "6mo", interval: "1d" },
    "1y": { range: "1y", interval: "1d" },
    "2y": { range: "2y", interval: "1wk" },
    "5y": { range: "5y", interval: "1wk" },
    "10y": { range: "10y", interval: "1mo" },
  };
  const yahooSymbol = `${symbol.replace(/\//g, "")}=X`;
  const cfg = rangeConfig[range];

  try {
    const resp = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}` +
      `?range=${cfg.range}&interval=${cfg.interval}`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!resp.ok) {
      console.error(`Yahoo Finance Forex error (${yahooSymbol}): ${resp.status}`);
      return { bars: [], price: null };
    }

    const json = await resp.json();
    const result = json?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    const bars = timestamps.flatMap((timestamp, index) => {
      const close = quote?.close?.[index];
      if (!Number.isFinite(close) || close <= 0) return [];
      return [{
        t: new Date(timestamp * 1000).toISOString(),
        o: Number.isFinite(quote.open?.[index]) ? quote.open[index] : close,
        h: Number.isFinite(quote.high?.[index]) ? quote.high[index] : close,
        l: Number.isFinite(quote.low?.[index]) ? quote.low[index] : close,
        c: close,
        v: quote.volume?.[index] ?? 0,
      }];
    });
    const marketPrice = result?.meta?.regularMarketPrice;
    return {
      bars,
      price: Number.isFinite(marketPrice) && marketPrice > 0 ? marketPrice : null,
    };
  } catch (err) {
    console.error(`Yahoo Finance Forex fetch error (${yahooSymbol}):`, err);
    return { bars: [], price: null };
  }
}

async function fetchYahooCryptoData(
  symbol: string,
  range: TimeRange
): Promise<{ bars: AlpacaBar[]; price: number | null }> {
  const rangeConfig: Record<TimeRange, { range: string; interval: string }> = {
    "1d": { range: "1d", interval: "5m" },
    "5d": { range: "5d", interval: "15m" },
    "1mo": { range: "1mo", interval: "1d" },
    "3mo": { range: "3mo", interval: "1d" },
    "6mo": { range: "6mo", interval: "1d" },
    "1y": { range: "1y", interval: "1d" },
    "2y": { range: "2y", interval: "1wk" },
    "5y": { range: "5y", interval: "1wk" },
    "10y": { range: "10y", interval: "1mo" },
  };
  const cfg = rangeConfig[range];
  const yahooSymbol = symbol.replace("/", "-");

  try {
    const resp = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}` +
      `?range=${cfg.range}&interval=${cfg.interval}`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!resp.ok) {
      console.error(`Yahoo Finance crypto error (${yahooSymbol}): ${resp.status}`);
      return { bars: [], price: null };
    }

    const json = await resp.json();
    const result = json?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    const bars = timestamps.flatMap((timestamp, index) => {
      const close = quote?.close?.[index];
      if (!Number.isFinite(close) || close <= 0) return [];
      return [{
        t: new Date(timestamp * 1000).toISOString(),
        o: Number.isFinite(quote.open?.[index]) ? quote.open[index] : close,
        h: Number.isFinite(quote.high?.[index]) ? quote.high[index] : close,
        l: Number.isFinite(quote.low?.[index]) ? quote.low[index] : close,
        c: close,
        v: quote.volume?.[index] ?? 0,
      }];
    });
    const marketPrice = result?.meta?.regularMarketPrice;
    return {
      bars,
      price: Number.isFinite(marketPrice) && marketPrice > 0 ? marketPrice : null,
    };
  } catch (err) {
    console.error(`Yahoo Finance crypto fetch error (${yahooSymbol}):`, err);
    return { bars: [], price: null };
  }
}

async function fetchBars(symbol: string, category: AssetCategory, range: TimeRange): Promise<AlpacaBar[]> {
  const cfg = RANGE_MAP[range];
  const start = RANGE_START_DAYS[range];
  const isForex = category === "forex";
  const isCrypto = category === "crypto";
  const apiSymbol = isForex ? forexPair(symbol) : symbol;
  const symbolsParam = isForex ? "currency_pairs" : "symbols";
  const timeframe = isForex ? (cfg.timeframe === "1Day" ? "1Day" : "1Min") : cfg.timeframe;

  let url =
    `${barsBasePath(category)}` +
    `?${symbolsParam}=${encodeURIComponent(apiSymbol)}` +
    `&timeframe=${timeframe}` +
    `&start=${encodeURIComponent(start)}` +
    `&limit=${cfg.limit}` +
    `&sort=asc`;
  if (category === "stocks") url += "&feed=iex";

  try {
    const resp = await fetch(url, { headers: alpacaHeaders });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      console.error(`Alpaca bars error (${symbol} ${range}): ${resp.status} ${txt.slice(0, 200)}`);
      return [];
    }
    const json = await resp.json();
    let bars: AlpacaBar[] = [];
    if (Array.isArray(json.bars)) {
      bars = json.bars;
    } else if (json.bars && typeof json.bars === "object") {
      const barsObj = json.bars as Record<string, AlpacaBar[]>;
      const found = barsObj[symbol] || Object.values(barsObj)[0];
      if (Array.isArray(found)) bars = found;
    } else if (json.rates && typeof json.rates === "object") {
      bars = forexRatesToBars(json.rates, apiSymbol);
    } else {
      const perSym = json as Record<string, AlpacaBarResponse>;
      const found = perSym[symbol] || Object.values(perSym)[0];
      if (found && Array.isArray(found.bars)) bars = found.bars;
    }
    return bars;
  } catch (err) {
    console.error("Alpaca bars fetch error:", err);
    return [];
  }
}

async function fetchLatestPrice(symbol: string, category: AssetCategory): Promise<{ price: number | null; previousClose: number | null }> {
  const isForex = category === "forex";
  const apiSymbol = isForex ? forexPair(symbol) : symbol;
  const symbolsParam = isForex ? "currency_pairs" : "symbols";
  const url = `${quotesLatestPath(category)}?${symbolsParam}=${encodeURIComponent(apiSymbol)}`;
  try {
    const resp = await fetch(url, { headers: alpacaHeaders });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      console.error(`Alpaca quote error (${symbol}): ${resp.status} ${txt.slice(0, 200)}`);
      return { price: null, previousClose: null };
    }
    const json = await resp.json();
    const quotes = json.quotes || json.rates || {};
    const quote = quotes[apiSymbol] || quotes[symbol] || Object.values(quotes)[0];
    if (!quote) return { price: null, previousClose: null };
    const price = quote.ap !== undefined && quote.bp !== undefined
      ? (quote.ap + quote.bp) / 2
      : quote.c !== undefined ? quote.c : quote.b !== undefined && quote.a !== undefined ? (quote.a + quote.b) / 2 : null;
    if (price === null) return { price: null, previousClose: null };
    return { price: parseFloat(price.toFixed(6)), previousClose: null };
  } catch (err) {
    console.error("Alpaca quote fetch error:", err);
    return { price: null, previousClose: null };
  }
}

async function fetchLatestSnapshot(
  symbol: string,
  category: AssetCategory,
  bars: AlpacaBar[],
  fallbackPrice: number | null = null
): Promise<{
  latest: number | null;
  prev: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
}> {
  // If we can't get realtime quote, fall back to latest bar
  const lastBar = bars[bars.length - 1];
  let latestFromQuote = fallbackPrice;
  if (category !== "stocks") {
    if (latestFromQuote === null) {
      const q = await fetchLatestPrice(symbol, category);
      latestFromQuote = q.price;
    }
  }

  // For stocks we can use v2/stocks/{symbol}/snapshot to get prev close / 52w
  let prev: number | null = null;
  let dayHigh: number | null = null;
  let dayLow: number | null = null;
  let volume: number | null = null;

  // Derive from bars first (works for all categories)
  if (bars.length >= 2) {
    prev = bars[bars.length - 2].c;
  }
  // For 1d range, all bars together are today: compute today's high/low/volume
  if (bars.length > 0) {
    if (category === "stocks") {
      // last bar day aggregated not always available, compute from bars set
      const latestDay = new Date(bars[bars.length - 1].t).toDateString();
      const todayBars = bars.filter((b) => new Date(b.t).toDateString() === latestDay);
      if (todayBars.length > 0) {
        dayHigh = Math.max(...todayBars.map((b) => b.h));
        dayLow = Math.min(...todayBars.map((b) => b.l));
        volume = todayBars.reduce((a, b) => a + b.v, 0);
      }
    } else {
      dayHigh = bars[bars.length - 1].h;
      dayLow = bars[bars.length - 1].l;
      volume = bars[bars.length - 1].v;
    }
  }

  return {
    latest: latestFromQuote ?? lastBar?.c ?? null,
    prev,
    dayHigh,
    dayLow,
    volume,
  };
}

async function fetchFiftyTwoWeekRange(symbol: string, category: AssetCategory): Promise<{ hi: number | null; lo: number | null }> {
  const year = dateYearsAgo(1);
  const isForex = category === "forex";
  const apiSymbol = isForex ? forexPair(symbol) : symbol;
  const symbolsParam = isForex ? "currency_pairs" : "symbols";
  const url =
    `${barsBasePath(category)}?${symbolsParam}=${encodeURIComponent(apiSymbol)}` +
    `&timeframe=1Week&start=${year}&limit=60&sort=asc` +
    (category === "stocks" ? "&feed=iex" : "");
  try {
    const resp = await fetch(url, { headers: alpacaHeaders });
    if (!resp.ok) return { hi: null, lo: null };
    const json = await resp.json();
    let bars: AlpacaBar[] = [];
    if (Array.isArray(json.bars)) {
      bars = json.bars;
    } else if (json.bars && typeof json.bars === "object") {
      const barsObj = json.bars as Record<string, AlpacaBar[]>;
      const found = barsObj[symbol] || Object.values(barsObj)[0];
      if (Array.isArray(found)) bars = found;
    } else if (json.rates && typeof json.rates === "object") {
      bars = forexRatesToBars(json.rates, apiSymbol);
    } else {
      const perSym = json as Record<string, AlpacaBarResponse>;
      const found = perSym[symbol] || Object.values(perSym)[0];
      if (found && Array.isArray(found.bars)) bars = found.bars;
    }
    if (bars.length === 0) return { hi: null, lo: null };
    const hi = Math.max(...bars.map((b) => b.h));
    const lo = Math.min(...bars.map((b) => b.l));
    return { hi, lo };
  } catch {
    return { hi: null, lo: null };
  }
}

async function fetchNews(symbol: string, originalSymbol: string, category: AssetCategory): Promise<MarketData["news"]> {
  // Alpaca News v1beta1 — works for stock symbols. For crypto/forex we fetch anyway but may get no results.
  // Try both the Alpaca-normalized symbol and the original (so BTC-USD works as news filter)
  const syms = new Set<string>();
  syms.add(symbol.replace(/\//g, "")); // EURUSD
  syms.add(symbol.replace(/\//g, "-")); // EUR-USD
  syms.add(originalSymbol);
  syms.add(symbol);
  // For stocks, news expects plain ticker
  const newsSymbols: string[] = category === "stocks" ? [symbol] : [originalSymbol, symbol.replace(/\//g, "-")];
  const querySym = newsSymbols[0];
  const url =
    `${ALPACA_NEWS_BASE}/v1beta1/news?symbols=${encodeURIComponent(querySym)}&limit=10&sort=desc&include_content=false`;
  try {
    const resp = await fetch(url, { headers: alpacaHeaders });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      console.error(`Alpaca news error (${querySym}): ${resp.status} ${txt.slice(0, 200)}`);
      return [];
    }
    const json: AlpacaNewsResponse = await resp.json();
    const list = json.news || [];
    return list.map((a) => ({
      id: String(a.id),
      headline: a.headline,
      summary: a.summary?.length > 4 ? a.summary : "",
      author: a.author || null,
      source: a.source || "Unknown",
      url: a.url,
      published_at: a.published_at || a.created_at,
      image_url: a.images?.[0]?.url || null,
    }));
  } catch (err) {
    console.error("Alpaca news fetch error:", err);
    return [];
  }
}

async function fetchAlpacaData(rawSymbol: string, range: TimeRange): Promise<MarketData | null> {
  const { symbol, category } = normalizeSymbolToAlpaca(rawSymbol);
  const cfg = RANGE_MAP[range];

  const bars = await fetchBars(symbol, category, range);
  let fallbackPrice: number | null = null;
  if (bars.length === 0) {
    if (category === "forex") {
      const yahooData = await fetchYahooForexData(symbol, range);
      bars.push(...yahooData.bars);
      fallbackPrice = yahooData.price;
    } else if (category === "crypto") {
      const yahooData = await fetchYahooCryptoData(symbol, range);
      bars.push(...yahooData.bars);
      fallbackPrice = yahooData.price;
    }
  }

  if (bars.length === 0) {
    const quote = await fetchLatestPrice(symbol, category);
    fallbackPrice ??= quote.price;
    if (fallbackPrice === null || fallbackPrice <= 0) {
      console.error(`No bars or latest quote returned for ${rawSymbol} (alpaca: ${symbol})`);
      return null;
    }
    bars.push({
      t: new Date().toISOString(),
      o: fallbackPrice,
      h: fallbackPrice,
      l: fallbackPrice,
      c: fallbackPrice,
      v: 0,
    });
  }

  const snap = await fetchLatestSnapshot(symbol, category, bars, fallbackPrice);
  const currentPrice = snap.latest ?? bars[bars.length - 1].c;
  if (currentPrice === 0) {
    console.error(`Price is 0 for ${rawSymbol}`);
    return null;
  }

  const previousClose = snap.prev ?? (bars.length >= 2 ? bars[bars.length - 2].c : null);
  let changePercent = 0;
  let changeAmount = 0;
  if (previousClose && previousClose > 0) {
    changeAmount = currentPrice - previousClose;
    changePercent = (changeAmount / previousClose) * 100;
  }

  const closes = bars.map((b) => b.c);
  const sparkline = closes
    .slice(-cfg.sparklineCount)
    .map((v) => parseFloat(v.toFixed(currentPrice >= 1 ? 2 : 6)));

  const chartData: MarketData["chartData"] = bars.map((b) => {
    const ts = Math.floor(new Date(b.t).getTime() / 1000);
    const dec = currentPrice >= 1 ? 2 : 6;
    return {
      time: ts,
      close: parseFloat(b.c.toFixed(dec)),
      open: parseFloat(b.o.toFixed(dec)),
      high: parseFloat(b.h.toFixed(dec)),
      low: parseFloat(b.l.toFixed(dec)),
      volume: b.v ?? 0,
    };
  });

  const fiftyTwoWeek = await fetchFiftyTwoWeekRange(symbol, category);
  const news = await fetchNews(symbol, rawSymbol, category);

  return {
    price: parseFloat(currentPrice.toFixed(currentPrice >= 1 ? 2 : 6)),
    changePercent: parseFloat(changePercent.toFixed(2)),
    changeAmount: parseFloat(changeAmount.toFixed(currentPrice >= 1 ? 2 : 6)),
    companyName: defaultNameFor(symbol, rawSymbol),
    sparkline,
    chartData,
    dayHigh: snap.dayHigh,
    dayLow: snap.dayLow,
    volume: snap.volume,
    marketCap: null, // Alpaca data API doesn't include market cap (requires Broker API assets endpoint w/ plan)
    fiftyTwoWeekHigh: fiftyTwoWeek.hi,
    fiftyTwoWeekLow: fiftyTwoWeek.lo,
    currency: defaultCurrencyFor(symbol, category),
    exchange: defaultExchangeFor(category),
    previousClose: previousClose ? parseFloat(previousClose.toFixed(currentPrice >= 1 ? 2 : 6)) : null,
    news,
  };
}

const MARKET_DATA_CACHE_TTL = 60 * 1000;
const MAX_MARKET_DATA_CACHE_ENTRIES = 100;
const marketDataCache = new Map<string, { data: MarketData; expiresAt: number }>();
const pendingMarketData = new Map<string, Promise<MarketData | null>>();

async function fetchCachedAlpacaData(rawSymbol: string, range: TimeRange): Promise<MarketData | null> {
  const { symbol } = normalizeSymbolToAlpaca(rawSymbol);
  const key = `${symbol}:${range}`;
  const cached = marketDataCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  if (cached) marketDataCache.delete(key);

  const pending = pendingMarketData.get(key);
  if (pending) return pending;

  const request = fetchAlpacaData(rawSymbol, range).then((data) => {
    if (data) {
      if (marketDataCache.size >= MAX_MARKET_DATA_CACHE_ENTRIES) {
        const oldestKey = marketDataCache.keys().next().value;
        if (oldestKey) marketDataCache.delete(oldestKey);
      }
      marketDataCache.set(key, { data, expiresAt: Date.now() + MARKET_DATA_CACHE_TTL });
    }
    return data;
  }).finally(() => {
    pendingMarketData.delete(key);
  });

  pendingMarketData.set(key, request);
  return request;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  // Runtime key guard — fail fast with a clear error if secrets weren't set
  if (!ALPACA_API_KEY || !ALPACA_API_SECRET) {
    console.error(
      "stock-data edge function: ALPACA_API_KEY / ALPACA_API_SECRET are empty. " +
      "Run: supabase secrets set ALPACA_API_KEY=... ALPACA_API_SECRET=..."
    );
    return newResponse(corsHeaders, 500, {
      error:
        "Server configuration error: Alpaca API keys are missing on the backend. " +
        "Run `supabase secrets set ALPACA_API_KEY=... ALPACA_API_SECRET=...` and redeploy `stock-data`.",
    });
  }

  try {
    const url = new URL(req.url);
    const search = url.searchParams.get("search")?.trim().toUpperCase();
    if (search !== undefined && search !== null) {
      if (!/^[A-Z0-9.]{2,10}$/.test(search)) {
        return newResponse(corsHeaders, 400, { error: "Enter at least two letters or numbers to search stocks." });
      }
      return newResponse(corsHeaders, 200, { results: await searchStocks(search) });
    }

    const symbol = url.searchParams.get("symbol") || (await req.json().catch(() => ({})))?.symbol;
    const rawRange = url.searchParams.get("range") || (await req.json().catch(() => ({})))?.range;
    const range: TimeRange = VALID_RANGES.includes(rawRange as TimeRange) ? (rawRange as TimeRange) : "3mo";

    if (!symbol) {
      return new Response(
        JSON.stringify({ error: "Symbol is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const upperSymbol = String(symbol).toUpperCase().trim();
    const data = await fetchCachedAlpacaData(upperSymbol, range);

    if (!data) {
      return new Response(
        JSON.stringify({ error: `Could not find data for "${upperSymbol}". Please check the ticker symbol.` }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const signal: "Bullish" | "Bearish" = data.changePercent >= 0 ? "Bullish" : "Bearish";

    return newResponse(corsHeaders, 200, {
      symbol: upperSymbol,
      company_name: data.companyName,
      price: data.price,
      change_percent: data.changePercent,
      change_amount: data.changeAmount,
      signal,
      sparkline: data.sparkline,
      chart_data: data.chartData,
      day_high: data.dayHigh,
      day_low: data.dayLow,
      volume: data.volume,
      market_cap: data.marketCap,
      fifty_two_week_high: data.fiftyTwoWeekHigh,
      fifty_two_week_low: data.fiftyTwoWeekLow,
      currency: data.currency,
      exchange: data.exchange,
      previous_close: data.previousClose,
      news: data.news,
    });
  } catch (err) {
    console.error("Edge function error:", err);
    return newResponse(corsHeaders, 500, { error: "An unexpected error occurred. Please try again." });
  }
});

function newResponse(
  cors: typeof corsHeaders,
  status: number,
  body: unknown
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
