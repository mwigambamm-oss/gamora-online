import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";

async function getAdminDatabase() {
  const cookieStore = await cookies();

  const authClient = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(items) {
          try {
            items.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {}
        },
      },
    }
  );

  const { data: { user }, error } = await authClient.auth.getUser();

  if (error || user?.email?.toLowerCase() !== "officialgamoraonline@gmail.com") {
    return { error: "Unauthorized", status: 403 as const };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    return { error: "Server database configuration is missing.", status: 500 as const };
  }

  return {
    database: createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    }),
    admin: user,
  };
}

export async function GET() {
  try {
    const result = await getAdminDatabase();

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const [sellersResult, vendorsResult, productsResult] = await Promise.all([
      result.database
        .from("sellers")
        .select("*")
        .order("created_at", { ascending: false }),
      result.database
        .from("vendors")
        .select("id,user_id,business_name,status"),
      result.database
        .from("products")
        .select("*")
        .eq("approval_status", "pending")
        .not("vendor_id", "is", null)
        .order("created_at", { ascending: false }),
    ]);

    if (sellersResult.error) {
      return NextResponse.json({ error: sellersResult.error.message }, { status: 500 });
    }

    if (vendorsResult.error) {
      return NextResponse.json({ error: vendorsResult.error.message }, { status: 500 });
    }

    if (productsResult.error) {
      return NextResponse.json({ error: productsResult.error.message }, { status: 500 });
    }

    const vendorRecordsByUser = new Map<string, typeof vendorsResult.data>();
    for (const vendor of vendorsResult.data || []) {
      const userVendors = vendorRecordsByUser.get(vendor.user_id) || [];
      userVendors.push(vendor);
      vendorRecordsByUser.set(vendor.user_id, userVendors);
    }

    return NextResponse.json({
      sellers: (sellersResult.data || []).map((seller) => {
        const matchingVendors = vendorRecordsByUser.get(seller.user_id) || [];
        return {
          ...seller,
          vendor: matchingVendors[0] || null,
          vendor_count: matchingVendors.length,
        };
      }),
      products: productsResult.data || [],
    });
  } catch {
    return NextResponse.json({ error: "Unable to load seller management data." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const result = await getAdminDatabase();

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const body = await request.json();
    const type = body.type;
    const id = body.id;
    const status = body.status;

    if (!["seller", "product"].includes(type) || !["approved", "rejected"].includes(status)) {
      return NextResponse.json({ error: "Invalid approval request." }, { status: 400 });
    }

    if (
      (type === "seller" && (!Number.isSafeInteger(Number(id)) || Number(id) < 1)) ||
      (type === "product" && (!Number.isSafeInteger(Number(id)) || Number(id) < 1))
    ) {
      return NextResponse.json({ error: "A valid record ID is required." }, { status: 400 });
    }

    if (type === "seller") {
      const requestHeaders = await headers();
      const forwardedFor = requestHeaders.get("x-forwarded-for");

      const ipAddress =
        forwardedFor?.split(",")[0]?.trim() ||
        requestHeaders.get("x-real-ip") ||
        null;

      const adminName =
        result.admin.user_metadata?.full_name ||
        result.admin.user_metadata?.name ||
        result.admin.email ||
        "Administrator";

      const { data, error } = await result.database.rpc(
        "admin_review_seller",
        {
          p_seller_id: Number(id),
          p_status: status,
          p_admin_user_id: result.admin.id,
          p_admin_name: adminName,
          p_ip_address: ipAddress,
          p_user_agent: requestHeaders.get("user-agent"),
        }
      );

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ success: true, data });
    }

    const { data, error } = await result.database
      .from("products")
      .update({ approval_status: status })
      .eq("id", Number(id))
      .eq("approval_status", "pending")
      .not("vendor_id", "is", null)
      .select("*")
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (!data) {
      return NextResponse.json({
        error: "Product not found or it has already been reviewed.",
      }, { status: 404 });
    }

    return NextResponse.json({ success: true, data });
  } catch {
    return NextResponse.json({ error: "Unable to update approval status." }, { status: 500 });
  }
}
