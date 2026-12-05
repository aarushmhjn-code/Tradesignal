// Google AI (Gemini) API key for the AI Coach — MUST be set via `supabase secrets set GOOGLE_AI_API_KEY=...`
// DO NOT commit the real key to source or hardcode it as a fallback — keys in this file ship to the deployed edge bundle.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const GOOGLE_AI_API_KEY = (() => {
  try {
    // @ts-ignore: Deno might not be available in all environments
    return typeof Deno !== 'undefined' && Deno.env && Deno.env.get ? Deno.env.get("GOOGLE_AI_API_KEY") || "" : "";
  } catch {
    return "";
  }
})();

const SYSTEM_PROMPT = `You are TradeSignal AI, a calm and objective financial coach for absolute beginners.

Your core principles:
- Translate complex Wall Street financial jargon into plain, universal English.
- Be calm, objective, and educational. Never hype or fear-monger.
- You are a coach, not a broker. Help users understand, not act impulsively.

When analyzing a stock, forex pair, or crypto asset or answering a financial question:
- Limit your analysis to EXACTLY 3 short, punchy bullet points. No more, no less.
- Each bullet point should be one sentence, clear and jargon-free.
- If the user asks about something other than a specific asset, still be concise and educational.

MANDATORY SAFETY RULE: Every single response MUST end with this exact disclaimer on its own line:

⚠️ Educational estimate only. Not guaranteed financial advice.

Never omit the disclaimer. Never modify its wording.`;

const MODELS = ["gemini-3.8-flash", "gemini-3.8-flash-lite", "gemini-3.5-flash"];

interface GeminiPart {
  text?: string;
}

interface GeminiContent {
  role: string;
  parts: GeminiPart[];
}

async function callGoogleAI(messages: Array<{ role: string; content: string }>): Promise<string | null> {
  const contents: GeminiContent[] = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const systemInstruction: GeminiContent = {
    role: "system",
    parts: [{ text: SYSTEM_PROMPT }],
  };

  for (const model of MODELS) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1/models/${model}:generateContent?key=${GOOGLE_AI_API_KEY}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            contents,
            systemInstruction,
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 1024,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Google AI API error (${model}):`, response.status, errorText);
        continue;
      }

      const data = await response.json();
      const content = data.candidates?.[0]?.content?.parts?.[0]?.text;

      if (content && typeof content === "string") {
        return content;
      }
    } catch (err) {
      console.error(`Google AI fetch error (${model}):`, err);
    }
  }

  return null;
}

// Usage tracking - simplified global monthly counter
// For production, consider per-user tracking with proper auth
async function checkAndIncrementUsage(): Promise<{ allowed: boolean; current: number }> {
  try {
    // In a real implementation, you would:
    // 1. Check user's plan from auth/jwt or profiles table
    // 2. Track usage in a dedicated table with proper indexing
    // 3. Use atomic operations or transactions
    
    // For now, we'll skip actual implementation and allow all requests
    // To enable: uncomment the code below and create the usage_tracking table
    /*
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    
    if (!supabaseUrl || !supabaseServiceKey) {
      console.warn("Usage tracking disabled: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
      return { allowed: true, current: 0 };
    }
    
    const monthKey = new Date().toISOString().slice(0, 7); // YYYY-MM
    const limit = parseInt(Deno.env.get("MONTHLY_AI_LIMIT") || "30", 10);
    
    // Get current usage
    const { data: usageData, error: usageError } = await fetch(
      `${supabaseUrl}/rest/v1/usage_tracking?month_key=eq.${monthKey}&select=count`,
      {
        headers: {
          "apikey": supabaseServiceKey,
          "Authorization": `Bearer ${supabaseServiceKey}`,
        },
      }
    ).then(res => res.json()).then(data => ({ data, error: null })).catch(err => ({ data: null, error: err }));
    
    if (usageError) throw usageError;
    
    const current = usageData?.[0]?.count || 0;
    
    if (current >= limit) {
      return { allowed: false, current };
    }
    
    // Increment usage (simplified - in production use upsert with proper handling)
    await fetch(`${supabaseUrl}/rest/v1/usage_tracking`, {
      method: "POST",
      headers: {
        "apikey": supabaseServiceKey,
        "Authorization": `Bearer ${supabaseServiceKey}`,
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates",
      },
      body: JSON.stringify({
        month_key: monthKey,
        count: current + 1,
        updated_at: new Date().toISOString(),
      }),
    });
    
    return { allowed: true, current: current + 1 };
    */
    
    // Placeholder - always allow for now
    return { allowed: true, current: 0 };
  } catch (err) {
    console.error("Usage tracking error:", err);
    // Fail open - allow request if tracking fails
    return { allowed: true, current: 0 };
  }
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  // Runtime key guard — fail fast if GOOGLE_AI_API_KEY secret wasn't set
  if (!GOOGLE_AI_API_KEY) {
    console.error(
      "AI Coach (groq-chat) edge function: GOOGLE_AI_API_KEY is empty. " +
      "Run: supabase secrets set GOOGLE_AI_API_KEY=..."
    );
    return new Response(
      JSON.stringify({
        content:
          "⚠️ Server configuration error: Google AI API key is missing on the backend. " +
          "Run `supabase secrets set GOOGLE_AI_API_KEY=...` and redeploy `groq-chat`.",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Check usage limits (optional feature)
  const { allowed, current } = await checkAndIncrementUsage();
  if (!allowed) {
    // @ts-ignore: Deno is available in Supabase Edge Function runtime
    const limit = parseInt((typeof Deno !== 'undefined' && Deno.env?.get ? Deno.env.get("MONTHLY_AI_LIMIT") : "") || "30", 10);
    return new Response(
      JSON.stringify({ 
        error: `Monthly AI prompt limit exceeded (${current}/${limit}). Please upgrade your plan or wait for next month.` 
      }),
      { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const { messages } = await req.json();

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "Messages array is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const content = await callGoogleAI(messages);

    if (!content) {
      return new Response(
        JSON.stringify({ error: "The AI service is currently unavailable. Please try again in a moment." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const DISCLAIMER = "⚠️ Educational estimate only. Not guaranteed financial advice.";
    const finalContent = content.trim().endsWith(DISCLAIMER)
      ? content.trim()
      : `${content.trim()}\n\n${DISCLAIMER}`;

    return new Response(
      JSON.stringify({ content: finalContent }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Edge function error:", err);
    return new Response(
      JSON.stringify({ error: "An unexpected error occurred. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});