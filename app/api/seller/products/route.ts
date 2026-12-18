import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase-server";

function getAdminDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error("Supabase server environment variables are missing.");
  }

  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
import {
  translateToSwahili,
  translateSpecificationsToSwahili,
} from "@/lib/translation/translate";

async function addTranslations(product: Record<string, any>) {
  const translated = { ...product };

  if (!process.env.OPENAI_API_KEY) return translated;

  const tasks = [
    ["name", "name_sw"],
    ["category", "category_sw"],
    ["description", "description_sw"],
  ];

  await Promise.all(
    tasks.map(async ([source, target]) => {
      if (!translated[source]?.trim()) return;

      try {
        translated[target] = await translateToSwahili(translated[source]);
      } catch (error) {
        console.error(`Translation failed for ${source}:`, error);
      }
    })
  );

  await Promise.all(
    ["colors", "sizes"].map(async (field) => {
      if (!translated[field]?.length) return;

      try {
        translated[`${field}_sw`] = await Promise.all(
          translated[field].map((value: string) =>
            translateToSwahili(value)
          )
        );
      } catch (error) {
        console.error(`Translation failed for ${field}:`, error);
      }
    })
  );

  if (Object.keys(translated.specifications).length > 0) {
    try {
      translated.specifications_sw =
        await translateSpecificationsToSwahili(
          translated.specifications
        );
    } catch (error) {
      console.error("Specifications translation failed:", error);
    }
  }

  return translated;
}

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const { data: seller, error: sellerError } = await supabase
      .from("sellers")
      .select("id, status, is_archived")
      .eq("user_id", user.id)
      .maybeSingle();

    if (sellerError) {
      return NextResponse.json({ error: sellerError.message }, { status: 500 });
    }

    if (!seller) {
      return NextResponse.json(
        { error: "Seller profile not found." },
        { status: 404 }
      );
    }

    if (seller.is_archived || seller.status === "suspended") {
      return NextResponse.json(
        { error: "This seller account is archived or suspended." },
        { status: 403 }
      );
    }

    if (seller.status !== "approved") {
      return NextResponse.json(
        { error: "Your seller account must be approved to access seller products." },
        { status: 403 }
      );
    }

    const { data: vendor, error: vendorError } = await supabase
      .from("vendors")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (vendorError) {
      return NextResponse.json({ error: vendorError.message }, { status: 500 });
    }

    if (!vendor) {
      return NextResponse.json(
        { error: "Vendor profile not found. Please contact support." },
        { status: 404 }
      );
    }

    if (vendor.status !== "active") {
      return NextResponse.json(
        { error: "Your vendor account is not active. Please contact support." },
        { status: 403 }
      );
    }

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("vendor_id", vendor.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ products: data || [], seller });
  } catch {
    return NextResponse.json(
      { error: "Unable to load seller products." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const { data: seller, error: sellerError } = await supabase
      .from("sellers")
      .select("id, status, is_archived, subscription_required")
      .eq("user_id", user.id)
      .maybeSingle();

    if (sellerError) {
      return NextResponse.json({ error: sellerError.message }, { status: 500 });
    }

    if (!seller || seller.is_archived || seller.status !== "approved") {
      return NextResponse.json(
        { error: "Your seller account must be approved before adding products." },
        { status: 403 }
      );
    }

    const { data: vendor, error: vendorError } = await supabase
      .from("vendors")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (vendorError) {
      return NextResponse.json({ error: vendorError.message }, { status: 500 });
    }

    if (!vendor || vendor.status !== "active") {
      return NextResponse.json(
        { error: "Your vendor account is not active. Please contact support." },
        { status: 403 }
      );
    }

    // Load the seller's latest subscription using the server-only admin client.
    const adminDb = getAdminDatabase();

    let { data: latestSubscription, error: subscriptionError } =
      await adminDb
        .from("seller_subscriptions")
        .select("id, plan_id, plan_name, product_limit, commission_rate, starts_at, ends_at, grace_period_days, status")
        .eq("seller_id", seller.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (subscriptionError) {
      console.error("Seller subscription check failed:", subscriptionError);
      return NextResponse.json(
        { error: "Unable to verify your plan. Please contact support." },
        { status: 500 }
      );
    }

    // Newly approved sellers with no subscription history receive the Free plan.
    if (!latestSubscription) {
      const { data: freePlan, error: freePlanError } = await adminDb
        .from("seller_plans")
        .select("id, name, product_limit, commission_rate")
        .eq("slug", "free")
        .eq("is_active", true)
        .maybeSingle();

      if (freePlanError || !freePlan) {
        console.error("Free plan lookup failed:", freePlanError);
        return NextResponse.json(
          { error: "The Free plan is currently unavailable. Please contact support." },
          { status: 500 }
        );
      }

      const now = new Date();
      const endsAt = new Date(now);
      endsAt.setMonth(endsAt.getMonth() + 3);

      const { data: createdSubscription, error: createSubscriptionError } =
        await adminDb
          .from("seller_subscriptions")
          .insert({
            seller_id: seller.id,
            plan_id: freePlan.id,
            plan_name: freePlan.name,
            amount: 0,
            currency: "TZS",
            starts_at: now.toISOString(),
            ends_at: endsAt.toISOString(),
            grace_period_days: 0,
            status: "active",
            billing_type: "monthly",
            duration_months: 1,
            product_limit: freePlan.product_limit,
            commission_rate: freePlan.commission_rate,
            activated_at: now.toISOString(),
          })
          .select("id, plan_id, plan_name, product_limit, commission_rate, starts_at, ends_at, grace_period_days, status")
          .single();

      if (createSubscriptionError || !createdSubscription) {
        console.error("Free plan activation failed:", createSubscriptionError);
        return NextResponse.json(
          { error: "Unable to activate the Free plan. Please contact support." },
          { status: 500 }
        );
      }

      latestSubscription = createdSubscription;
    }

    const now = Date.now();
    const startTime = latestSubscription.starts_at
      ? new Date(latestSubscription.starts_at).getTime()
      : NaN;
    const endTime = latestSubscription.ends_at
      ? new Date(latestSubscription.ends_at).getTime()
      : NaN;
    const graceDays = Math.max(
      0,
      Number(latestSubscription.grace_period_days || 0)
    );
    const accessEndTime = endTime + graceDays * 24 * 60 * 60 * 1000;

    const subscriptionValid =
      latestSubscription.status?.toLowerCase() === "active" &&
      Number.isFinite(startTime) &&
      Number.isFinite(endTime) &&
      now >= startTime &&
      now <= accessEndTime;

    if (!subscriptionValid) {
      return NextResponse.json(
        {
          code: "SUBSCRIPTION_REQUIRED",
          title: "Subscription renewal required",
          error: "Your plan is not active or has expired. Please renew or upgrade your plan. Your existing products and order management remain accessible.",
          action: "UPGRADE_SUBSCRIPTION",
          plan: latestSubscription.plan_name,
        },
        { status: 402 }
      );
    }

    // Count every product belonging to this seller, including pending and rejected products.
    const { count: productCount, error: productCountError } = await adminDb
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("vendor_id", vendor.id);

    if (productCountError) {
      console.error("Seller product count failed:", productCountError);
      return NextResponse.json(
        { error: "Unable to verify your product limit. Please try again." },
        { status: 500 }
      );
    }

    const productLimit = latestSubscription.product_limit;
    const currentProductCount = productCount ?? 0;

    if (productLimit !== null && currentProductCount >= Number(productLimit)) {
      return NextResponse.json(
        {
          code: "PRODUCT_LIMIT_REACHED",
          title: "Product limit reached",
          error: `Your ${latestSubscription.plan_name} plan allows ${productLimit} products. You currently have ${currentProductCount}. Upgrade your plan to add more products. Your existing products and order management remain accessible.`,
          action: "UPGRADE_SUBSCRIPTION",
          plan: latestSubscription.plan_name,
          product_limit: productLimit,
          product_count: currentProductCount,
        },
        { status: 402 }
      );
    }

    const body = await request.json();

    const name = String(body.name || "").trim();
    const category = String(body.category || "").trim();
    const price = Number(body.price);
    const stock = Number(body.stock ?? 0);

    if (!name || !category || !Number.isFinite(price) || price <= 0) {
      return NextResponse.json(
        { error: "Product name, category and a valid price are required." },
        { status: 400 }
      );
    }

    if (!Number.isInteger(stock) || stock < 0) {
      return NextResponse.json(
        { error: "Stock must be a whole number greater than or equal to zero." },
        { status: 400 }
      );
    }

    const stringArray = (value: unknown): string[] =>
      Array.isArray(value)
        ? value.map((item) => String(item).trim()).filter(Boolean)
        : [];

    const images = stringArray(body.images);
    const videos = stringArray(body.videos);
    const colors = stringArray(body.colors);
    const sizes = stringArray(body.sizes);
    const features = stringArray(body.key_features);

    const specifications: Record<string, string> =
      body.specifications &&
      typeof body.specifications === "object" &&
      !Array.isArray(body.specifications)
        ? Object.fromEntries(
            Object.entries(body.specifications).map(([key, value]) => [
              String(key).trim(),
              String(value ?? "").trim(),
            ]).filter(([key, value]) => key && value)
          )
        : {};

    if (features.length) {
      specifications["Key Features"] = features.join("; ");
    }

    if (!images.length) {
      return NextResponse.json(
        { error: "Please upload at least one product image." },
        { status: 400 }
      );
    }

    const product: Record<string, any> = {
      name,
      category,
      price,
      old_price: Number(body.old_price) > 0 ? Number(body.old_price) : null,
      stock,
      description: String(body.description || "").trim(),
      image: images[0],
      images,
      videos,
      colors,
      sizes,
      specifications,
      weight_kg: Number(body.weight_kg) > 0 ? Number(body.weight_kg) : null,
      vendor_id: vendor.id,
      approval_status: "pending",
    };

    const translatedProduct = await addTranslations(product);

    const { data, error } = await supabase
      .from("products")
      .insert(translatedProduct)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ product: data }, { status: 201 });
  } catch (error) {
    console.error("Seller product submission error:", error);

    return NextResponse.json(
      { error: "Unable to submit product. Please try again." },
      { status: 500 }
    );
  }
}
