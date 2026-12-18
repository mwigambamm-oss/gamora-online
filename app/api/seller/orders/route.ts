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

async function getActiveVendor() {
  const authClient = await createSupabaseServerClient();
  const { data: { user }, error: authError } =
    await authClient.auth.getUser();

  if (authError || !user) {
    return { error: "Please log in.", status: 401 as const };
  }

  const db = getAdminDatabase();

  const { data: seller, error: sellerError } = await db
    .from("sellers")
    .select("id,status,is_archived")
    .eq("user_id", user.id)
    .maybeSingle();

  if (sellerError) {
    return { error: sellerError.message, status: 500 as const };
  }

  if (!seller || seller.is_archived || seller.status !== "approved") {
    return {
      error: "Your seller account must be approved to access seller orders.",
      status: 403 as const,
    };
  }

  const { data: vendor, error } = await db
    .from("vendors")
    .select("id,status")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return { error: error.message, status: 500 as const };
  }

  if (!vendor || vendor.status !== "active") {
    return {
      error: "Your seller account is not active.",
      status: 403 as const,
    };
  }

  return { db, vendor };
}

export async function GET() {
  try {
    const access = await getActiveVendor();

    if ("error" in access) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      );
    }

    const { db, vendor } = access;

    const { data: vendorOrders, error: vendorOrdersError } = await db
      .from("vendor_orders")
      .select("id,order_id,vendor_id,status,subtotal,created_at,updated_at")
      .eq("vendor_id", vendor.id)
      .order("created_at", { ascending: false });

    if (vendorOrdersError) throw vendorOrdersError;

    if (!vendorOrders?.length) {
      return NextResponse.json({ orders: [] });
    }

    const orderIds = [...new Set(vendorOrders.map((item) => item.order_id))];

    const { data: orders, error: ordersError } = await db
      .from("orders")
      .select(
        "id,order_number,customer_name,customer_phone,customer_address,customer_notes,delivery_method,delivery_fee,status,total,created_at"
      )
      .in("id", orderIds);

    if (ordersError) throw ordersError;

    const { data: items, error: itemsError } = await db
      .from("order_items")
      .select(
        "id,order_id,product_id,product_name,price,quantity,total,selected_color,selected_size"
      )
      .eq("vendor_id", vendor.id)
      .in("order_id", orderIds);

    if (itemsError) throw itemsError;

    const orderMap = new Map(
      (orders || []).map((order) => [order.id, order])
    );

    const sellerOrders = vendorOrders.map((vendorOrder) => ({
      ...vendorOrder,
      order: orderMap.get(vendorOrder.order_id) || null,
      items: (items || []).filter(
        (item) => item.order_id === vendorOrder.order_id
      ),
    }));

    return NextResponse.json({ orders: sellerOrders });
  } catch (error) {
    console.error("Seller orders GET error:", error);
    return NextResponse.json(
      { error: "Unable to load seller orders." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const access = await getActiveVendor();

    if ("error" in access) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      );
    }

    const { db, vendor } = access;
    const body = await request.json();

    const vendorOrderId = Number(body.vendor_order_id);
    const nextStatus = String(body.status || "");

    if (!Number.isInteger(vendorOrderId) || vendorOrderId <= 0) {
      return NextResponse.json(
        { error: "Invalid seller order." },
        { status: 400 }
      );
    }

    const allowedTransitions: Record<string, string> = {
      Pending: "Confirmed",
      Confirmed: "Processing",
      Processing: "Ready for Delivery",
    };

    const { data: current, error: lookupError } = await db
      .from("vendor_orders")
      .select("id,status")
      .eq("id", vendorOrderId)
      .eq("vendor_id", vendor.id)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (!current) {
      return NextResponse.json(
        { error: "Order not found." },
        { status: 404 }
      );
    }

    if (allowedTransitions[current.status] !== nextStatus) {
      return NextResponse.json(
        { error: "This status transition is not allowed." },
        { status: 400 }
      );
    }

    const { data: updated, error: updateError } = await db
      .from("vendor_orders")
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", vendorOrderId)
      .eq("vendor_id", vendor.id)
      .eq("status", current.status)
      .select("id,status,updated_at")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updated) {
      return NextResponse.json(
        { error: "Order status changed. Refresh and try again." },
        { status: 409 }
      );
    }

    return NextResponse.json({ vendor_order: updated });
  } catch (error) {
    console.error("Seller orders PATCH error:", error);
    return NextResponse.json(
      { error: "Unable to update seller order." },
      { status: 500 }
    );
  }
}
