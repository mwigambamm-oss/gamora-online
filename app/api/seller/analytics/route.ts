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
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function getRangeStart(range: string) {
  const now = new Date();
  const tzNow = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const start = new Date(tzNow);

  if (range === "today") {
    start.setUTCHours(0, 0, 0, 0);
  } else if (range === "7d") {
    start.setUTCDate(start.getUTCDate() - 6);
    start.setUTCHours(0, 0, 0, 0);
  } else if (range === "12m") {
    start.setUTCMonth(start.getUTCMonth() - 11, 1);
    start.setUTCHours(0, 0, 0, 0);
  } else {
    start.setUTCDate(start.getUTCDate() - 29);
    start.setUTCHours(0, 0, 0, 0);
  }

  return new Date(start.getTime() - 3 * 60 * 60 * 1000).toISOString();
}

export async function GET(request: Request) {
  let diagnosticStage = "authentication";
  try {
    const auth = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await auth.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    diagnosticStage = "seller database lookup";
    const db = getAdminDatabase();

    const { data: seller, error: sellerError } = await db
      .from("sellers")
      .select("id,status,is_archived,commission_rate")
      .eq("user_id", user.id)
      .maybeSingle();

    if (sellerError) throw sellerError;

    if (!seller || seller.is_archived || seller.status !== "approved") {
      return NextResponse.json(
        { error: "An approved seller account is required." },
        { status: 403 }
      );
    }

    diagnosticStage = "vendor lookup";
    const { data: vendor, error: vendorError } = await db
      .from("vendors")
      .select("id,status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (vendorError) throw vendorError;

    if (!vendor || vendor.status !== "active") {
      return NextResponse.json(
        { error: "Your seller store is not active." },
        { status: 403 }
      );
    }

    const params = new URL(request.url).searchParams;
    const range = params.get("range") || "30d";
    const allowedRanges = ["today", "7d", "30d", "12m"];
    const selectedRange = allowedRanges.includes(range) ? range : "30d";
    const startDate = getRangeStart(selectedRange);

    diagnosticStage = "vendor orders query";
    const { data: vendorOrders, error: ordersError } = await db
      .from("vendor_orders")
      .select("id,order_id,status,subtotal,created_at")
      .eq("vendor_id", vendor.id)
      .gte("created_at", startDate)
      .order("created_at", { ascending: false });

    if (ordersError) throw ordersError;

    const rows = vendorOrders || [];
    const orderIds = [...new Set(rows.map((row) => row.order_id))];

    let orderDetails: any[] = [];
    let orderItems: any[] = [];

    if (orderIds.length) {
      diagnosticStage = "order details and items queries";
      const [detailsResult, itemsResult] = await Promise.all([
        db.from("orders")
          .select("id,order_number,customer_name,customer_phone,status,created_at")
          .in("id", orderIds),
        db.from("order_items")
          .select("id,order_id,product_id,product_name,price,quantity,total")
          .eq("vendor_id", vendor.id)
          .in("order_id", orderIds),
      ]);

      if (detailsResult.error) throw detailsResult.error;
      if (itemsResult.error) throw itemsResult.error;

      orderDetails = detailsResult.data || [];
      orderItems = itemsResult.data || [];
    }

    const detailsMap = new Map(orderDetails.map((order) => [order.id, order]));
    const completed = rows.filter((row) => row.status === "Completed");
    const pending = rows.filter((row) =>
      !["Completed", "Cancelled"].includes(row.status)
    );
    const cancelled = rows.filter((row) => row.status === "Cancelled");

    const revenue = completed.reduce(
      (sum, row) => sum + Number(row.subtotal || 0), 0
    );
    const commissionRate = Number(seller.commission_rate || 0);
    const commission = revenue * commissionRate / 100;
    const payout = revenue - commission;
    const completedIds = new Set(completed.map((row) => row.order_id));
    const completedItems = orderItems.filter((item) =>
      completedIds.has(item.order_id)
    );

    const productsSold = completedItems.reduce(
      (sum, item) => sum + Number(item.quantity || 0), 0
    );

    const productTotals = new Map<string, {
      product_id: number | null;
      name: string;
      quantity: number;
      revenue: number;
    }>();

    for (const item of completedItems) {
      const key = String(item.product_id ?? item.product_name);
      const current = productTotals.get(key) || {
        product_id: item.product_id ?? null,
        name: item.product_name || "Product",
        quantity: 0,
        revenue: 0,
      };
      current.quantity += Number(item.quantity || 0);
      current.revenue += Number(item.total || 0);
      productTotals.set(key, current);
    }

    const topProducts = [...productTotals.values()]
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);

    const customerMap = new Map<string, {
      name: string;
      phone: string | null;
      orders: number;
      spent: number;
    }>();

    for (const row of rows) {
      if (row.status === "Cancelled") continue;
      const order = detailsMap.get(row.order_id);
      if (!order) continue;

      const key = order.customer_phone || order.customer_name || `order-${row.order_id}`;
      const current = customerMap.get(key) || {
        name: order.customer_name || "Customer",
        phone: order.customer_phone || null,
        orders: 0,
        spent: 0,
      };
      current.orders += 1;
      if (row.status === "Completed") {
        current.spent += Number(row.subtotal || 0);
      }
      customerMap.set(key, current);
    }

    const chartMap = new Map<string, number>();
    const useMonthly = selectedRange === "12m";

    for (const row of completed) {
      const date = new Date(row.created_at);
      const key = useMonthly
        ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
        : `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;

      chartMap.set(key, (chartMap.get(key) || 0) + Number(row.subtotal || 0));
    }

    const chart = [...chartMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date, amount }));

    const recentOrders = rows.slice(0, 8).map((row) => ({
      id: row.id,
      order_id: row.order_id,
      status: row.status,
      subtotal: Number(row.subtotal || 0),
      created_at: row.created_at,
      order_number: detailsMap.get(row.order_id)?.order_number || `#${row.order_id}`,
      customer_name: detailsMap.get(row.order_id)?.customer_name || "Customer",
    }));

    diagnosticStage = "response formatting";
    return NextResponse.json({
      range: selectedRange,
      summary: {
        totalOrders: rows.length,
        completedOrders: completed.length,
        pendingOrders: pending.length,
        cancelledOrders: cancelled.length,
        revenue,
        commission,
        payout,
        commissionRate,
        productsSold,
        averageOrderValue: completed.length ? revenue / completed.length : 0,
        uniqueCustomers: customerMap.size,
      },
      chart,
      topProducts,
      customers: [...customerMap.values()]
        .sort((a, b) => b.spent - a.spent)
        .slice(0, 10),
      recentOrders,
    });
  } catch (error: any) {
    const diagnostic = {
      stage: diagnosticStage,
      message: error?.message ?? String(error),
      code: error?.code ?? null,
      details: error?.details ?? null,
      hint: error?.hint ?? null,
      stack: error?.stack ?? null,
    };

    console.error("SELLER_ANALYTICS_DIAGNOSTIC " + JSON.stringify(diagnostic));

    return NextResponse.json(
      { error: "Unable to load seller analytics.", diagnostic },
      { status: 500 }
    );
  }
}
