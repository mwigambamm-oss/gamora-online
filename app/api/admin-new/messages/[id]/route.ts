import { NextRequest, NextResponse } from "next/server";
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

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Context) {
  try {
    const admin = await getVerifiedAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const db = getDatabase();

    const { data: conversation, error: conversationError } = await db
      .from("chat_conversations")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (conversationError) throw conversationError;
    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    const { data: messages, error } = await db
      .from("chat_messages")
      .select("*")
      .eq("conversation_id", id)
      .order("created_at", { ascending: true })
      .limit(300);

    if (error) throw error;

    const signedMessages = await Promise.all((messages || []).map(async (message) => {
      if (!message.attachment_url) return message;

      const { data } = await db.storage
        .from("chat-attachments")
        .createSignedUrl(message.attachment_url, 3600);

      return { ...message, attachment_url: data?.signedUrl || null };
    }));

    // Do not update read_at here: it is a shared buyer/seller read flag.
    return NextResponse.json({ conversation, messages: signedMessages });
  } catch (error) {
    console.error("Admin conversation GET:", error);
    return NextResponse.json(
      { error: "Unable to load conversation messages." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const admin = await getVerifiedAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const payload = await request.json();
    const body = typeof payload.body === "string" ? payload.body.trim() : "";

    if (!body || body.length > 5000) {
      return NextResponse.json(
        { error: "Message must contain 1–5000 characters." },
        { status: 400 }
      );
    }

    const db = getDatabase();

    const { data: conversation, error: conversationError } = await db
      .from("chat_conversations")
      .select("id")
      .eq("id", id)
      .maybeSingle();

    if (conversationError) throw conversationError;
    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    const { data: message, error } = await db
      .from("chat_messages")
      .insert({
        conversation_id: id,
        sender_id: admin.id,
        body,
      })
      .select("*")
      .single();

    if (error) throw error;

    return NextResponse.json({ message }, { status: 201 });
  } catch (error) {
    console.error("Admin conversation POST:", error);
    return NextResponse.json(
      { error: "Unable to send message." },
      { status: 500 }
    );
  }
}
