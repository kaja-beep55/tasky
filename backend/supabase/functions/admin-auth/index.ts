// Edge Function: admin-auth
// Verifies the 10-digit admin code server-side with rate limiting,
// temporary lockout, and hashed-IP logging. The code itself lives ONLY
// in the ADMIN_CODE server-side secret (supabase secrets) — never in
// frontend JS, HTML, localStorage, or the database.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX_ATTEMPTS = 5;          // failed attempts allowed...
const WINDOW_MINUTES = 10;       // ...within this window...
const LOCKOUT_MINUTES = 15;      // ...before a temporary lockout.

const corsHeaders = {
  // Set ALLOWED_ORIGIN secret to your site (e.g. https://kaja-beep55.github.io).
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(ip);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, // backend-only, bypasses RLS
    );

    const ipHash = await hashIp(
      req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown",
    );

    // --- rate limiting / lockout ---
    const windowStart = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
    const { count: failures } = await supabase
      .from("admin_auth_attempts")
      .select("*", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .eq("success", false)
      .gte("attempted_at", windowStart);

    if ((failures ?? 0) >= MAX_ATTEMPTS) {
      return json({ error: "Too many attempts. Try again later." }, 429);
    }

    // --- validate input shape ---
    const { code } = await req.json().catch(() => ({ code: null }));
    if (typeof code !== "string" || !/^\d{10}$/.test(code)) {
      return json({ error: "Invalid code format." }, 400);
    }

    // --- constant-time comparison, secret from server env ---
    const expected = Deno.env.get("ADMIN_CODE") ?? "";
    const ok = code.length === expected.length && timingSafeEqual(code, expected);

    await supabase.from("admin_auth_attempts").insert({ ip_hash: ipHash, success: ok });

    if (!ok) {
      // Generic error — never reveal partial matches or remaining attempts.
      return json({ error: "Incorrect admin code." }, 401);
    }

    // Record the successful admin login in the audit log (no secrets stored).
    await supabase.from("audit_logs").insert({
      actor_user_id: null,
      actor_role: "admin",
      action: "admin_unlock",
      target_type: "admin_panel",
      metadata: { ip_hash: ipHash.slice(0, 16) },
    });

    // Short-lived signed token the admin-ops function requires for calls.
    const payload = {
      admin: true,
      exp: Math.floor(Date.now() / 1000) + 30 * 60, // 30 minutes
    };
    const token = await sign(payload, Deno.env.get("ADMIN_SESSION_SECRET")!);
    return json({ admin_token: token, expires_in: 1800 });
  } catch (e) {
    console.error("admin-auth error:", e); // server-side log only
    return json({ error: "Something went wrong." }, 500);
  }
});

function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// Minimal HMAC-SHA256 token (compact JWT-style) — no external deps.
async function sign(payload: Record<string, unknown>, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const body = btoa(JSON.stringify(payload)).replace(/=+$/, "");
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=+$/, "");
  return `${body}.${sigB64}`;
}
