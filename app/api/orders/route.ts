
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { bulkUnitPrice } from "@/lib/security/marketplace-pricing.mjs";
import { createDeliveryQuote } from "@/lib/delivery/quote";
import { readLimitedBody } from "@/lib/server/read-limited-body";

const processingOrders = new Set<string>();

type OrderItem = {
  id: number;
  name: string;
  price: number;
  quantity: number;
  image?: string;
  selectedColor?: string;
  selectedSize?: string;
};

type OrderBody = {
  id?: string | number;
  customer?: {
    name?: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
  };
  location?: {
    latitude?: number | null;
    longitude?: number | null;
  };
  distanceKm?: number | null;
  deliveryFee?: number | null;
  deliveryQuote?: {
    deliveryFee?: number;
    distanceKm?: number;
    distanceMeters?: number | null;
    durationSeconds?: number | null;
    provider?: string;
    pricingVersion?: number;
    quoteCreatedAt?: string;
  } | null;
  deliveryMethod?: "pickup" | "delivery";
  paymentMethod?: "M-Pesa" | "Mix by Yas" | "NMB Bank" | "CRDB Bank" | "Cash";
  items?: OrderItem[];
  subtotal?: number;
  discountTotal?: number;
  total?: number;
  status?: string;
  createdAt?: string;
};

function getAdminDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Supabase server environment variables are missing."
    );
  }

  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function isAuthorizedAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) return false;

  const cookieStore = await cookies();

  const authClient = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Cookie updates may not be available in this request context.
        }
      },
    },
  });

  const { data, error } = await authClient.auth.getUser();

  if (error || !data.user) return false;

  return (
    data.user.email?.toLowerCase() ===
    "officialgamoraonline@gmail.com"
  );
}

async function changeStock(
  db: ReturnType<typeof getAdminDatabase>,
  items: OrderItem[],
  changed: { id: number; quantity: number }[]
) {
  const quantities = new Map<number, number>();

  for (const item of items) {
    const productId = Number(item.id);
    const quantity = Number(item.quantity);
    if (
      !Number.isInteger(productId) ||
      productId <= 0 ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      throw new Error(
        `Invalid product, price or quantity for ${item.name || "product"}.`
      );
    }

    quantities.set(
      productId,
      (quantities.get(productId) || 0) + quantity
    );
  }

  const products = new Map<number, any>();
  for (const [productId, quantity] of quantities) {
    const { data: product, error } = await db
      .from("products")
      .select("id,name,stock,price,size_prices,approval_status")
      .eq("id", productId)
      .maybeSingle();

    if (error) throw error;

    if (!product) {
      throw new Error(`Product not found: ${productId}`);
    }

    if (product.approval_status !== "approved") {
      throw new Error(
        `${product.name} is not approved for sale.`
      );
    }

    products.set(productId, product);

    const stock = Number(product.stock || 0);

    if (stock < quantity) {
      throw new Error(
        `Not enough stock for ${product.name}. Available: ${stock}, requested: ${quantity}`
      );
    }

    const { data: updatedProduct, error: updateError } = await db
      .from("products")
      .update({ stock: stock - quantity })
      .eq("id", productId)
      .eq("stock", stock)
      .select("id")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedProduct) {
      throw new Error(
        `Stock changed while processing ${product.name}. Please try again.`
      );
    }

    changed.push({
      id: productId,
      quantity,
    });
  }

  for (const item of items) {
    const product = products.get(Number(item.id));
    const sizePrices = product?.size_prices && typeof product.size_prices === "object" ? product.size_prices as Record<string, number> : {};
    const basePrice = item.selectedSize && sizePrices[item.selectedSize] !== undefined
      ? Number(sizePrices[item.selectedSize])
      : Number(product?.price);
    if (!Number.isFinite(basePrice) || basePrice < 0) throw new Error(`Invalid current price for ${product?.name || "product"}.`);
    const quantity = Number(item.quantity);
    item.price = bulkUnitPrice(basePrice, quantity);
    item.name = String(product?.name || "Product");
  }
}

async function rollbackStock(
  db: ReturnType<typeof getAdminDatabase>,
  items: { id: number; quantity: number }[]
) {
  for (const item of [...items].reverse()) {
    const { data: product, error } = await db
      .from("products")
      .select("stock")
      .eq("id", item.id)
      .maybeSingle();

    if (error || !product) {
      console.error(
        "Stock rollback lookup failed:",
        error
      );
      continue;
    }

    const { error: rollbackError } = await db
      .from("products")
      .update({
        stock: Number(product.stock || 0) + item.quantity,
      })
      .eq("id", item.id);

    if (rollbackError) {
      console.error(
        "Stock rollback failed:",
        rollbackError
      );
    }
  }

  items.length = 0;
}

export async function POST(request: Request) {
  const rate = await enforceRateLimit(request, "guest-checkout", 15, 900);
  if (!rate.allowed) return NextResponse.json({ error: "Too many checkout attempts. Please try again later." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  let orderLockId = "";
  let ownsOrderLock = false;
  let createdOrderId: number | null = null;

  const changedStock: {
    id: number;
    quantity: number;
  }[] = [];

  let db: ReturnType<typeof getAdminDatabase> | null = null;

  try {
    const rawBody = await readLimitedBody(request, 256 * 1024);
    if (rawBody === null) return NextResponse.json({ error: "Order request is too large." }, { status: 413 });
    db = getAdminDatabase();

    const body = JSON.parse(rawBody) as OrderBody;

    const {
      id,
      customer,
      location,
      distanceKm,
      deliveryFee,
      deliveryQuote,
      deliveryMethod,
      paymentMethod,
      items,
      subtotal,
      discountTotal,
      total,
      status,
      createdAt,
    } = body;

    const allowedPaymentMethods = [
      "M-Pesa",
      "Mix by Yas",
      "NMB Bank",
      "CRDB Bank",
      "Cash",
    ];

    if (
      typeof paymentMethod !== "string" ||
      !allowedPaymentMethods.includes(paymentMethod)
    ) {
      return NextResponse.json(
        { error: "A valid payment method is required." },
        { status: 400 }
      );
    }

    const orderItems = Array.isArray(items) ? items : [];

    if ((customer?.name && customer.name.length > 200) || (customer?.phone && customer.phone.length > 40) || (customer?.email && customer.email.length > 320) || (customer?.address && customer.address.length > 1000) || (customer?.notes && customer.notes.length > 2000)) {
      return NextResponse.json({ error: "Customer details exceed the allowed length." }, { status: 400 });
    }

    if (!orderItems.length || orderItems.length > 100) {
      return NextResponse.json(
        { error: "Order must contain between 1 and 100 products." },
        { status: 400 }
      );
    }

    if (!id) {
      return NextResponse.json(
        { error: "Order number is required." },
        { status: 400 }
      );
    }

    orderLockId = String(id).trim();

    if (!orderLockId || orderLockId.length > 100) {
      return NextResponse.json(
        { error: "Invalid order number." },
        { status: 400 }
      );
    }

    if (processingOrders.has(orderLockId)) {
      return NextResponse.json(
        {
          error: "This order is already being processed.",
        },
        { status: 409 }
      );
    }

    processingOrders.add(orderLockId);
    ownsOrderLock = true;

    // Check whether this order number already exists.
    const { data: existingOrder, error: duplicateError } = await db
      .from("orders")
      .select("id,order_number")
      .eq("order_number", orderLockId)
      .maybeSingle();

    if (duplicateError) throw duplicateError;

    if (existingOrder) {
      return NextResponse.json(
        {
          error: "This order already exists.",
          order: existingOrder,
        },
        { status: 409 }
      );
    }

    // Guest checkout may create a new pending order only. Client status/timestamps are ignored.
    const initialStatus = "Pending";
    const isPickup = deliveryMethod === "pickup";
    const latitude =
      location?.latitude != null
        ? Number(location.latitude)
        : null;

    const longitude =
      location?.longitude != null
        ? Number(location.longitude)
        : null;

    if (
      !isPickup &&
      (
        latitude === null ||
        longitude === null ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
      )
    ) {
      return NextResponse.json(
        { error: "Delivery location is required." },
        { status: 400 }
      );
    }

    // Recalculate delivery using the authoritative server-side route.
    let serverQuote: Awaited<ReturnType<typeof createDeliveryQuote>> | null =
      null;

    if (!isPickup && latitude !== null && longitude !== null) {
      try {
        serverQuote = await createDeliveryQuote(latitude, longitude);
      } catch (quoteError) {
        console.error("ORDER DELIVERY QUOTE ERROR:", quoteError);

        return NextResponse.json(
          {
            error:
              quoteError instanceof Error
                ? quoteError.message
                : "Unable to verify the delivery quotation. Please try again.",
          },
          { status: 503 }
        );
      }

      const submittedFee = Number(deliveryQuote?.deliveryFee);
      const submittedPricingVersion = Number(
        deliveryQuote?.pricingVersion
      );
      const submittedProvider = deliveryQuote?.provider;

      if (
        !deliveryQuote ||
        !Number.isFinite(submittedFee) ||
        submittedFee !== serverQuote.deliveryFee ||
        submittedProvider !== serverQuote.provider ||
        submittedPricingVersion !== serverQuote.pricingVersion
      ) {
        return NextResponse.json(
          {
            error:
              "Delivery fee has changed. Please review the updated quotation and place your order again.",
            deliveryQuote: serverQuote,
          },
          { status: 409 }
        );
      }
    }

    const safeDistanceKm = serverQuote?.distanceKm ?? 0;
    const safeDeliveryFee = serverQuote?.deliveryFee ?? 0;

    // Verify current product prices and stock before calculating totals.
    await changeStock(db, orderItems, changedStock);

    // Prices have now been replaced with database-authoritative prices.
    const safeSubtotal = orderItems.reduce(
      (sum, item) =>
        sum + Number(item.price) * Number(item.quantity),
      0
    );

    const safeTotal = safeSubtotal + safeDeliveryFee;

    // Let Supabase generate the orders identity ID.
    const { data: order, error: orderError } = await db
      .from("orders")
      .insert({
        order_number: orderLockId,
        customer_name: customer?.name || "",
        customer_phone: customer?.phone || "",
        customer_email: customer?.email || "",
        customer_notes: customer?.notes || "",
        customer_address: customer?.address || "",
        delivery_method: isPickup ? "pickup" : "delivery",
        payment_method: paymentMethod,
        latitude,
        longitude,
        distance_km: isPickup ? null : safeDistanceKm,
        delivery_fee: safeDeliveryFee,
        route_distance_meters: isPickup
          ? null
          : serverQuote?.distanceMeters ?? null,
        route_duration_seconds: isPickup
          ? null
          : serverQuote?.durationSeconds ?? null,
        route_provider: isPickup
          ? null
          : serverQuote?.provider ?? null,
        delivery_pricing_version: serverQuote?.pricingVersion ?? 1,
        delivery_quote_created_at: isPickup
          ? null
          : serverQuote?.quoteCreatedAt ?? null,
        items: orderItems,
        subtotal: safeSubtotal,
        discount_total: 0,
        total: safeTotal,
        status: initialStatus,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (orderError) throw orderError;

    if (!order?.id) {
      throw new Error(
        "Order was saved but the database did not return its ID."
      );
    }

    // Remember the exact row created by this request.
    createdOrderId = Number(order.id);

    // Read product costs for the order item records.
    const productIds = [
      ...new Set(orderItems.map((item) => Number(item.id))),
    ];

    const { data: productCosts, error: productCostsError } =
      await db
        .from("products")
        .select("id,cost_price,vendor_id")
        .in("id", productIds);

    if (productCostsError) throw productCostsError;

    const costMap = new Map<number, number>();
    const vendorMap = new Map<number, string | null>();

    for (const product of productCosts || []) {
      const productId = Number(product.id);

      costMap.set(
        productId,
        Number(product.cost_price || 0)
      );

      vendorMap.set(
        productId,
        product.vendor_id || null
      );
    }

    const orderItemsRows = orderItems.map((item) => {
      const quantity = Number(item.quantity);
      const price = Number(item.price);
      const productId = Number(item.id);
      const itemSubtotal = price * quantity;

      return {
        order_id: Number(order.id),
        order_number: order.order_number,
        product_id: productId,
        product_name: item.name,
        price,
        quantity,
        total: itemSubtotal,
        selling_price_at_sale: price,
        cost_price_at_sale: costMap.get(productId) || 0,
        vendor_id: vendorMap.get(productId) || null,
        discount: 0,
        tax: 0,
        subtotal: itemSubtotal,
        selected_color: item.selectedColor || null,
        selected_size: item.selectedSize || null,
      };
    });

    const { error: orderItemsError } = await db
      .from("order_items")
      .insert(orderItemsRows);

    if (orderItemsError) throw orderItemsError;

    // Create one seller order for each vendor in the customer order.
    const vendorGroups = new Map<string, number>();

    for (const item of orderItemsRows) {
      if (!item.vendor_id) continue;

      vendorGroups.set(
        item.vendor_id,
        (vendorGroups.get(item.vendor_id) || 0) + Number(item.subtotal || 0)
      );
    }

    const vendorOrderRows = Array.from(vendorGroups.entries()).map(
      ([vendorId, vendorSubtotal]) => ({
        order_id: Number(order.id),
        vendor_id: vendorId,
        status: "Pending",
        subtotal: vendorSubtotal,
      })
    );

    if (vendorOrderRows.length) {
      const { error: vendorOrdersError } = await db
        .from("vendor_orders")
        .insert(vendorOrderRows);

      if (vendorOrdersError) throw vendorOrdersError;
    }

    console.log("ORDER CREATED:", order.order_number);

    // Telegram notification must not cancel a successful order.
    try {
      const { orderRobotNotification } = await import("@/lib/robot");

      await orderRobotNotification({
        order_number: order.order_number,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        customer_address: order.customer_address,
        location: location || null,
        distance_km: Number(order.distance_km || 0),
        delivery_method: deliveryMethod || "delivery",
        items: orderItems.map((item) => ({
          ...item,
          image: item.image || "",
        })),
        subtotal: Number(order.subtotal || 0),
        delivery_fee: Number(order.delivery_fee || 0),
        total: Number(order.total || 0),
        status: order.status || "Pending",
      });
    } catch (telegramError) {
      console.error(
        "Telegram notification failed:",
        telegramError
      );
    }

    return NextResponse.json(order, { status: 201 });

  } catch (error) {
    console.error("CREATE ORDER ERROR:", error);

    if (db) {
      // Delete only the exact order created by this request.
      if (createdOrderId !== null) {
        const { error: cleanupError } = await db
          .from("orders")
          .delete()
          .eq("id", createdOrderId);

        if (cleanupError) {
          console.error(
            "Incomplete order cleanup failed:",
            cleanupError
          );
        }
      }

      // Restore stock changed by this request.
      if (changedStock.length) {
        await rollbackStock(db, changedStock);
      }
    }

    const dbError = error as {
      message?: string;
      details?: string;
      hint?: string;
      code?: string;
    };

    return NextResponse.json(
      {
        error:
          dbError?.message ||
          (typeof error === "string"
            ? error
            : "Failed to create order"),
        details: dbError?.details || null,
        hint: dbError?.hint || null,
        code: dbError?.code || null,
        stage:
          createdOrderId === null
            ? "saving_order"
            : "saving_order_items",
      },
      { status: 500 }
    );

  } finally {
    // Release only the lock owned by this request.
    if (ownsOrderLock && orderLockId) {
      processingOrders.delete(orderLockId);
    }
  }
}

export async function DELETE(request: Request) {
  try {
    const authorized = await isAuthorizedAdmin();

    if (!authorized) {
      return NextResponse.json(
        {
          error: "Unauthorized. Admin access is required.",
        },
        { status: 403 }
      );
    }

    const db = getAdminDatabase();
    const body = await request.json().catch(() => ({}));

    const id = String(
      body?.order_number || body?.id || ""
    ).trim();

    if (!id) {
      return NextResponse.json(
        { error: "Order ID is required." },
        { status: 400 }
      );
    }

    const isNumericId = /^\d+$/.test(id);

    let orderQuery = db
      .from("orders")
      .select("id,order_number,status,items");

    if (isNumericId) {
      orderQuery = orderQuery.or(
        `order_number.eq.${id},id.eq.${id}`
      );
    } else {
      orderQuery = orderQuery.eq("order_number", id);
    }

    const { data: order, error: findError } =
      await orderQuery.maybeSingle();

    if (findError) throw findError;

    if (!order) {
      return NextResponse.json(
        { error: "Order not found." },
        { status: 404 }
      );
    }

    const stockStatuses = [
      "Pending",
      "Confirmed",
      "Processing",
      "Out for Delivery",
      "Delivered",
    ];

    const items = Array.isArray(order.items)
      ? order.items
      : [];

    if (stockStatuses.includes(order.status || "Pending")) {
      const quantities = new Map<number, number>();

      for (const item of items) {
        const productId = Number(item?.id);
        const quantity = Number(item?.quantity || 0);

        if (
          Number.isInteger(productId) &&
          productId > 0 &&
          Number.isInteger(quantity) &&
          quantity > 0
        ) {
          quantities.set(
            productId,
            (quantities.get(productId) || 0) + quantity
          );
        }
      }

      for (const [productId, quantity] of quantities) {
        const { data: product, error: productError } = await db
          .from("products")
          .select("stock")
          .eq("id", productId)
          .maybeSingle();

        if (productError) throw productError;
        if (!product) continue;

        const { error: stockError } = await db
          .from("products")
          .update({
            stock: Number(product.stock || 0) + quantity,
          })
          .eq("id", productId);

        if (stockError) throw stockError;
      }
    }

    const { error: deleteError } = await db
      .from("orders")
      .delete()
      .eq("id", order.id);

    if (deleteError) throw deleteError;

    return NextResponse.json({
      success: true,
      deleted: id,
    });

  } catch (error) {
    console.error("DELETE ORDER ERROR:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to delete order.",
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const authorized = await isAuthorizedAdmin();

    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized. Admin access is required." },
        { status: 403 }
      );
    }

    const db = getAdminDatabase();

    const { data, error } = await db
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;

    return NextResponse.json(data || []);
  } catch (error) {
    console.error("GET ORDERS ERROR:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load orders.",
      },
      { status: 500 }
    );
  }
}
