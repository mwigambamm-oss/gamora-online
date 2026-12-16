import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { normalizeTanzaniaPhone } from "@/lib/security/marketplace-pricing.mjs";
import { readLimitedBody } from "@/lib/server/read-limited-body";

export async function POST(request: NextRequest) {
  try {
    const rate = await enforceRateLimit(request, "stakaba-collection", 5, 900);
    if (!rate.allowed) return NextResponse.json({ error: "Too many payment attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
    const rawBody = await readLimitedBody(request, 16 * 1024);
    if (rawBody === null) return NextResponse.json({ error: "Payment request is too large." }, { status: 413 });
    const body = JSON.parse(rawBody);

    const { mobileNumber, network, orderId } = body;

    const normalizedPhone = typeof mobileNumber === "string" ? normalizeTanzaniaPhone(mobileNumber) : null;
    if (typeof orderId !== "string" || !orderId.trim() || !normalizedPhone || !["mpesa", "mixx"].includes(network)) {
      return NextResponse.json(
        { error: "A valid order, Tanzanian mobile number and supported network are required." },
        { status: 400 }
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) return NextResponse.json({ error: "Payment service is unavailable." }, { status: 503 });
    const database = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: order, error: orderError } = await database.from("orders")
      .select("order_number,total,status,customer_phone").eq("order_number", orderId.trim()).maybeSingle();
    if (orderError) throw orderError;
    if (!order || !Number.isFinite(Number(order.total)) || Number(order.total) <= 0 || String(order.status).toLowerCase() === "cancelled") {
      return NextResponse.json({ error: "A payable order was not found." }, { status: 404 });
    }
    if (normalizeTanzaniaPhone(String(order.customer_phone || "")) !== normalizedPhone) {
      return NextResponse.json({ error: "The payment phone number must match the phone on this order." }, { status: 403 });
    }
    const amount = Math.round(Number(order.total));

    const apiKey = process.env.STAKABA_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error: "STAKABA_API_KEY is not configured",
        },
        { status: 500 }
      );
    }

    const response = await fetch(
      "https://api.stakaba.com/api/v1/payments/collection",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          grossAmount: amount,
          currency: "TZS",
          mobileNumber: normalizedPhone,
          network,
          metadata: {
            orderId: orderId || `GAMORA-${Date.now()}`,
          },
        }),
      }
    );

    const data = await response.json();

console.log("🔥 STAKABA RESPONSE:", {
  status: response.status,
  ok: response.ok,
  data,
});

if (!response.ok) {
  return NextResponse.json(
    {
      error: data?.message || "Payment request failed",
      details: data,
    },
    { status: response.status }
  );
}

    return NextResponse.json(data);
  } catch (error) {
    console.error("Stakaba payment error:", error);

    return NextResponse.json(
      {
        error: "Unable to start payment",
      },
      { status: 500 }
    );
  }
}
