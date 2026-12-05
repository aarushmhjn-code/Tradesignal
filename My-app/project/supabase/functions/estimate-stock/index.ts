import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// ---- Secrets (MUST be set via `supabase secrets set ...`) ----
const ALPACA_API_KEY    = Deno.env.get("ALPACA_API_KEY") || "";
const ALPACA_API_SECRET = Deno.env.get("ALPACA_API_SECRET") || "";
const GROQ_API_KEY      = Deno.env.get("GROQ_API_KEY") || "";
const SUPABASE_URL      = Deno.env.get("SUPABASE_URL") || "";
const PUBLISHABLE_KEY = Deno.env.get("PUBLISHABLE_KEY") || "";
// Alternatively, use service_role when available — but a publishable key with user-token authorization and RLS is fine since we
// impersonate the user via the Authorization bearer token passed from the client.

const ALPACA_BASE = "https://data.alpaca.markets";

type AssetCategory = "stocks" | "forex" | "crypto";
type Direction = "Bullish" | "Bearish" | "Sideways";

interface ForecastDay {
  day_index: number; // 1..30
  date: string;      // YYYY-MM-DD
  price: number;
}

interface EstimatePayload {
  id: string;
  symbol: string;
  estimate_date: string;
  input_price: number;
  direction: Direction;
  target_price_end: number;
  target_high_30d: number;
  target_low_30d: number;
  confidence: number;
  rationale: string;
  forecast: ForecastDay[];
  created_at: string;
  already_generated_today: boolean;
  estimates_used_today: number;
  estimates_limit_per_day: number;
}

function newResponse<T>(status: number, body: T): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---- Symbol classification (matches stock-data/index.ts) ----
function normalizeSymbolToAlpaca(rawSymbol: string): { symbol: string; category: AssetCategory } {
  const s = rawSymbol.trim().toUpperCase();
  if (s.endsWith("=X")) {
    const pair = s.slice(0, -2);
    if (pair.length === 6) return { symbol: `${pair.slice(0, 3)}/${pair.slice(3)}`, category: "forex" };
  }
  if (s.includes("-") && !s.includes("/")) return { symbol: s.replace(/-/g, "/"), category: "crypto" };
  return { symbol: s, category: "stocks" };
}

// ---- Alpaca REST helpers ----
const alpacaHeaders = {
  "APCA-API-KEY-ID": ALPACA_API_KEY,
  "APCA-API-SECRET-KEY": ALPACA_API_SECRET,
  "Accept": "application/json",
};

interface AlpacaBar {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}
interface AlpacaBarResponse {
  bars: AlpacaBar[];
  next_page_token?: string | null;
}
interface AlpacaPriceQuote {
  t?: string;
  ap?: number;
  bp?: number;
  mp?: number;
}
interface AlpacaMarketDataResponse {
  bars?: AlpacaBar[] | Record<string, AlpacaBar[]>;
  rates?: Record<string, AlpacaPriceQuote[]>;
  [key: string]: unknown;
}

function dateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}
function dateDaysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}
function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

async function fetch90DayBars(rawSymbol: string): Promise<{
  symbol: string;
  category: AssetCategory;
  bars: AlpacaBar[];
  spotPrice: number | null;
}> {
  const { symbol, category } = normalizeSymbolToAlpaca(rawSymbol);
  const isForex = category === "forex";
  const apiSymbol = isForex ? symbol.replace(/\//g, "") : symbol;
  const start = dateDaysAgo(95);
  const basePath =
    category === "stocks" ? `${ALPACA_BASE}/v2/stocks/bars` :
    category === "crypto" ? `${ALPACA_BASE}/v1beta3/crypto/us/bars` :
    `${ALPACA_BASE}/v1beta1/forex/rates`;
  const url =
    `${basePath}` +
    `?${isForex ? "currency_pairs" : "symbols"}=${encodeURIComponent(apiSymbol)}` +
    `&timeframe=1Day` +
    `&start=${encodeURIComponent(start)}` +
    `&limit=110` +
    `&sort=asc`;
  const marketDataUrl = category === "stocks" ? `${url}&feed=iex` : url;

  try {
    const resp = await fetch(marketDataUrl, { headers: alpacaHeaders });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      console.error(`estimate-stock: Alpaca bars fetch failed ${resp.status}: ${txt.slice(0, 200)}`);
      if (category === "crypto") {
        const yahooData = await fetchYahooCryptoData(rawSymbol);
        if (yahooData.bars.length >= 2) {
          return { symbol, category, bars: yahooData.bars, spotPrice: yahooData.price };
        }
      }
      return { symbol, category, bars: [], spotPrice: null };
    }
    const json = await resp.json() as AlpacaMarketDataResponse;
    let bars: AlpacaBar[] = [];
    if (isForex && json.rates) {
      const rates = json.rates[apiSymbol] || Object.values(json.rates)[0] || [];
      bars = rates.flatMap((rate) => {
        const close = rate.mp ?? (
          typeof rate.ap === "number" && typeof rate.bp === "number"
            ? (rate.ap + rate.bp) / 2
            : NaN
        );
        if (!Number.isFinite(close) || close <= 0 || !rate.t) return [];
        return [{
          t: rate.t,
          o: close,
          h: rate.ap && rate.ap > 0 ? rate.ap : close,
          l: rate.bp && rate.bp > 0 ? rate.bp : close,
          c: close,
          v: 0,
        }];
      });
    } else if (Array.isArray(json.bars)) {
      bars = json.bars;
    } else {
      const barsObj = json.bars as Record<string, AlpacaBar[]> | undefined;
      if (barsObj && typeof barsObj === "object" && !Array.isArray(barsObj)) {
        const found = barsObj[symbol] || Object.values(barsObj)[0];
        if (Array.isArray(found)) bars = found;
      } else {
        const perSym = json as Record<string, AlpacaBarResponse>;
        const found = perSym[symbol] || Object.values(perSym)[0];
        if (found && Array.isArray(found.bars)) bars = found.bars;
      }
    }
    if (category === "crypto" && bars.length < 2) {
      const yahooData = await fetchYahooCryptoData(rawSymbol);
      if (yahooData.bars.length >= 2) {
        return { symbol, category, bars: yahooData.bars, spotPrice: yahooData.price };
      }
    }
    return { symbol, category, bars, spotPrice: null };
  } catch (err) {
    console.error("estimate-stock: Alpaca bars network error:", err);
    if (category === "crypto") {
      const yahooData = await fetchYahooCryptoData(rawSymbol);
      if (yahooData.bars.length >= 2) {
        return { symbol, category, bars: yahooData.bars, spotPrice: yahooData.price };
      }
    }
    return { symbol, category, bars: [], spotPrice: null };
  }
}

async function fetchYahooCryptoData(symbol: string): Promise<{ bars: AlpacaBar[]; price: number | null }> {
  const yahooSymbol = symbol.trim().toUpperCase().replace("/", "-");
  try {
    const response = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=3mo&interval=1d`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!response.ok) {
      console.error(`estimate-stock: Yahoo Finance crypto request failed ${response.status}`);
      return { bars: [], price: null };
    }

    const json = await response.json();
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
    console.error("estimate-stock: Yahoo Finance crypto fetch failed:", err);
    return { bars: [], price: null };
  }
}

async function fetchLatestSpotPrice(symbol: string, category: AssetCategory): Promise<number | null> {
  if (category === "stocks") return null;

  const isCrypto = category === "crypto";
  const apiSymbol = isCrypto ? symbol : symbol.replace(/\//g, "");
  const url = isCrypto
    ? `${ALPACA_BASE}/v1beta3/crypto/us/latest/quotes?symbols=${encodeURIComponent(apiSymbol)}`
    : `${ALPACA_BASE}/v1beta1/forex/latest/rates?currency_pairs=${encodeURIComponent(apiSymbol)}`;

  try {
    const resp = await fetch(url, { headers: alpacaHeaders });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      console.error(`estimate-stock: latest ${category} quote failed ${resp.status}: ${txt.slice(0, 200)}`);
      return null;
    }

    const json = await resp.json() as {
      quotes?: Record<string, AlpacaPriceQuote>;
      rates?: Record<string, AlpacaPriceQuote>;
    };
    const quoteRows = isCrypto ? json.quotes : json.rates;
    const quote = quoteRows?.[apiSymbol] || Object.values(quoteRows || {})[0];
    if (!quote) return null;

    const midpoint = typeof quote.ap === "number" && Number.isFinite(quote.ap) &&
      typeof quote.bp === "number" && Number.isFinite(quote.bp)
      ? (quote.ap + quote.bp) / 2
      : typeof quote.mp === "number" && Number.isFinite(quote.mp) ? quote.mp : null;
    return midpoint !== null && midpoint > 0 ? midpoint : null;
  } catch (err) {
    console.error(`estimate-stock: latest ${category} quote network error:`, err);
    return null;
  }
}

// ---- Supabase helpers (client-side JWT impersonation of the caller) ----
async function supabaseFetch<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const url = `${SUPABASE_URL}/rest/v1${path}`;
  const resp = await fetch(url, {
    ...init,
    headers: {
      "apikey": PUBLISHABLE_KEY,
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation",
      ...(init.headers || {}),
    },
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    console.error(`estimate-stock: Supabase ${path} ${resp.status}: ${txt.slice(0, 300)}`);
    throw new Error(`Supabase request failed (${resp.status})`);
  }
  const ct = resp.headers.get("content-type") || "";
  return ct.includes("application/json") ? await resp.json() : undefined as unknown as T;
}

interface EstimatorUsage {
  allowed: boolean;
  estimates_used_today: number;
  daily_limit: number;
}

interface EstimatorAttempt {
  allowed: boolean;
  attempts_used_today: number;
  daily_attempt_limit: number;
}

interface EstimateRow {
  id: string;
  symbol: string;
  estimate_date: string;
  input_price: number;
  direction: Direction;
  target_price_end: number;
  target_high_30d: number;
  target_low_30d: number;
  confidence: number;
  rationale: string;
  forecast: ForecastDay[];
  created_at: string;
}

async function getEstimatorUsage(token: string, consume: boolean): Promise<EstimatorUsage> {
  const rows = await supabaseFetch<EstimatorUsage[]>(
    "/rpc/get_ai_estimator_usage",
    token,
    {
      method: "POST",
      body: JSON.stringify({ p_consume: consume }),
    }
  );
  const usage = Array.isArray(rows) ? rows[0] : undefined;
  if (
    !usage ||
    typeof usage.allowed !== "boolean" ||
    !Number.isInteger(usage.estimates_used_today) ||
    !Number.isInteger(usage.daily_limit)
  ) {
    throw new Error("Could not read AI Estimator usage.");
  }
  return usage;
}

async function consumeEstimatorAttempt(token: string, symbol: string): Promise<EstimatorAttempt> {
  const rows = await supabaseFetch<EstimatorAttempt[]>(
    "/rpc/consume_ai_estimator_attempt",
    token,
    {
      method: "POST",
      body: JSON.stringify({ p_symbol: symbol }),
    }
  );
  const attempt = Array.isArray(rows) ? rows[0] : undefined;
  if (
    !attempt ||
    typeof attempt.allowed !== "boolean" ||
    !Number.isInteger(attempt.attempts_used_today) ||
    !Number.isInteger(attempt.daily_attempt_limit)
  ) {
    throw new Error("Could not read AI Estimator retry limit.");
  }
  return attempt;
}

// ---- Groq 30-day forecast generator ----
const GROQ_MODEL = Deno.env.get("GROQ_MODEL")?.trim() || "openai/gpt-oss-20b";

interface AIForecastResult {
  direction: Direction;
  target_price_end: number;
  target_high_30d: number;
  target_low_30d: number;
  confidence: number;
  rationale: string;
  forecast: ForecastDay[];
}

function buildSystemPrompt() {
  return `You are TradeSignal AI Estimator — a cautious model that produces an illustrative 30-calendar-day
price path for a stock, forex pair, or crypto asset. You receive recent OHLCV market bars and a current
spot price only. Base the forecast and explanation strictly on those supplied observations. No live news,
verified fundamentals, analyst forecasts, or macroeconomic data are supplied: do not claim to have used them
and do not invent them. State uncertainty and mention relevant observed trend/volatility risks.
Return an actual model-generated estimate, not a generic interpolated price path.

OUTPUT FORMAT (STRICT JSON ONLY — no markdown code fences, no commentary, no prose outside JSON):
{
  "direction": "Bullish" | "Bearish" | "Sideways",
  "target_price_end": <number>,            // predicted closing price on day 30 (relative to current price)
  "target_high_30d": <number>,             // predicted highest price across the 30 days
  "target_low_30d": <number>,              // predicted lowest price across the 30 days
  "confidence": <0..100 integer>,          // how confident you are in this directional call
  "rationale": "<3-5 short plain-English sentences grounded only in supplied market bars>",
  "forecast": [
    {"day_index": 1,  "date": "YYYY-MM-DD", "price": <number>},
    {"day_index": 2,  "date": "YYYY-MM-DD", "price": <number>},
    ...,
    {"day_index": 30, "date": "YYYY-MM-DD", "price": <number>}
  ]
}

Rules:
- The "forecast" array MUST contain EXACTLY 30 entries, day_index 1..30 in order.
- The dates in forecast must be exactly the next 30 calendar days starting from TOMORROW (day 1 = tomorrow).
- forecast[day_index=30].price MUST equal target_price_end.
- target_high_30d MUST equal Math.max of all forecast prices (and equal or above current input price if Bullish).
- target_low_30d MUST equal Math.min of all forecast prices.
- Prices must be sensible numbers relative to current input price. Never predict 0 or Infinity.
- Never exceed ±50% total 30-day move for stable large-caps; ±80% absolute max for very volatile crypto/small caps.
- Smooth the path. One-day 30% gaps are unrealistic.
- Forecast all 30 days using the observed market series and current spot price. Do not claim certainty.
- confidence is a whole integer 0..100 and expresses model self-assessment only; it is not a probability or a calibrated chance of being correct.
- In the rationale, explain the observed trend or volatility supporting the central path, one plausible risk that could lead to a higher price, and one plausible risk that could lead to a lower price. Do not present these as probability-ranked outcomes.
- End the rationale with the exact text on its own sentence (within the same string):
  "⚠️ Educational estimate only. Not guaranteed financial advice."
- NEVER include any text outside the JSON object. Don't wrap in code fences. Don't add notes.`;
}

function buildUserPrompt(args: {
  rawSymbol: string;
  alpacaSymbol: string;
  category: AssetCategory;
  currentPrice: number;
  bars: AlpacaBar[];
}) {
  const latest = args.bars.slice(-90);
  const decimals = args.category === "forex" ? 6 : args.currentPrice < 1 ? 8 : 4;
  const barsCsv = latest.map((b) => {
    const d = b.t.slice(0, 10);
    return `${d},O=${b.o.toFixed(decimals)},H=${b.h.toFixed(decimals)},L=${b.l.toFixed(decimals)},C=${b.c.toFixed(decimals)},V=${b.v}`;
  }).join("\n");

  const summary = (() => {
    if (args.bars.length < 2) return "No recent price history available.";
    const closes = args.bars.map((b) => b.c);
    const first = closes[0];
    const last = closes[closes.length - 1];
    const hi = Math.max(...args.bars.map((b) => b.h));
    const lo = Math.min(...args.bars.map((b) => b.l));
    const pct = first === 0 ? 0 : ((last - first) / first) * 100;
    return `Sample window bars: ${args.bars.length}. Window start close=${first.toFixed(4)}, ` +
           `end close=${last.toFixed(4)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%). ` +
           `Window high=${hi.toFixed(4)}, window low=${lo.toFixed(4)}.`;
  })();

  return `Asset (user symbol): ${args.rawSymbol}
Alpaca symbol: ${args.alpacaSymbol}
Asset class: ${args.category}
Current spot price (input_price) as of today ${todayUTC()}: ${args.currentPrice.toPrecision(10)}

Daily market data bars (up to 90 most recent observations; forex volume may be unavailable):
DATE,OPEN,HIGH,LOW,CLOSE,VOLUME
${barsCsv}

${summary}

Please produce your 30-calendar-day forecast JSON (day 1 date = ${dateDaysFromNow(1)}, day 30 = ${dateDaysFromNow(30)}).`;
}

function normalizeAIOutput(raw: any, inputPrice: number): AIForecastResult | null {
  // ---- Step 1: coerce text or object into a parsed JSON ----
  let obj: any = raw;
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
    const firstBrace = cleaned.indexOf("{");
    const lastBrace  = cleaned.lastIndexOf("}");
    const sliced = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
    try {
      obj = JSON.parse(sliced);
    } catch {
      console.error("estimate-stock: Groq JSON parse failed.");
      return null;
    }
  }

  // ---- Step 2: require the model's forecast values rather than synthesizing a path ----
  const dirRaw = String(obj?.direction ?? "Sideways").toLowerCase();
  let direction: Direction =
    dirRaw.includes("bull")   ? "Bullish"  :
    dirRaw.includes("bear")   ? "Bearish"  : "Sideways";

  const targetPriceEnd = Number(obj?.target_price_end);
  if (!Number.isFinite(targetPriceEnd) || targetPriceEnd <= 0) return null;

  const confidence = Math.max(0, Math.min(100, Math.round(Number(obj?.confidence) || 60)));
  if (typeof obj?.rationale !== "string" || obj.rationale.trim().length < 20) return null;
  let rationale = obj.rationale.trim();
  if (!rationale.includes("⚠️ Educational estimate only.")) {
    rationale = rationale.trimEnd() + (rationale.endsWith(".") ? "" : ".") +
      " ⚠️ Educational estimate only. Not guaranteed financial advice.";
  }

  const forecastInput: unknown[] = Array.isArray(obj?.forecast) ? obj.forecast : [];
  if (forecastInput.length !== 30) return null;
  const forecast: ForecastDay[] = forecastInput.map((row, idx) => ({
    day_index: idx + 1,
    date: dateDaysFromNow(idx + 1),
    price: Number((row as { price?: unknown })?.price),
  }));
  if (forecast.some((day) => !Number.isFinite(day.price) || day.price <= 0)) return null;
  forecast[29].price = targetPriceEnd;

  const prices = forecast.map((day) => day.price);
  const targetHigh30d = Math.max(inputPrice, ...prices);
  const targetLow30d = Math.min(inputPrice, ...prices);
  if (targetPriceEnd > inputPrice * 1.005) direction = "Bullish";
  else if (targetPriceEnd < inputPrice * 0.995) direction = "Bearish";
  else direction = "Sideways";

  return {
    direction,
    target_price_end: targetPriceEnd,
    target_high_30d: targetHigh30d,
    target_low_30d: targetLow30d,
    confidence,
    rationale,
    forecast,
  };
}

async function callGroqAI(args: {
  rawSymbol: string;
  alpacaSymbol: string;
  category: AssetCategory;
  currentPrice: number;
  bars: AlpacaBar[];
}): Promise<AIForecastResult | null> {
  const prompt = buildUserPrompt(args);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: "system", content: buildSystemPrompt() },
          {
            role: "user",
            content: attempt === 0
              ? prompt
              : `${prompt}\n\nYour previous response did not validate. Return one complete JSON object with exactly 30 forecast entries, numeric prices, a positive target_price_end, and a non-empty rationale.`,
          },
        ],
        temperature: attempt === 0 ? 0.4 : 0.2,
        max_completion_tokens: 8192,
        reasoning_effort: "medium",
        response_format: { type: "json_object" },
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`estimate-stock: Groq API ${response.status}: ${detail.slice(0, 300)}`);
      if (attempt === 0 && response.status >= 500) continue;
      return null;
    }
    const result = await response.json();
    const generatedText = result?.choices?.[0]?.message?.content;
    if (typeof generatedText !== "string" || !generatedText.trim()) {
      console.error("estimate-stock: Groq returned no forecast content.");
      continue;
    }
    const parsed = normalizeAIOutput(generatedText, args.currentPrice);
    if (parsed) return parsed;
    console.error(`estimate-stock: Groq response did not validate (attempt ${attempt + 1}/2).`);
    } catch (error) {
      console.error("estimate-stock: Groq request failed:", error);
      if (attempt === 1) return null;
    }
  }
  return null;
}

// ---- Serve ----
serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  // Secret missing guards
  if (!ALPACA_API_KEY || !ALPACA_API_SECRET || !GROQ_API_KEY || !SUPABASE_URL || !PUBLISHABLE_KEY) {
    return newResponse(500, {
      error:
        "Missing backend secrets for AI Estimator. Set: ALPACA_API_KEY, ALPACA_API_SECRET, GROQ_API_KEY, SUPABASE_URL, PUBLISHABLE_KEY.",
    });
  }

  // Auth: require bearer JWT from the caller's Supabase session
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return newResponse(401, { error: "Authentication required." });

  try {
    // 1) Decode user_id from the JWT (standard Supabase sub claim)
    let userId: string | null = null;
    try {
      const payloadB64 = token.split(".")[1];
      if (!payloadB64) throw new Error("malformed");
      const json = atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/"));
      const sub = JSON.parse(json)?.sub;
      if (typeof sub === "string") userId = sub;
    } catch {
      return newResponse(401, { error: "Invalid authentication token." });
    }
    if (!userId) return newResponse(401, { error: "Invalid authentication token." });

    // 2) Parse query/body for symbol
    let symbol: string | null = null;
    if (req.method === "GET") {
      const u = new URL(req.url);
      symbol = u.searchParams.get("symbol");
    } else if (req.method === "POST") {
      try {
        const body = await req.json();
        symbol = body?.symbol || null;
      } catch { /* noop */ }
    }
    if (!symbol) return newResponse(400, { error: "Missing `symbol` parameter." });
    const rawSymbol = symbol.trim().toUpperCase();

    // Check the caller's daily estimator access and quota.
    const usage = await getEstimatorUsage(token, false);
    if (usage.daily_limit === 0) {
      return newResponse(403, {
        error: "The AI Estimator is available on Pro and Expert plans.",
        requires_plan: "pro",
        ...usage,
      });
    }

    const today = todayUTC();
    const todaysRows = await supabaseFetch<EstimateRow[]>(
      `/stock_estimates?select=*&user_id=eq.${encodeURIComponent(userId)}&symbol=eq.${encodeURIComponent(rawSymbol)}&estimate_date=eq.${today}&limit=1`,
      token,
      { method: "GET" }
    );
    const sameSymbolToday = Array.isArray(todaysRows) ? todaysRows[0] : undefined;

    if (req.method === "GET") {
      return newResponse(200, {
        ok: true,
        estimates_used_today: usage.estimates_used_today,
        estimates_limit_per_day: usage.daily_limit,
        remaining_today: Math.max(0, usage.daily_limit - usage.estimates_used_today),
        todays_symbol_estimate: sameSymbolToday || null,
      });
    }

    if (sameSymbolToday) {
      const row: EstimatePayload = {
        ...sameSymbolToday,
        already_generated_today: true,
        estimates_used_today: usage.estimates_used_today,
        estimates_limit_per_day: usage.daily_limit,
      };
      return newResponse(200, { ok: true, cached: true, estimate: row });
    }

    if (!usage.allowed) {
      return newResponse(429, {
        error: `You've used all ${usage.daily_limit} AI Estimator forecasts for today. Your quota refreshes tomorrow.`,
        estimates_used_today: usage.estimates_used_today,
        estimates_limit_per_day: usage.daily_limit,
      });
    }

    // 5) Fetch 90 days of bars from Alpaca + get current spot price
    const { symbol: alpacaSym, category, bars, spotPrice } = await fetch90DayBars(rawSymbol);
    if (bars.length < 2) {
      return newResponse(category === "stocks" ? 400 : 503, {
        error: `Not enough historical market data is available for '${rawSymbol}' to create a reliable 30-day estimate. Please try again later.`,
      });
    }

    const latestSpotPrice = spotPrice ?? await fetchLatestSpotPrice(alpacaSym, category);
    const lastBarClose = bars[bars.length - 1]?.c;
    const currentPrice = latestSpotPrice ??
      (Number.isFinite(lastBarClose) && lastBarClose > 0 ? lastBarClose : NaN);
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      return newResponse(400, { error: `Could not determine current price for '${rawSymbol}'.` });
    }

    const attempt = await consumeEstimatorAttempt(token, rawSymbol);
    if (!attempt.allowed) {
      return newResponse(429, {
        error: `You've reached the ${attempt.daily_attempt_limit}-attempt limit for ${rawSymbol} today. Please try again tomorrow.`,
      });
    }

    // 6) Call Groq for a structured 30-day forecast
    const ai = await callGroqAI({
      rawSymbol,
      alpacaSymbol: alpacaSym,
      category,
      currentPrice,
      bars,
    });
    if (!ai) {
      return newResponse(502, {
        error: "Groq could not create a validated 30-day estimate from the available market data. Your estimate quota was not used; please try again later.",
      });
    }

    // Consume one daily estimate only after market data and the forecast are ready.
    const consumedUsage = await getEstimatorUsage(token, true);
    if (!consumedUsage.allowed) {
      return newResponse(429, {
        error: `You've used all ${consumedUsage.daily_limit} AI Estimator forecasts for today. Your quota refreshes tomorrow.`,
        estimates_used_today: consumedUsage.estimates_used_today,
        estimates_limit_per_day: consumedUsage.daily_limit,
      });
    }

    // Persist the forecast after its daily quota is atomically consumed.
    const rowBody = {
      user_id: userId,
      symbol: rawSymbol,
      estimate_date: today,
      input_price: currentPrice,
      direction: ai.direction,
      target_price_end: ai.target_price_end,
      target_high_30d: ai.target_high_30d,
      target_low_30d: ai.target_low_30d,
      confidence: ai.confidence,
      rationale: ai.rationale,
      forecast: ai.forecast,
    };

    const inserted = await supabaseFetch<EstimateRow[]>(
      `/stock_estimates`,
      token,
      {
        method: "POST",
        body: JSON.stringify(rowBody),
      }
    );
    const savedRow: EstimateRow = (Array.isArray(inserted) && inserted[0]) || ({
      id: "local-" + Math.random().toString(36).slice(2),
      symbol: rawSymbol,
      estimate_date: today,
      created_at: new Date().toISOString(),
      ...rowBody,
    } as unknown as EstimateRow);

    // 8) Return enriched payload
    const payload: EstimatePayload = {
      id: savedRow.id,
      symbol: savedRow.symbol,
      estimate_date: savedRow.estimate_date,
      input_price: savedRow.input_price,
      direction: savedRow.direction,
      target_price_end: savedRow.target_price_end,
      target_high_30d: savedRow.target_high_30d,
      target_low_30d: savedRow.target_low_30d,
      confidence: savedRow.confidence,
      rationale: savedRow.rationale,
      forecast: savedRow.forecast,
      created_at: savedRow.created_at,
      already_generated_today: false,
      estimates_used_today: consumedUsage.estimates_used_today,
      estimates_limit_per_day: consumedUsage.daily_limit,
    };

    return newResponse(200, { ok: true, estimate: payload });
  } catch (err) {
    console.error("estimate-stock: top-level error:", err);
    return newResponse(500, {
      error: err instanceof Error ? err.message : "Unexpected server error.",
    });
  }
});
