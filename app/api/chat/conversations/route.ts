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
    let sellerVendorId: string | null = null;

    if (role === "seller") {
      const { data: vendor, error: vendorError } = await supabase
        .from("vendors")
        .select("id,status")
        .eq("user_id", user.id)
        .maybeSingle();

      if (vendorError) throw vendorError;

      const { data: seller, error: sellerError } = await supabase
        .from("sellers")
        .select("status")
        .eq("user_id", user.id)
        .maybeSingle();

      if (sellerError) throw sellerError;

      if (!vendor || vendor.status !== "active" ||
          !seller || seller.status !== "approved") {
        return NextResponse.json(
          { error: "Approved seller account required." },
          { status: 403 }
        );
      }

      sellerVendorId = vendor.id;
    }

    let conversationsQuery = supabase
      .from("chat_conversations")
      .select("*");

    if (role === "buyer") {
      conversationsQuery = conversationsQuery.eq("buyer_id", user.id);
    } else if (role === "seller") {
      conversationsQuery = conversationsQuery
        .eq("seller_user_id", user.id)
        .eq("vendor_id", sellerVendorId);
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
          .select("id,name,image,price,vendor_id")
          .in("id", productIds)
      : { data: [], error: null };

    if (productError) throw productError;

    const productMap = new Map(
      (products || []).map((p) => [p.id, p])
    );

    // Enforce ownership against both conversation and product records.
    const visibleConversations = role === "seller"
      ? (data || []).filter((c) =>
          c.vendor_id === sellerVendorId &&
          productMap.get(c.product_id)?.vendor_id === sellerVendorId
        )
      : (data || []);

    const conversationIds = visibleConversations.map((c) => c.id);
    const unreadCounts = new Map<string, number>();

    if (conversationIds.length) {
      const { data: unreadMessages, error: unreadError } = await supabase
        .from("chat_messages")
        .select("conversation_id")
        .in("conversation_id", conversationIds)
        .neq("sender_id", user.id)
        .is("read_at", null);

      if (unreadError) throw unreadError;

      for (const message of unreadMessages || []) {
        unreadCounts.set(
          message.conversation_id,
          (unreadCounts.get(message.conversation_id) || 0) + 1
        );
      }
    }

    // Load the latest message for every visible conversation.
    const latestMessages = new Map<string, {
      id: number;
      conversation_id: string;
      sender_id: string;
      body: string | null;
      attachment_url: string | null;
      created_at: string;
      read_at: string | null;
    }>();

    if (conversationIds.length) {
      const { data: recentMessages, error: recentError } = await supabase
        .from("chat_messages")
        .select("id,conversation_id,sender_id,body,attachment_url,created_at,read_at")
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: false });

      if (recentError) throw recentError;

      for (const message of recentMessages || []) {
        if (!latestMessages.has(message.conversation_id)) {
          latestMessages.set(message.conversation_id, message);
        }
      }
    }

    // Load minimal buyer profile details for the seller's customer panel.
    const buyerProfiles = new Map<string, {
      name: string;
      email: string | null;
      phone: string | null;
      avatar: string | null;
    }>();

    if (role === "seller" && conversationIds.length) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (url && serviceKey) {
        const admin = createClient(url, serviceKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });

        const buyerIds = [...new Set(visibleConversations.map((c) => c.buyer_id))];

        await Promise.all(buyerIds.map(async (buyerId) => {
          const { data: result } = await admin.auth.admin.getUserById(buyerId);
          const buyer = result?.user;
          if (!buyer) return;

          const meta = buyer.user_metadata || {};
          const first = typeof meta.first_name === "string" ? meta.first_name.trim() : "";
          const last = typeof meta.last_name === "string" ? meta.last_name.trim() : "";
          const full = typeof meta.full_name === "string" ? meta.full_name.trim() : "";
          const name = [first, last].filter(Boolean).join(" ") || full ||
            (buyer.email ? buyer.email.split("@")[0] : "Customer");

          buyerProfiles.set(buyerId, {
            name,
            email: buyer.email || null,
            phone: typeof meta.phone === "string" ? meta.phone : null,
            avatar: typeof meta.avatar_url === "string" ? meta.avatar_url :
              typeof meta.picture === "string" ? meta.picture : null,
          });
        }));
      }
    }

    // Enrich buyer conversations with the corresponding seller storefront.
    const sellerProfiles = new Map<string, {
      name: string;
      verified: boolean;
      official: boolean;
      avatar: string | null;
    }>();

    if (role === "buyer" && visibleConversations.length) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (url && serviceKey) {
        const admin = createClient(url, serviceKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });

        const vendorIds = [...new Set(
          visibleConversations
            .map((c) => c.vendor_id)
            .filter((id): id is string => Boolean(id))
        )];

        const sellerUserIds = [...new Set(
          visibleConversations.map((c) => c.seller_user_id)
        )];

        const [{ data: vendors, error: vendorsError },
          { data: sellers, error: sellersError }] = await Promise.all([
          vendorIds.length
            ? admin.from("vendors")
                .select("id,user_id,business_name,status")
                .in("id", vendorIds)
            : Promise.resolve({ data: [], error: null }),
          sellerUserIds.length
            ? admin.from("sellers")
                .select("user_id,shop_name,status")
                .in("user_id", sellerUserIds)
            : Promise.resolve({ data: [], error: null }),
        ]);

        if (vendorsError) throw vendorsError;
        if (sellersError) throw sellersError;

        const vendorMap = new Map(
          (vendors || []).map((vendor) => [vendor.id, vendor])
        );
        const sellerMap = new Map(
          (sellers || []).map((seller) => [seller.user_id, seller])
        );

        await Promise.all(visibleConversations.map(async (conversation) => {
          const sellerId = conversation.seller_user_id;
          const [{ data: authResult }, vendor, seller] = await Promise.all([
            admin.auth.admin.getUserById(sellerId),
            Promise.resolve(
              conversation.vendor_id
                ? vendorMap.get(conversation.vendor_id)
                : null
            ),
            Promise.resolve(sellerMap.get(sellerId)),
          ]);

          const authUser = authResult?.user;
          const meta = authUser?.user_metadata || {};
          const isOfficial = !conversation.vendor_id;

          const avatar =
            typeof meta.avatar_url === "string" && meta.avatar_url.trim()
              ? meta.avatar_url.trim()
              : typeof meta.picture === "string" && meta.picture.trim()
                ? meta.picture.trim()
                : isOfficial ? "/admin-picture.jpeg" : null;

          sellerProfiles.set(sellerId, {
            name: isOfficial
              ? "Gamora Online"
              : seller?.shop_name || vendor?.business_name || "Marketplace Seller",
            verified: isOfficial || Boolean(
              vendor &&
              vendor.status === "active" &&
              seller &&
              seller.status === "approved"
            ),
            official: isOfficial,
            avatar,
          });
        }));
      }
    }

    return NextResponse.json({
      conversations: visibleConversations.map((c) => ({
        ...c,
        product: productMap.get(c.product_id) || null,
        seller: sellerProfiles.get(c.seller_user_id) || {
          name: c.vendor_id ? "Marketplace Seller" : "Gamora Online",
          verified: !c.vendor_id,
          official: !c.vendor_id,
          avatar: !c.vendor_id ? "/admin-picture.jpeg" : null,
        },
        buyer: buyerProfiles.get(c.buyer_id) || null,
        role: c.buyer_id === user.id ? "buyer" : "seller",
        unread_count: unreadCounts.get(c.id) || 0,
        latest_message: latestMessages.get(c.id) || null,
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

      const officialUserId = "9479aabc-9283-4397-a70b-8cfe1595faee";

      if (officialUserId === user.id) {
        return NextResponse.json(
          { error: "You cannot chat with your own store account." },
          { status: 400 }
        );
      }

      // Reuse an existing conversation before performing account verification.
      const { data: existing, error: existingError } = await admin
        .from("chat_conversations")
        .select("*")
        .eq("buyer_id", user.id)
        .eq("seller_user_id", officialUserId)
        .is("vendor_id", null)
        .maybeSingle();

      if (existingError) throw existingError;
      if (existing) {
        return NextResponse.json({ conversation: existing });
      }

      // Verify the official account before creating a new conversation.
      const { data: officialAccount, error: officialAccountError } =
        await admin.auth.admin.getUserById(officialUserId);

      if (officialAccountError) throw officialAccountError;

      if (
        !officialAccount.user ||
        officialAccount.user.email?.toLowerCase() !==
          "officialgamoraonline@gmail.com"
      ) {
        throw new Error("Official Gamora account verification failed.");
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

      if (insertError?.code === "23505") {
        const { data: racedConversation, error: raceError } = await admin
          .from("chat_conversations")
          .select("*")
          .eq("buyer_id", user.id)
          .eq("seller_user_id", officialUserId)
          .is("vendor_id", null)
          .maybeSingle();

        if (raceError) throw raceError;
        if (racedConversation) {
          return NextResponse.json({ conversation: racedConversation });
        }
      }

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
      .eq("seller_user_id", vendor.user_id)
      .eq("vendor_id", vendor.id)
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

    if (insertError?.code === "23505") {
      const { data: racedConversation, error: raceError } = await supabase
        .from("chat_conversations")
        .select("*")
        .eq("buyer_id", user.id)
        .eq("seller_user_id", vendor.user_id)
        .eq("vendor_id", vendor.id)
        .maybeSingle();

      if (raceError) throw raceError;
      if (racedConversation) {
        return NextResponse.json({ conversation: racedConversation });
      }
    }

    if (insertError) throw insertError;
    return NextResponse.json({ conversation }, { status: 201 });
  } catch (error) {
    const requestId = crypto.randomUUID();

    console.error("Chat conversations POST:", {
      requestId,
      message: error instanceof Error ? error.message : String(error),
      code: typeof error === "object" && error !== null && "code" in error
        ? error.code
        : null,
      details: typeof error === "object" && error !== null && "details" in error
        ? error.details
        : null,
      hint: typeof error === "object" && error !== null && "hint" in error
        ? error.hint
        : null,
    });

    return NextResponse.json(
      { error: "Unable to start conversation.", requestId },
      { status: 500 }
    );
  }
}
