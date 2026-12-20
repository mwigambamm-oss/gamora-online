import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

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

    const { data: messages, error } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("conversation_id", id)
      .order("created_at", { ascending: true });

    if (error) throw error;

    const signedMessages = await Promise.all(
      (messages || []).map(async (message) => {
        if (!message.attachment_url) return message;

        const { data: signed, error: signError } = await supabase.storage
          .from("chat-attachments")
          .createSignedUrl(message.attachment_url, 3600);

        if (signError) {
          console.error("Chat attachment signing failed:", signError.message);
          return { ...message, attachment_url: null };
        }

        return { ...message, attachment_url: signed.signedUrl };
      })
    );

    return NextResponse.json({ messages: signedMessages });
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

    return NextResponse.json({ message }, { status: 201 });
  } catch (error) {
    console.error("Chat messages POST:", error);
    return NextResponse.json(
      { error: "Unable to send message." },
      { status: 500 }
    );
  }
}
