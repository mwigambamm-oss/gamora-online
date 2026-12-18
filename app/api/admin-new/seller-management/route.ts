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
    const action = body.action;

    if (type === "seller" && action) {
      const sellerId = Number(id);

      if (!Number.isSafeInteger(sellerId) || sellerId < 1) {
        return NextResponse.json({ error: "A valid seller ID is required." }, { status: 400 });
      }

      const { data: seller, error: sellerFetchError } = await result.database
        .from("sellers")
        .select("*")
        .eq("id", sellerId)
        .maybeSingle();

      if (sellerFetchError) {
        return NextResponse.json({ error: sellerFetchError.message }, { status: 400 });
      }
      if (!seller) {
        return NextResponse.json({ error: "Seller not found." }, { status: 404 });
      }

      const { data: vendors, error: vendorFetchError } = await result.database
        .from("vendors")
        .select("id,user_id,business_name,status")
        .eq("user_id", seller.user_id);

      if (vendorFetchError) {
        return NextResponse.json({ error: vendorFetchError.message }, { status: 400 });
      }

      if (!vendors || vendors.length !== 1) {
        return NextResponse.json({
          error: "Seller must have exactly one linked vendor record. Reconcile vendor records first."
        }, { status: 409 });
      }

      const vendor = vendors[0];
      let sellerChanges: Record<string, unknown> = {};
      let vendorChanges: Record<string, unknown> = {};
      let auditAction = action;

      if (action === "edit") {
        const shopName = String(body.shop_name ?? "").trim();
        const ownerName = String(body.owner_name ?? "").trim();
        const phone = String(body.phone ?? "").trim();
        const email = String(body.email ?? "").trim();
        const location = String(body.location ?? "").trim();

        if (!shopName || !ownerName || !phone || !location) {
          return NextResponse.json({
            error: "Shop name, owner name, phone and location are required."
          }, { status: 400 });
        }

        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
        }

        sellerChanges = {
          shop_name: shopName,
          owner_name: ownerName,
          phone,
          email: email || null,
          location,
        };
        vendorChanges = { business_name: shopName };
      } else if (action === "suspend") {
        if (seller.status !== "approved") {
          return NextResponse.json({
            error: "Only approved sellers can be suspended."
          }, { status: 409 });
        }
        sellerChanges = { status: "suspended" };
        vendorChanges = { status: "suspended" };
      } else if (action === "activate") {
        if (seller.status !== "suspended") {
          return NextResponse.json({
            error: "Only suspended sellers can be activated."
          }, { status: 409 });
        }
        sellerChanges = { status: "approved" };
        vendorChanges = { status: "active" };
      } else if (action === "archive") {
        if (seller.is_archived) {
          return NextResponse.json({ error: "Seller is already archived." }, { status: 409 });
        }
        sellerChanges = { is_archived: true };
      } else if (action === "restore") {
        if (!seller.is_archived) {
          return NextResponse.json({ error: "Seller is not archived." }, { status: 409 });
        }
        sellerChanges = { is_archived: false };
      } else {
        return NextResponse.json({ error: "Unsupported seller action." }, { status: 400 });
      }

      const { error: sellerUpdateError } = await result.database
        .from("sellers")
        .update(sellerChanges)
        .eq("id", sellerId);

      if (sellerUpdateError) {
        return NextResponse.json({ error: sellerUpdateError.message }, { status: 400 });
      }

      if (Object.keys(vendorChanges).length) {
        const { error: vendorUpdateError } = await result.database
          .from("vendors")
          .update(vendorChanges)
          .eq("id", vendor.id);

        if (vendorUpdateError) {
          await result.database.from("sellers").update({
            shop_name: seller.shop_name,
            owner_name: seller.owner_name,
            phone: seller.phone,
            email: seller.email,
            location: seller.location,
            status: seller.status,
          }).eq("id", sellerId);

          return NextResponse.json({
            error: `Vendor update failed; seller changes were rolled back. ${vendorUpdateError.message}`
          }, { status: 400 });
        }
      }

      await result.database.from("seller_admin_audit_logs").insert({
        seller_id: sellerId,
        actor_user_id: result.admin.id,
        action: `seller_${auditAction}`,
        details: {
          before: {
            shop_name: seller.shop_name,
            status: seller.status,
            is_archived: seller.is_archived,
          },
          changes: { ...sellerChanges, vendor: vendorChanges },
        },
      });

      return NextResponse.json({ success: true, action });
    }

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

      let freePlanAssigned = false;
      let planAssignmentWarning: string | null = null;

      if (status === "approved") {
        try {
          const sellerId = Number(id);

          const { data: approvedSeller, error: sellerError } = await result.database
            .from("sellers")
            .select("id,status")
            .eq("id", sellerId)
            .maybeSingle();

          if (sellerError) throw sellerError;
          if (!approvedSeller || approvedSeller.status !== "approved") {
            throw new Error("Seller approval could not be confirmed.");
          }

          const { data: existingSubscription, error: historyError } = await result.database
            .from("seller_subscriptions")
            .select("id")
            .eq("seller_id", sellerId)
            .limit(1)
            .maybeSingle();

          if (historyError) throw historyError;

          // Never overwrite or reset an existing paid/expired subscription.
          if (!existingSubscription) {
            const { data: freePlan, error: planError } = await result.database
              .from("seller_plans")
              .select("id,name,product_limit,commission_rate")
              .eq("slug", "free")
              .eq("is_active", true)
              .maybeSingle();

            if (planError) throw planError;
            if (!freePlan) {
              throw new Error("Active Free Plan not found. Apply the seller plans migration first.");
            }

            const activatedAt = new Date();
            const endsAt = new Date(activatedAt);
            endsAt.setMonth(endsAt.getMonth() + 3);

            const { error: insertError } = await result.database
              .from("seller_subscriptions")
              .insert({
                seller_id: sellerId,
                plan_id: freePlan.id,
                plan_name: freePlan.name,
                amount: 0,
                currency: "TZS",
                starts_at: activatedAt.toISOString(),
                ends_at: endsAt.toISOString(),
                grace_period_days: 0,
                status: "active",
                billing_type: "monthly",
                duration_months: 1,
                product_limit: freePlan.product_limit,
                commission_rate: freePlan.commission_rate,
                activated_at: activatedAt.toISOString(),
                notes: "Automatically assigned when seller was approved.",
              });

            if (insertError) throw insertError;

            const { error: updateError } = await result.database
              .from("sellers")
              .update({
                subscription_required: false,
                commission_rate: freePlan.commission_rate,
              })
              .eq("id", sellerId);

            if (updateError) throw updateError;

            freePlanAssigned = true;
          }
        } catch (assignmentError) {
          console.error("Seller approved, but Free Plan assignment needs attention:", assignmentError);
          planAssignmentWarning = assignmentError instanceof Error
            ? assignmentError.message
            : "Free Plan assignment could not be completed.";
        }
      }

      return NextResponse.json({
        success: true,
        data,
        ...(status === "approved" ? { freePlanAssigned, planAssignmentWarning } : {}),
      });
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
