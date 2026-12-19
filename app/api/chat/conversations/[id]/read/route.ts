import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(_request: Request, context: RouteContext) {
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

    const { error } = await supabase
      .from("chat_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", id)
      .neq("sender_id", user.id)
      .is("read_at", null);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Chat read PATCH:", error);
    return NextResponse.json(
      { error: "Unable to update read status." },
      { status: 500 }
    );
  }
}
