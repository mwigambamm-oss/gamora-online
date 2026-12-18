import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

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

    const db = result.database;

    const [submissionsResult, methodsResult, plansResult, pricesResult] =
      await Promise.all([
        db.from("seller_payment_submissions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
        db.from("seller_payment_methods")
          .select("*")
          .order("id"),
        db.from("seller_plans")
          .select("*")
          .order("sort_order"),
        db.from("seller_plan_prices")
          .select("*")
          .order("plan_id")
          .order("duration_months"),
      ]);

    const queryErrors = [
      submissionsResult.error,
      methodsResult.error,
      plansResult.error,
      pricesResult.error,
    ].filter(Boolean);

    if (queryErrors.length) {
      console.error("Admin billing GET:", queryErrors);
      return NextResponse.json(
        { error: "Unable to load billing management data." },
        { status: 500 }
      );
    }

    const submissions = submissionsResult.data || [];
    const sellerIds = [...new Set(submissions.map((item) => item.seller_id))];

    const { data: sellers, error: sellersError } = sellerIds.length
      ? await db.from("sellers")
          .select("id,shop_name,owner_name,phone,email")
          .in("id", sellerIds)
      : { data: [], error: null };

    if (sellersError) {
      return NextResponse.json({ error: sellersError.message }, { status: 500 });
    }

    const sellerMap = new Map((sellers || []).map((seller) => [seller.id, seller]));

    const submissionsWithDetails = await Promise.all(
      submissions.map(async (submission) => {
        const { data: receipt } = await db.storage
          .from("seller-payment-receipts")
          .createSignedUrl(submission.receipt_path, 300);

        return {
          ...submission,
          seller: sellerMap.get(submission.seller_id) || null,
          receipt_url: receipt?.signedUrl || null,
        };
      })
    );

    return NextResponse.json({
      submissions: submissionsWithDetails,
      payment_methods: methodsResult.data || [],
      plans: plansResult.data || [],
      prices: pricesResult.data || [],
    });
  } catch (error) {
    console.error("Admin billing GET:", error);
    return NextResponse.json(
      { error: "Unable to load billing management data." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const result = await getAdminDatabase();

    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const db = result.database;
    const body = await request.json();
    const action = String(body.action || "");
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : null;

    if (action === "verify" || action === "reject" || action === "receipt_requested") {
      const submissionId = Number(body.submission_id);

      if (!Number.isSafeInteger(submissionId) || submissionId <= 0) {
        return NextResponse.json({ error: "Invalid payment submission ID." }, { status: 400 });
      }

      if (action === "verify") {
        const { data, error } = await db.rpc("admin_verify_seller_payment", {
          p_submission_id: submissionId,
          p_admin_user_id: result.admin.id,
          p_admin_notes: notes,
        });

        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }

        return NextResponse.json({
          success: true,
          message: "Payment verified and subscription activated.",
          subscription_id: data,
        });
      }

      const newStatus = action === "reject" ? "rejected" : "receipt_requested";

      const { data: submission, error: lookupError } = await db
        .from("seller_payment_submissions")
        .select("id,seller_id,status,subscription_id")
        .eq("id", submissionId)
        .maybeSingle();

      if (lookupError) {
        return NextResponse.json({ error: lookupError.message }, { status: 500 });
      }

      if (!submission) {
        return NextResponse.json({ error: "Payment submission not found." }, { status: 404 });
      }

      if (submission.status === "verified" || submission.subscription_id) {
        return NextResponse.json(
          { error: "A verified payment cannot be rejected or reopened." },
          { status: 409 }
        );
      }

      if (!["pending", "receipt_requested"].includes(submission.status)) {
        return NextResponse.json(
          { error: "This payment submission can no longer be changed." },
          { status: 409 }
        );
      }

      const { error } = await db
        .from("seller_payment_submissions")
        .update({
          status: newStatus,
          admin_notes: notes,
          updated_at: new Date().toISOString(),
        })
        .eq("id", submissionId)
        .in("status", ["pending", "receipt_requested"]);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      await db.from("seller_admin_audit_logs").insert({
        seller_id: submission.seller_id,
        actor_user_id: result.admin.id,
        action: action === "reject" ? "payment_rejected" : "receipt_requested",
        details: { submission_id: submissionId, notes },
      });

      return NextResponse.json({ success: true, status: newStatus });
    }

    if (action === "update_method") {
      const provider = String(body.provider || "").toUpperCase();

      if (!["NMB", "CRDB", "M-PESA"].includes(provider)) {
        return NextResponse.json({ error: "Invalid payment provider." }, { status: 400 });
      }

      const accountName = String(body.account_name || "").trim();
      const accountNumber = String(body.account_number || "").trim();
      const instructions = String(body.instructions || "").trim();
      const isActive = body.is_active === true;

      if (isActive && (!accountName || !accountNumber)) {
        return NextResponse.json(
          { error: "Enter the account name and account number before activating this method." },
          { status: 400 }
        );
      }

      const { error } = await db
        .from("seller_payment_methods")
        .update({
          account_name: accountName || null,
          account_number: accountNumber || null,
          instructions: instructions || null,
          is_active: isActive,
          updated_at: new Date().toISOString(),
        })
        .eq("provider", provider);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ success: true });
    }

    if (action === "update_price") {
      const priceId = Number(body.price_id);
      const price = Number(body.price);

      if (!Number.isSafeInteger(priceId) || priceId <= 0 || !Number.isFinite(price) || price < 0) {
        return NextResponse.json({ error: "Enter a valid package price." }, { status: 400 });
      }

      const { error } = await db
        .from("seller_plan_prices")
        .update({ price, updated_at: new Date().toISOString() })
        .eq("id", priceId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ success: true });
    }

    if (action === "update_plan") {
      const planId = Number(body.plan_id);
      const productLimit = body.product_limit === "" || body.product_limit === null
        ? null
        : Number(body.product_limit);
      const commissionRate = Number(body.commission_rate);

      if (
        !Number.isSafeInteger(planId) || planId <= 0 ||
        (productLimit !== null && (!Number.isSafeInteger(productLimit) || productLimit < 0)) ||
        !Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100
      ) {
        return NextResponse.json({ error: "Enter valid plan limits and commission." }, { status: 400 });
      }

      const { error } = await db
        .from("seller_plans")
        .update({
          product_limit: productLimit,
          commission_rate: commissionRate,
          updated_at: new Date().toISOString(),
        })
        .eq("id", planId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Unsupported billing action." }, { status: 400 });
  } catch (error) {
    console.error("Admin billing PATCH:", error);
    return NextResponse.json(
      { error: "Unable to process billing management request." },
      { status: 500 }
    );
  }
}
