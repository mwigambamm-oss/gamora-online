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

async function getAuthenticatedSeller() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { error: "Please log in.", status: 401 as const };
  }

  const adminDb = getAdminDatabase();
  const { data: seller, error: sellerError } = await adminDb
    .from("sellers")
    .select("id,user_id,shop_name,status,is_archived")
    .eq("user_id", user.id)
    .maybeSingle();

  if (sellerError) {
    console.error("Seller billing lookup:", sellerError.message);
    return { error: "Unable to verify seller account.", status: 500 as const };
  }

  if (!seller) {
    return { error: "Seller account not found.", status: 404 as const };
  }

  if (seller.is_archived || seller.status === "suspended") {
    return { error: "This seller account is suspended or archived.", status: 403 as const };
  }

  if (seller.status !== "approved") {
    return { error: "Your seller account must be approved before using billing.", status: 403 as const };
  }

  return { user, seller, adminDb };
}

export async function GET() {
  try {
    const result = await getAuthenticatedSeller();

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { seller, adminDb } = result;

    const [
      plansResult,
      pricesResult,
      methodsResult,
      submissionsResult,
      subscriptionResult,
    ] = await Promise.all([
      adminDb
        .from("seller_plans")
        .select("id,name,slug,description,product_limit,commission_rate,features,sort_order")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),

      adminDb
        .from("seller_plan_prices")
        .select("id,plan_id,billing_type,duration_months,price,currency")
        .eq("is_active", true)
        .order("duration_months", { ascending: true }),

      adminDb
        .from("seller_payment_methods")
        .select("id,provider,account_name,account_number,instructions")
        .eq("is_active", true)
        .order("id", { ascending: true }),

      adminDb
        .from("seller_payment_submissions")
        .select("id,plan_name,billing_type,duration_months,amount,currency,payment_method,payer_name,transaction_reference,paid_at,receipt_path,status,admin_notes,created_at,updated_at")
        .eq("seller_id", seller.id)
        .order("created_at", { ascending: false })
        .limit(30),

      adminDb
        .from("seller_subscriptions")
        .select("id,plan_id,plan_name,amount,currency,starts_at,ends_at,grace_period_days,status,billing_type,duration_months,product_limit,commission_rate,activated_at")
        .eq("seller_id", seller.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const errors = [
      plansResult.error,
      pricesResult.error,
      methodsResult.error,
      submissionsResult.error,
      subscriptionResult.error,
    ].filter(Boolean);

    if (errors.length) {
      console.error(
        "Seller billing queries:",
        errors.map((item) => item?.message)
      );

      return NextResponse.json(
        { error: "Unable to load billing information." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      seller: {
        id: seller.id,
        shop_name: seller.shop_name,
      },
      plans: plansResult.data || [],
      prices: pricesResult.data || [],
      payment_methods: methodsResult.data || [],
      submissions: submissionsResult.data || [],
      subscription: subscriptionResult.data || null,
    });
  } catch (error) {
    console.error("Seller billing GET:", error);
    return NextResponse.json(
      { error: "Unable to load seller billing information." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const result = await getAuthenticatedSeller();

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { user, seller, adminDb } = result;
    const body = await request.json();

    const planPriceId = Number(body.plan_price_id);
    const paymentMethod = String(body.payment_method || "").trim().toUpperCase();
    const payerName = String(body.payer_name || "").trim();
    const transactionReference = String(body.transaction_reference || "").trim();
    const receiptPath = String(body.receipt_path || "").trim();
    const paidAt = body.paid_at ? String(body.paid_at) : null;

    if (!Number.isSafeInteger(planPriceId) || planPriceId <= 0) {
      return NextResponse.json(
        { error: "Select a valid subscription package." },
        { status: 400 }
      );
    }

    if (!["NMB", "CRDB", "M-PESA"].includes(paymentMethod)) {
      return NextResponse.json(
        { error: "Select a valid payment method." },
        { status: 400 }
      );
    }

    if (payerName.length < 2 || payerName.length > 150) {
      return NextResponse.json(
        { error: "Enter the name of the person who made the payment." },
        { status: 400 }
      );
    }

    if (transactionReference.length < 3 || transactionReference.length > 120) {
      return NextResponse.json(
        { error: "Enter a valid payment transaction reference." },
        { status: 400 }
      );
    }

    if (
      !receiptPath ||
      receiptPath.length > 500 ||
      !receiptPath.startsWith(`${user.id}/`) ||
      receiptPath.split("/").some((part: string) => !part || part === "." || part === "..")
    ) {
      return NextResponse.json(
        { error: "Upload a valid payment receipt to your seller folder." },
        { status: 400 }
      );
    }

    if (paidAt && !Number.isFinite(new Date(paidAt).getTime())) {
      return NextResponse.json(
        { error: "Enter a valid payment date." },
        { status: 400 }
      );
    }

    const { data: price, error: priceError } = await adminDb
      .from("seller_plan_prices")
      .select(`
        id,plan_id,billing_type,duration_months,price,currency,is_active,
        plan:seller_plans!inner(
          id,name,slug,product_limit,commission_rate,is_active
        )
      `)
      .eq("id", planPriceId)
      .eq("is_active", true)
      .maybeSingle();

    if (priceError) {
      console.error("Billing price lookup:", priceError.message);
      return NextResponse.json(
        { error: "Unable to verify selected package." },
        { status: 500 }
      );
    }

    const plan = Array.isArray(price?.plan) ? price.plan[0] : price?.plan;

    if (!price || !plan || !plan.is_active) {
      return NextResponse.json(
        { error: "This subscription package is no longer available." },
        { status: 404 }
      );
    }

    if (plan.slug === "free" || Number(price.price) <= 0) {
      return NextResponse.json(
        { error: "The Free Plan is assigned automatically and does not require payment." },
        { status: 400 }
      );
    }

    const { data: method, error: methodError } = await adminDb
      .from("seller_payment_methods")
      .select("provider,is_active")
      .eq("provider", paymentMethod)
      .eq("is_active", true)
      .maybeSingle();

    if (methodError) {
      console.error("Payment method lookup:", methodError.message);
      return NextResponse.json(
        { error: "Unable to verify payment method." },
        { status: 500 }
      );
    }

    if (!method) {
      return NextResponse.json(
        { error: "This payment method is currently unavailable." },
        { status: 400 }
      );
    }

    // Verify that the uploaded receipt exists in the seller's private folder.
    const { data: receipt, error: receiptError } = await adminDb.storage
      .from("seller-payment-receipts")
      .createSignedUrl(receiptPath, 60);

    if (receiptError || !receipt?.signedUrl) {
      return NextResponse.json(
        { error: "The receipt could not be verified. Please upload it again." },
        { status: 400 }
      );
    }


    const { data: submission, error: insertError } = await adminDb
      .from("seller_payment_submissions")
      .insert({
        seller_id: seller.id,
        plan_id: plan.id,
        plan_price_id: price.id,
        plan_name: plan.name,
        billing_type: price.billing_type,
        duration_months: price.duration_months,
        product_limit: plan.product_limit,
        commission_rate: plan.commission_rate,
        amount: price.price,
        currency: price.currency,
        payment_method: paymentMethod,
        payer_name: payerName,
        transaction_reference: transactionReference,
        paid_at: paidAt,
        receipt_path: receiptPath,
        status: "pending",
      })
      .select("id,plan_name,billing_type,duration_months,amount,currency,payment_method,transaction_reference,status,created_at")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return NextResponse.json(
          { error: "This transaction reference has already been submitted. Check the reference or contact support." },
          { status: 409 }
        );
      }

      console.error("Payment submission insert:", insertError.message);
      return NextResponse.json(
        { error: "Unable to submit payment details. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        message: "Payment receipt submitted successfully. Your subscription will be activated after administrator verification.",
        submission,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Seller billing POST:", error);
    return NextResponse.json(
      { error: "Unable to submit payment information." },
      { status: 500 }
    );
  }
}
