"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Conversation = {
  id: string;
  buyer_id: string;
  seller_user_id: string;
  product_id: number;
  role: "buyer" | "seller";
  last_message_at: string;
  unread_count?: number;
  product: {
    id: number;
    name: string;
    image: string | null;
    price: number;
  } | null;
};

type Message = {
  id: number;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  attachment_url?: string | null;
  read_at: string | null;
  created_at: string;
};

function ChatWorkspaceInner({ mode }: { mode: "buyer" | "seller" }) {
  const searchParams = useSearchParams();
  const initialId = searchParams.get("conversation");

  const [userId, setUserId] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState(initialId || "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const selected = conversations.find((item) => item.id === selectedId);

  const loadConversations = useCallback(async () => {
    const response = await fetch(`/api/chat/conversations?role=${mode}`, {
      cache: "no-store",
    });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error || "Unable to load inbox.");

    setConversations(result.conversations || []);
    return result.conversations || [];
  }, [mode]);

  const loadMessages = useCallback(async (id: string) => {
    const response = await fetch(`/api/chat/conversations/${id}/messages`, {
      cache: "no-store",
    });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error || "Unable to load messages.");

    setMessages(result.messages || []);

    await fetch(`/api/chat/conversations/${id}/read`, {
      method: "PATCH",
    });
  }, []);

  useEffect(() => {
    let alive = true;

    async function initialise() {
      try {
        const { data: { user } } = await supabase.auth.getUser();

        if (!user) {
          window.location.href = "/account";
          return;
        }

        if (!alive) return;
        setUserId(user.id);

        const items = await loadConversations();

        if (!alive) return;

        const requested = initialId && items.some(
          (item: Conversation) => item.id === initialId
        ) ? initialId : "";

        setSelectedId((current) => current || requested || items[0]?.id || "");
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Unable to load chat.");
      } finally {
        if (alive) setLoading(false);
      }
    }

    initialise();
    return () => { alive = false; };
  }, [initialId, loadConversations]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }

    loadMessages(selectedId).catch((err) => {
      setError(err instanceof Error ? err.message : "Unable to load messages.");
    });
  }, [selectedId, loadMessages]);

  useEffect(() => {
    if (!selectedId) return;

    const channel = supabase
      .channel(`gamora-chat-${selectedId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_messages",
          filter: `conversation_id=eq.${selectedId}`,
        },
        () => {
          loadMessages(selectedId).catch(console.error);
          loadConversations().catch(console.error);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedId, loadMessages, loadConversations]);

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();

    const body = draft.trim();
    if (!body || !selectedId || sending) return;

    setSending(true);
    setError("");

    try {
      const response = await fetch(
        `/api/chat/conversations/${selectedId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body }),
        }
      );

      const result = await response.json();

      if (!response.ok) throw new Error(result.error || "Message failed.");

      setDraft("");
      await loadMessages(selectedId);
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send message.");
    } finally {
      setSending(false);
    }
  }

  const unreadCount = (conversation: Conversation) => {
    if (!userId) return 0;

    return conversation.id === selectedId
      ? 0
      : 0;
  };

  return (
    <main className="min-h-[75vh] bg-[#F3F7F5] px-3 py-6 sm:px-6 sm:py-9">
      <div className="mx-auto max-w-7xl">
        <div className="mb-6">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-700">
            GAMORA ONLINE · MARKETPLACE
          </p>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-[#102D22] sm:text-3xl">
            Messages
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Communicate directly with buyers and sellers.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="grid min-h-[620px] overflow-hidden rounded-3xl border border-[#DFEAE3] bg-white shadow-[0_22px_65px_rgba(15,50,35,0.08)] md:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="border-b border-[#E7EEE9] bg-[#FBFDFC] md:border-b-0 md:border-r">
            <div className="border-b border-[#E7EEE9] px-5 py-5">
              <h2 className="font-extrabold text-[#173B2B]">Your conversations</h2>
              <p className="mt-1 text-xs text-slate-500">
                {conversations.length} conversation(s)
              </p>
            </div>

            <div className="max-h-[250px] overflow-y-auto md:max-h-[550px]">
              {loading ? (
                <p className="p-5 text-sm text-slate-400">Loading inbox...</p>
              ) : conversations.length === 0 ? (
                <div className="p-6 text-center">
                  <div className="text-3xl">✉</div>
                  <p className="mt-3 text-sm font-bold text-slate-700">No conversations yet</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Open a product and contact its seller to start a conversation.
                  </p>
                </div>
              ) : conversations.map((conversation) => (
                <button
                  key={conversation.id}
                  type="button"
                  onClick={() => setSelectedId(conversation.id)}
                  className={`flex w-full items-center gap-3 border-b border-[#EDF2EE] px-4 py-4 text-left transition hover:bg-emerald-50 ${
                    selectedId === conversation.id ? "bg-[#EAF5EE]" : ""
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#DCECE1] text-lg font-black text-[#176342]">
                    {conversation.product?.image ? (
                      <img
                        src={conversation.product.image}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : "G"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#173B2B]">
                      {conversation.product?.name || `Product #${conversation.product_id}`}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {conversation.role === "buyer" ? "Seller conversation" : "Buyer conversation"}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {new Date(conversation.last_message_at).toLocaleDateString()}
                  </span>
                </button>
              ))}
            </div>
          </aside>

          <section className="flex min-h-[520px] min-w-0 flex-col">
            {selected ? (
              <>
                <header className="flex items-center gap-3 border-b border-[#E7EEE9] px-4 py-4 sm:px-6">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E4F2E8] font-black text-[#176342]">
                    {selected.role === "buyer" ? "S" : "B"}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-extrabold text-[#173B2B]">
                      {selected.role === "buyer" ? "Seller" : "Customer"}
                    </h2>
                    <p className="truncate text-xs text-slate-500">
                      {selected.product?.name || `Product #${selected.product_id}`}
                    </p>
                  </div>
                  <span className="ml-auto rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-700">
                    PRIVATE CHAT
                  </span>
                </header>

                <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8FBF9] px-4 py-5 sm:px-6">
                  {messages.length === 0 ? (
                    <div className="py-16 text-center">
                      <p className="text-sm font-bold text-slate-600">Start the conversation</p>
                      <p className="mt-1 text-xs text-slate-400">Send a message about this product.</p>
                    </div>
                  ) : messages.map((message) => {
                    const mine = message.sender_id === userId;

                    return (
                      <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-sm sm:max-w-[70%] ${
                          mine
                            ? "rounded-br-md bg-[#116344] text-white"
                            : "rounded-bl-md border border-[#E4ECE6] bg-white text-[#24372D]"
                        }`}>
                          <p className="whitespace-pre-wrap break-words text-sm leading-6">
                            {message.body}
                          </p>
                          <div className={`mt-2 text-right text-[10px] ${mine ? "text-emerald-100/70" : "text-slate-400"}`}>
                            {new Date(message.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {mine && message.read_at ? " · Read" : ""}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={sendMessage} className="border-t border-[#E7EEE9] bg-white p-3 sm:p-5">
                  <div className="flex items-end gap-2 rounded-2xl border border-[#DDE8E0] bg-[#F9FCFA] p-2 focus-within:border-emerald-600">
                    <textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                      rows={1}
                      maxLength={5000}
                      placeholder="Write your message..."
                      className="max-h-28 min-h-11 flex-1 resize-y bg-transparent px-2 py-3 text-sm text-slate-700 outline-none placeholder:text-slate-400"
                    />
                    <button
                      type="submit"
                      disabled={!draft.trim() || sending}
                      className="rounded-xl bg-[#116344] px-5 py-3 text-xs font-extrabold text-white transition hover:bg-[#0B4C33] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {sending ? "Sending..." : "Send"}
                    </button>
                  </div>
                  <p className="mt-2 px-1 text-[10px] text-slate-400">
                    Press Enter to send · Shift + Enter for a new line
                  </p>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EAF5EE] text-3xl text-[#176342]">✉</div>
                <h2 className="mt-5 text-lg font-extrabold text-[#173B2B]">Your messages</h2>
                <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
                  Select a conversation to communicate with a buyer or seller.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

export default function ChatWorkspace({
  mode = "buyer",
}: {
  mode?: "buyer" | "seller";
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[420px] items-center justify-center text-sm text-slate-500">
          Loading messages...
        </div>
      }
    >
      <ChatWorkspaceInner mode={mode} />
    </Suspense>
  );
}
