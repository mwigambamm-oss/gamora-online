import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getVerifiedAdmin } from "@/lib/server/admin-auth";

export const dynamic = "force-dynamic";

function getDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) throw new Error("Supabase admin credentials missing.");

  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function GET() {
  try {
    const admin = await getVerifiedAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = getDatabase();

    const { data: conversations, error } = await db
      .from("chat_conversations")
      .select("*")
      .order("last_message_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const rows = conversations || [];
    const productIds = [...new Set(rows.map((c) => c.product_id))];
    const conversationIds = rows.map((c) => c.id);
    const userIds = [...new Set(
      rows.flatMap((c) => [c.buyer_id, c.seller_user_id])
    )];

    const [{ data: products, error: productsError },
      { data: messages, error: messagesError }] = await Promise.all([
      productIds.length
        ? db.from("products").select("id,name,image,price").in("id", productIds)
        : Promise.resolve({ data: [], error: null }),
      conversationIds.length
        ? db.from("chat_messages")
            .select("id,conversation_id,sender_id,body,created_at,read_at")
            .in("conversation_id", conversationIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (productsError) throw productsError;
    if (messagesError) throw messagesError;

    const productMap = new Map((products || []).map((p) => [p.id, p]));
    type AdminMessage = {
      id: number;
      conversation_id: string;
      sender_id: string;
      body: string | null;
      created_at: string;
      read_at: string | null;
    };
    const latestMap = new Map<string, AdminMessage>();
    const unreadMap = new Map<string, number>();

    for (const message of messages || []) {
      if (!latestMap.has(message.conversation_id)) {
        latestMap.set(message.conversation_id, message);
      }
      if (message.sender_id !== admin.id && !message.read_at) {
        unreadMap.set(
          message.conversation_id,
          (unreadMap.get(message.conversation_id) || 0) + 1
        );
      }
    }

    const [profiles, sellersResult, vendorsResult] = await Promise.all([
      Promise.all(
        userIds.map(async (id) => {
          const { data, error: userError } = await db.auth.admin.getUserById(id);
          if (userError) return [id, null] as const;
          return [id, data.user] as const;
        })
      ),
      userIds.length
        ? db.from("sellers")
            .select("user_id,shop_name,owner_name")
            .in("user_id", userIds)
        : Promise.resolve({ data: [], error: null }),
      userIds.length
        ? db.from("vendors")
            .select("user_id,business_name,contact_name")
            .in("user_id", userIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (sellersResult.error) throw sellersResult.error;
    if (vendorsResult.error) throw vendorsResult.error;

    const sellerMap = new Map(
      (sellersResult.data || []).map((row) => [row.user_id, row])
    );
    const vendorMap = new Map(
      (vendorsResult.data || []).map((row) => [row.user_id, row])
    );

    const profileMap = new Map(
      profiles.map(([id, user]) => {
        const meta = user?.user_metadata || {};
        const seller = sellerMap.get(id);
        const vendor = vendorMap.get(id);
        const email = user?.email || null;

        const personalName = [
          meta.first_name,
          meta.last_name,
        ].filter(Boolean).join(" ").trim();

        const sellerName = [
          seller?.owner_name,
          vendor?.contact_name,
          seller?.shop_name,
          vendor?.business_name,
        ].find((value) => typeof value === "string" && value.trim());

        const isOfficialGamora =
          email?.trim().toLowerCase() === "officialgamoraonline@gmail.com";

        const name = isOfficialGamora
          ? "Gamora"
          : seller?.owner_name?.trim() ||
            vendor?.contact_name?.trim() ||
            personalName ||
            (typeof meta.full_name === "string" ? meta.full_name.trim() : "") ||
            (typeof sellerName === "string" ? sellerName.trim() : "") ||
            "User";

        return [id, { name, email }] as const;
      })
    );

    return NextResponse.json({
      conversations: rows.map((c) => ({
        ...c,
        product: productMap.get(c.product_id) || null,
        buyer: profileMap.get(c.buyer_id) || null,
        seller: profileMap.get(c.seller_user_id) || null,
        latest_message: latestMap.get(c.id) || null,
        unread_count: unreadMap.get(c.id) || 0,
      })),
    });
  } catch (error) {
    console.error("Admin conversations GET:", error);
    return NextResponse.json(
      { error: "Unable to load live conversations." },
      { status: 500 }
    );
  }
}
