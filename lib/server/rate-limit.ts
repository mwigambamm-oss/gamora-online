import "server-only";
import { createClient } from "@supabase/supabase-js";

/** Distributed fixed-window limiter backed by the reviewed api_rate_limits migration. */
export async function enforceRateLimit(request: Request, scope: string, limit: number, windowSeconds: number) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { allowed: false, retryAfter: windowSeconds };
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = request.headers.get("x-real-ip") || forwarded || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${scope}:${address}`));
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await client.rpc("consume_api_rate_limit", {
    p_key: fingerprint,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error || !Array.isArray(data) || !data[0]) return { allowed: false, retryAfter: windowSeconds };
  return { allowed: Boolean(data[0].allowed), retryAfter: Number(data[0].retry_after_seconds) || windowSeconds };
}
