import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const { id } = await context.params;

    const { data: conversation, error: conversationError } = await supabase
      .from("chat_conversations")
      .select("id,buyer_id,seller_user_id")
      .eq("id", id)
      .maybeSingle();

    if (conversationError) throw conversationError;
    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    if (conversation.buyer_id !== user.id && conversation.seller_user_id !== user.id) {
      return NextResponse.json({ error: "You cannot access this conversation." }, { status: 403 });
    }

    const storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    const admin = storageUrl && serviceKey
      ? createClient(storageUrl, serviceKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        })
      : null;

    const attachmentStorage = admin?.storage ?? supabase.storage;

    // Fetch messages and participant profiles concurrently.
    const messagesPromise = supabase
      .from("chat_messages")
      .select("*")
      .eq("conversation_id", id)
      .order("created_at", { ascending: true });

    const profilesPromise = (async () => {
      const senderProfiles: Record<string, { name: string; avatar: string | null }> = {};

      if (!admin) return senderProfiles;

      const participantIds = [...new Set([
        conversation.buyer_id,
        conversation.seller_user_id,
      ])];

      const [sellerResult, authResults] = await Promise.all([
        admin
          .from("sellers")
          .select("user_id,shop_name")
          .eq("user_id", conversation.seller_user_id)
          .maybeSingle(),
        Promise.all(
          participantIds.map((participantId) =>
            admin.auth.admin.getUserById(participantId)
          )
        ),
      ]);

      const sellerRecord = sellerResult.data;

      authResults.forEach((authResult, index) => {
        const participantId = participantIds[index];
        const profileUser = authResult.data?.user;
        const meta = profileUser?.user_metadata || {};

        const first = typeof meta.first_name === "string" ? meta.first_name.trim() : "";
        const last = typeof meta.last_name === "string" ? meta.last_name.trim() : "";
        const full = typeof meta.full_name === "string" ? meta.full_name.trim() : "";

        const isSeller = participantId === conversation.seller_user_id;
        const isGamora = participantId === "9479aabc-9283-4397-a70b-8cfe1595faee";
        const fallbackName = profileUser?.email
          ? profileUser.email.split("@")[0]
          : isSeller ? "Seller" : "Customer";

        const name = isGamora
          ? "Gamora"
          : isSeller
            ? sellerRecord?.shop_name || full || fallbackName
            : [first, last].filter(Boolean).join(" ") || full || fallbackName;

        const avatar =
          typeof meta.avatar_url === "string" && meta.avatar_url.trim()
            ? meta.avatar_url.trim()
            : typeof meta.picture === "string" && meta.picture.trim()
              ? meta.picture.trim()
              : isGamora ? "/admin-picture.jpeg" : null;

        senderProfiles[participantId] = { name, avatar };
      });

      return senderProfiles;
    })();

    const [messagesResult, senderProfiles] = await Promise.all([
      messagesPromise,
      profilesPromise,
    ]);

    const { data: messages, error } = messagesResult;
    if (error) throw error;

    // Sign attachments concurrently.
    const signedMessages = await Promise.all(
      (messages || []).map(async (message) => {
        if (!message.attachment_url) return message;

        const { data: signed, error: signError } = await attachmentStorage
          .from("chat-attachments")
          .createSignedUrl(message.attachment_url, 3600);

        if (signError) {
          console.error("Chat attachment signing failed:", signError.message);
          return { ...message, attachment_url: null };
        }

        return { ...message, attachment_url: signed.signedUrl };
      })
    );

    return NextResponse.json({
      messages: signedMessages,
      senderProfiles,
    });
  } catch (error) {
    console.error("Chat messages GET:", error);
    return NextResponse.json(
      { error: "Unable to load messages." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const { id } = await context.params;
    const payload = await request.json();
    const body = typeof payload.body === "string" ? payload.body.trim() : "";
    const attachmentPath =
      typeof payload.attachmentPath === "string" ? payload.attachmentPath : "";

    if (
      (!body && !attachmentPath) ||
      body.length > 5000 ||
      (attachmentPath && (
        !attachmentPath.startsWith(`${id}/${user.id}/`) ||
        attachmentPath.includes("..") ||
        attachmentPath.startsWith("/")
      ))
    ) {
      return NextResponse.json(
        { error: "Invalid message or attachment." },
        { status: 400 }
      );
    }

    const { data: conversation, error: conversationError } = await supabase
      .from("chat_conversations")
      .select("id,buyer_id,seller_user_id")
      .eq("id", id)
      .maybeSingle();

    if (conversationError) throw conversationError;
    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    if (conversation.buyer_id !== user.id && conversation.seller_user_id !== user.id) {
      return NextResponse.json({ error: "You cannot access this conversation." }, { status: 403 });
    }

    const { data: message, error } = await supabase
      .from("chat_messages")
      .insert({
        conversation_id: id,
        sender_id: user.id,
        body: body || null,
        attachment_url: attachmentPath || null,
      })
      .select("*")
      .single();

    if (error) throw error;

    let responseMessage = message;
    if (attachmentPath) {
      const storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (storageUrl && serviceKey) {
        const adminStorage = createClient(storageUrl, serviceKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        }).storage;

        const { data: signed, error: signError } = await adminStorage
          .from("chat-attachments")
          .createSignedUrl(attachmentPath, 3600);

        if (signError) {
          console.error("New chat attachment signing failed:", signError.message);
        } else {
          responseMessage = { ...message, attachment_url: signed.signedUrl };
        }
      }
    }

    return NextResponse.json({ message: responseMessage }, { status: 201 });
  } catch (error) {
    console.error("Chat messages POST:", error);
    return NextResponse.json(
      { error: "Unable to send message." },
      { status: 500 }
    );
  }
}
