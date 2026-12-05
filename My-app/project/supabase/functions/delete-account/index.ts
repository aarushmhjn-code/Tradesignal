import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Apikey",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const publishableKey = Deno.env.get("PUBLISHABLE_KEY") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return response(405, { error: "Use POST to request account deletion." });
  if (!supabaseUrl || !publishableKey || !serviceRoleKey) {
    console.error("delete-account is missing Supabase server configuration.");
    return response(500, { error: "Account deletion is temporarily unavailable." });
  }

  const authorization = request.headers.get("Authorization");
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return response(401, { error: "Please sign in again before deleting your account." });

  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return response(400, { error: "Enter your email and password to continue." });

    const { email, password } = body as { email?: unknown; password?: unknown };
    if (
      typeof email !== "string" || typeof password !== "string" ||
      !email.trim() || !password || password.length > 1024
    ) {
      return response(400, { error: "Enter your email and password to continue." });
    }

    const currentUserResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}` },
    });
    if (!currentUserResponse.ok) return response(401, { error: "Your session expired. Please sign in again." });
    const currentUser = await currentUserResponse.json();

    if (typeof currentUser.id !== "string" || currentUser.email?.toLowerCase() !== email.trim().toLowerCase()) {
      return response(400, { error: "The email does not match the signed-in account." });
    }

    const credentialResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    });
    if (!credentialResponse.ok) {
      return response(401, { error: "The email or password is incorrect." });
    }

    const verifiedCredentials = await credentialResponse.json();
    if (verifiedCredentials.user?.id !== currentUser.id) {
      return response(403, { error: "The credentials did not verify the signed-in account." });
    }

    const deleteResponse = await fetch(`${supabaseUrl}/auth/v1/admin/users/${currentUser.id}`, {
      method: "DELETE",
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    });
    if (!deleteResponse.ok) {
      const detail = await deleteResponse.text();
      console.error("Supabase account deletion failed:", deleteResponse.status, detail.slice(0, 300));
      return response(500, { error: "We could not delete your account. Please try again or contact support." });
    }

    return response(200, { deleted: true });
  } catch (error) {
    console.error("delete-account failed:", error);
    return response(500, { error: "Account deletion failed. Please try again." });
  }
});
