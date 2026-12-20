import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getVerifiedAdmin } from "@/lib/server/admin-auth";

export const dynamic = "force-dynamic";

const OFFICIAL_GAMORA_USER_ID = "9479aabc-9283-4397-a70b-8cfe1595faee";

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

    if (!admin || admin.id !== OFFICIAL_GAMORA_USER_ID) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = getDatabase();

    // Admin is restricted to the official Gamora seller account.
    const { data: conversations, error } = await db
      .from("chat_conversations")
      .select("*")
      .eq("seller_user_id", OFFICIAL_GAMORA_USER_ID)
      .is("vendor_id", null)
      .order("last_message_at", { ascending: false })
      .limit(200);

    if (error) throw error;

    const candidateRows = conversations || [];
    const productIds = [...new Set(candidateRows.map((c) => c.product_id))];

    const { data: products, error: productsError } = productIds.length
      ? await db
          .from("products")
          .select("id,name,image,price,vendor_id")
          .in("id", productIds)
      : { data: [], error: null };

    if (productsError) throw productsError;

    // Also verify product ownership; conversation vendor_id alone is not enough.
    const officialProducts = (products || []).filter((p) => p.vendor_id === null);
    const productMap = new Map(officialProducts.map((p) => [p.id, p]));
    const rows = candidateRows.filter((c) => productMap.has(c.product_id));

    const conversationIds = rows.map((c) => c.id);
    const userIds = [...new Set(rows.map((c) => c.buyer_id))];

    const [{ data: messages, error: messagesError }, profiles] = await Promise.all([
      conversationIds.length
        ? db.from("chat_messages")
            .select("id,conversation_id,sender_id,body,attachment_url,created_at,read_at")
            .in("conversation_id", conversationIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      Promise.all(userIds.map(async (id) => {
        const { data, error: userError } = await db.auth.admin.getUserById(id);
        return [id, userError ? null : data.user] as const;
      })),
    ]);

    if (messagesError) throw messagesError;

    type AdminMessage = {
  id: any;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  attachment_url: string | null;
  created_at: string;
  read_at: string | null;
};

const latestMap = new Map<string, AdminMessage>();
    const unreadMap = new Map<string, number>();

    for (const message of messages || []) {
      if (!latestMap.has(message.conversation_id)) {
        latestMap.set(message.conversation_id, message);
      }

      if (message.sender_id !== OFFICIAL_GAMORA_USER_ID && !message.read_at) {
        unreadMap.set(
          message.conversation_id,
          (unreadMap.get(message.conversation_id) || 0) + 1
        );
      }
    }

    const profileMap = new Map(profiles.map(([id, user]) => {
      const meta = user?.user_metadata || {};
      const name = [
        meta.first_name,
        meta.last_name,
      ].filter(Boolean).join(" ").trim()
        || (typeof meta.full_name === "string" ? meta.full_name.trim() : "")
        || "Customer";

      return [id, {
        name,
        email: user?.email || null,
        phone: user?.phone || meta.phone || null,
        avatar: meta.avatar_url || meta.picture || null,
      }] as const;
    }));

    return NextResponse.json({
      conversations: rows.map((c) => ({
        ...c,
        role: "seller",
        product: productMap.get(c.product_id) || null,
        buyer: profileMap.get(c.buyer_id) || null,
        latest_message: latestMap.get(c.id) || null,
        unread_count: unreadMap.get(c.id) || 0,
      })),
    });
  } catch (error) {
    console.error("Admin conversations GET:", error);
    return NextResponse.json(
      { error: "Unable to load Gamora conversations." },
      { status: 500 }
    );
  }
}
