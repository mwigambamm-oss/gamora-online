import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const role = new URL(request.url).searchParams.get("role");
    let conversationsQuery = supabase
      .from("chat_conversations")
      .select("*");

    if (role === "buyer") {
      conversationsQuery = conversationsQuery.eq("buyer_id", user.id);
    } else if (role === "seller") {
      conversationsQuery = conversationsQuery.eq("seller_user_id", user.id);
    } else {
      conversationsQuery = conversationsQuery.or(
        `buyer_id.eq.${user.id},seller_user_id.eq.${user.id}`
      );
    }

    const { data, error } = await conversationsQuery
      .order("last_message_at", { ascending: false });

    if (error) throw error;

    const productIds = [...new Set((data || []).map((c) => c.product_id))];

    const { data: products, error: productError } = productIds.length
      ? await supabase
          .from("products")
          .select("id,name,image,price")
          .in("id", productIds)
      : { data: [], error: null };

    if (productError) throw productError;

    const productMap = new Map(
      (products || []).map((p) => [p.id, p])
    );

    return NextResponse.json({
      conversations: (data || []).map((c) => ({
        ...c,
        product: productMap.get(c.product_id) || null,
        role: c.buyer_id === user.id ? "buyer" : "seller",
      })),
    });
  } catch (error) {
    console.error("Chat conversations GET:", error);
    return NextResponse.json(
      { error: "Unable to load conversations." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const payload = await request.json();
    const productId = Number(payload.productId);

    if (!Number.isSafeInteger(productId) || productId <= 0) {
      return NextResponse.json({ error: "Invalid product." }, { status: 400 });
    }

    const { data: product, error: productError } = await supabase
      .from("products")
      .select("id,vendor_id,approval_status")
      .eq("id", productId)
      .maybeSingle();

    if (productError) throw productError;

    if (!product || product.approval_status !== "approved") {
      return NextResponse.json(
        { error: "This product is not available for chat." },
        { status: 404 }
      );
    }

    // Official Gamora products have no vendor_id.
    if (!product.vendor_id) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!url || !serviceKey) {
        throw new Error("Supabase admin credentials are not configured.");
      }

      const admin = createClient(url, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      let officialUserId: string | null = null;

      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({
          page,
          perPage: 1000,
        });

        if (error) throw error;

        const account = data.users.find(
          (item) =>
            item.email?.toLowerCase() === "officialgamoraonline@gmail.com"
        );

        if (account) {
          officialUserId = account.id;
          break;
        }

        if (data.users.length < 1000) break;
      }

      if (!officialUserId) {
        return NextResponse.json(
          { error: "Gamora Official Store account was not found." },
          { status: 503 }
        );
      }

      if (officialUserId === user.id) {
        return NextResponse.json(
          { error: "You cannot chat with your own store account." },
          { status: 400 }
        );
      }

      const { data: existing, error: existingError } = await admin
        .from("chat_conversations")
        .select("*")
        .eq("buyer_id", user.id)
        .eq("seller_user_id", officialUserId)
        .eq("product_id", product.id)
        .is("vendor_id", null)
        .maybeSingle();

      if (existingError) throw existingError;
      if (existing) {
        return NextResponse.json({ conversation: existing });
      }

      const { data: conversation, error: insertError } = await admin
        .from("chat_conversations")
        .insert({
          buyer_id: user.id,
          seller_user_id: officialUserId,
          vendor_id: null,
          product_id: product.id,
        })
        .select("*")
        .single();

      if (insertError) throw insertError;
      return NextResponse.json({ conversation }, { status: 201 });
    }

    // Existing marketplace seller flow.
    const { data: vendor, error: vendorError } = await supabase
      .from("vendors")
      .select("id,user_id,status")
      .eq("id", product.vendor_id)
      .maybeSingle();

    if (vendorError) throw vendorError;

    if (!vendor || vendor.status !== "active" || vendor.user_id === user.id) {
      return NextResponse.json(
        { error: "Seller is unavailable for chat." },
        { status: 400 }
      );
    }

    const { data: seller, error: sellerError } = await supabase
      .from("sellers")
      .select("status")
      .eq("user_id", vendor.user_id)
      .maybeSingle();

    if (sellerError) throw sellerError;

    if (!seller || seller.status !== "approved") {
      return NextResponse.json(
        { error: "Seller is not approved." },
        { status: 400 }
      );
    }

    const { data: existing, error: existingError } = await supabase
      .from("chat_conversations")
      .select("*")
      .eq("buyer_id", user.id)
      .eq("vendor_id", vendor.id)
      .eq("product_id", product.id)
      .maybeSingle();

    if (existingError) throw existingError;
    if (existing) {
      return NextResponse.json({ conversation: existing });
    }

    const { data: conversation, error: insertError } = await supabase
      .from("chat_conversations")
      .insert({
        buyer_id: user.id,
        seller_user_id: vendor.user_id,
        vendor_id: vendor.id,
        product_id: product.id,
      })
      .select("*")
      .single();

    if (insertError) throw insertError;
    return NextResponse.json({ conversation }, { status: 201 });
  } catch (error) {
    console.error("Chat conversations POST:", error);
    return NextResponse.json(
      { error: "Unable to start conversation." },
      { status: 500 }
    );
  }
}
