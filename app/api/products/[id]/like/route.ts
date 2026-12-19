import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { enforceRateLimit } from "@/lib/server/rate-limit";

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error("Supabase service role environment variable is missing");
  }

  return createClient(url, serviceKey);
}

async function getGlobalLikeState(productId: number) {
  const admin = getAdminClient();

  const { data: product, error } = await admin
    .from("products")
    .select("likes, orders_count")
    .eq("id", productId)
    .single();

  if (error || !product) {
    throw new Error("Product not found");
  }

  // Preserve historical likes already stored in product_likes.
  const { count, error: countError } = await admin
    .from("product_likes")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);

  if (countError) {
    throw new Error(countError.message);
  }

  return {
    likes: Math.max(200, Number(product.likes || 200)) + Number(count || 0),
    orders: Math.max(300, Number(product.orders_count || 300)),
    liked: false,
    authenticated: false,
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const rate = await enforceRateLimit(request, "product-like-read", 120, 60);

    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfter) },
        }
      );
    }

    const { id } = await params;
    const productId = Number(id);

    if (!Number.isInteger(productId) || productId <= 0) {
      return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
    }

    const state = await getGlobalLikeState(productId);

    return NextResponse.json(state, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Global Like GET error:", error);

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load Likes" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const rate = await enforceRateLimit(request, "product-like-write", 30, 60);

    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfter) },
        }
      );
    }

    const { id } = await params;
    const productId = Number(id);

    if (!Number.isInteger(productId) || productId <= 0) {
      return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
    }

    const admin = getAdminClient();

    // Atomic database increment: no browser state or customer account required.
    const { data, error } = await admin.rpc(
      "increment_product_global_likes",
      { p_product_id: productId }
    );

    if (error) {
      throw new Error(error.message);
    }

    const { count, error: countError } = await admin
      .from("product_likes")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId);

    if (countError) {
      throw new Error(countError.message);
    }

    const { data: product, error: productError } = await admin
      .from("products")
      .select("orders_count")
      .eq("id", productId)
      .single();

    if (productError || !product) {
      throw new Error("Product not found after Like update");
    }

    return NextResponse.json(
      {
        likes: Number(data) + Number(count || 0),
        orders: Math.max(300, Number(product.orders_count || 300)),
        liked: false,
        authenticated: false,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Global Like POST error:", error);

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update Likes" },
      { status: 500 }
    );
  }
}
