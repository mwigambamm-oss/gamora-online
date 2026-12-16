import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { isVerifiedAdmin } from "@/lib/server/admin-auth";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { readLimitedBody } from "@/lib/server/read-limited-body";

type SocialProduct = {
  id?: number | string;
  name: string;
  price: number;
  description?: string;
  image?: string;
  category?: string;
};

const GRAPH_API_VERSION =
  process.env.META_GRAPH_API_VERSION || "v23.0";

const GRAPH_URL = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

function getRequiredEnv(name: string) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

function buildCaption(product: SocialProduct) {
  const price = Number(product.price || 0).toLocaleString("en-US");

  return [
    `🛍️ ${product.name}`,
    "",
    product.description || "Available now on Gamora Online.",
    "",
    `💰 Price: TSh ${price}`,
    product.category ? `📂 Category: ${product.category}` : "",
    "",
    "🛒 Order now on Gamora Online",
    process.env.NEXT_PUBLIC_SITE_URL || "",
    "",
    "#GamoraOnline #Gamora #Tanzania #OnlineShopping",
  ]
    .filter(Boolean)
    .join("\n");
}

async function graphRequest(
  endpoint: string,
  body: Record<string, string>
) {
  const response = await fetch(`${GRAPH_URL}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body).toString(),
    cache: "no-store",
  });

  const data = await response.json();

  if (!response.ok || data.error) {
    throw new Error(
      data?.error?.message ||
        `Meta API request failed (${response.status})`
    );
  }

  return data;
}

async function publishToFacebook(product: SocialProduct) {
  const pageId = getRequiredEnv("META_FACEBOOK_PAGE_ID");
  const accessToken = getRequiredEnv("META_PAGE_ACCESS_TOKEN");

  const caption = buildCaption(product);

  if (!product.image) {
    throw new Error("Product has no image for Facebook post.");
  }

  return graphRequest(`${pageId}/photos`, {
    url: product.image,
    caption,
    access_token: accessToken,
  });
}

async function publishToInstagram(product: SocialProduct) {
  const instagramAccountId =
    getRequiredEnv("META_INSTAGRAM_ACCOUNT_ID");

  const accessToken = getRequiredEnv("META_PAGE_ACCESS_TOKEN");

  if (!product.image) {
    throw new Error("Product has no image for Instagram post.");
  }

  const caption = buildCaption(product);

  const container = await graphRequest(
    `${instagramAccountId}/media`,
    {
      image_url: product.image,
      caption,
      access_token: accessToken,
    }
  );

  if (!container?.id) {
    throw new Error(
      "Instagram media container was not created."
    );
  }

  return graphRequest(
    `${instagramAccountId}/media_publish`,
    {
      creation_id: container.id,
      access_token: accessToken,
    }
  );
}

export async function POST(request: Request) {
  try {
    if (!(await isVerifiedAdmin())) return NextResponse.json({ success: false, error: "Admin access is required." }, { status: 403 });
    const rate = await enforceRateLimit(request, "social-publish", 5, 3600);
    if (!rate.allowed) return NextResponse.json({ success: false, error: "Publishing limit reached. Try again later." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
    const rawBody = await readLimitedBody(request, 16 * 1024);
    if (rawBody === null) return NextResponse.json({ success: false, error: "Request is too large." }, { status: 413 });
    const body = JSON.parse(rawBody);

    const productId = Number(body?.product?.id);
    if (!Number.isSafeInteger(productId) || productId < 1) {
      return NextResponse.json(
        {
          success: false,
          error: "A valid product ID is required.",
        },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: record, error: productError } = await supabase
      .from("products")
      .select("id,name,price,description,image,images,category,approval_status")
      .eq("id", productId)
      .maybeSingle();
    if (productError) throw productError;
    if (!record || record.approval_status !== "approved") {
      return NextResponse.json({ success: false, error: "Only approved products can be published." }, { status: 404 });
    }
    const product: SocialProduct = {
      id: record.id,
      name: record.name,
      price: Number(record.price),
      description: record.description || "",
      image: record.image || record.images?.[0] || "",
      category: record.category || "",
    };

    const results: {
      facebook?: unknown;
      instagram?: unknown;
    } = {};

    const errors: {
      facebook?: string;
      instagram?: string;
    } = {};

    try {
      results.facebook = await publishToFacebook(product);
    } catch (error) {
      errors.facebook =
        error instanceof Error
          ? error.message
          : "Facebook publishing failed.";
    }

    try {
      results.instagram =
        await publishToInstagram(product);
    } catch (error) {
      errors.instagram =
        error instanceof Error
          ? error.message
          : "Instagram publishing failed.";
    }

    const success =
      Boolean(results.facebook) ||
      Boolean(results.instagram);

    return NextResponse.json(
      {
        success,
        results,
        errors,
      },
      {
        status: success ? 200 : 500,
      }
    );
  } catch (error) {
    console.error(
      "Social publishing error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Social publishing failed.",
      },
      { status: 500 }
    );
  }
}
