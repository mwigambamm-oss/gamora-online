"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Conversation = {
  id: string;
  last_message_at: string;
  unread_count: number;
  product: { id: number; name: string; image: string | null; price: number } | null;
};

type Message = {
  id: number;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  attachment_url: string | null;
  created_at: string;
  read_at: string | null;
};

export default function BuyerInboxWidget() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [open, setOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const loadConversations = useCallback(async () => {
    const response = await fetch("/api/chat/conversations?role=buyer", {
      cache: "no-store",
    });
    if (response.status === 401) return;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Unable to load inbox.");
    setConversations(result.conversations || []);
  }, []);

  const loadMessages = useCallback(async (id: string) => {
    const response = await fetch(`/api/chat/conversations/${id}/messages`, {
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Unable to load messages.");
    setMessages(result.messages || []);
    await fetch(`/api/chat/conversations/${id}/read`, { method: "PATCH" });
    await loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active && data.user) setUserId(data.user.id);
    });
    const { data: auth } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id || "");
      if (!session?.user) {
        setConversations([]);
        setMessages([]);
        setSelectedId("");
      }
    });
    return () => {
      active = false;
      auth.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;

    let active = true;
    const refresh = () => {
      void loadConversations().catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Inbox refresh failed.");
      });
    };

    refresh();

    // Realtime is primary; polling is only a recovery fallback.
    const timer = window.setInterval(refresh, 60000);

    const channel = supabase
      .channel(`gamora-buyer-inbox-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages" },
        (payload) => {
          const row = payload.new as Partial<Message>;
          const activeConversationId = selectedIdRef.current;

          if (activeConversationId && row.conversation_id === activeConversationId) {
            void loadMessages(activeConversationId).catch(() => undefined);
          } else {
            refresh();
          }

          if (
            row.sender_id &&
            row.sender_id !== userId &&
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            new Notification("New message on Gamora Online", {
              body: "You have a new seller message.",
            });
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [userId, loadConversations, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function openConversation(id: string) {
    setSelectedId(id);
    setLoading(true);
    setError("");
    try {
      await loadMessages(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open conversation.");
    } finally {
      setLoading(false);
    }
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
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
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Message was not sent.");
      setDraft("");
      await loadMessages(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message was not sent.");
    } finally {
      setSending(false);
    }
  }

  const unreadTotal = conversations.reduce(
    (sum, item) => sum + (item.unread_count || 0), 0
  );
  const selected = conversations.find((item) => item.id === selectedId);

  return (
    <div className="fixed bottom-16 right-3 z-[10000] sm:bottom-6 sm:right-6">
      {open && (
        <section className="mb-3 flex h-[min(590px,calc(100dvh-120px))] w-[min(390px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[#DCE9DF] bg-white shadow-[0_18px_65px_rgba(0,0,0,0.22)]">
          <header className="flex shrink-0 items-center justify-between border-b border-[#E0ECE3] bg-[#EAF6EE] px-4 py-3">
            <div>
              <h2 className="text-sm font-black text-[#123D29]">
                {selected?.product?.name || (selected ? "Seller conversation" : "Your Inbox")}
              </h2>
              <p className="text-[11px] text-[#668071]">Gamora Online messages</p>
            </div>
            <div className="flex items-center gap-2">
              {"Notification" in window && Notification.permission === "default" && (
                <button
                  type="button"
                  onClick={() => { void Notification.requestPermission(); }}
                  className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-[#176344]"
                >
                  Enable alerts
                </button>
              )}
              {selected && (
                <button
                  type="button"
                  onClick={() => { setSelectedId(""); setMessages([]); setError(""); }}
                  className="rounded-lg px-2 py-1 text-xs font-bold text-[#176344]"
                >
                  Back
                </button>
              )}
              <button
                type="button"
                aria-label="Close inbox"
                onClick={() => setOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-lg text-slate-600"
              >
                ×
              </button>
            </div>
          </header>

          {!userId ? (
            <div className="p-6 text-center">
              <p className="text-sm font-semibold text-[#263B30]">
                Log in to view your messages.
              </p>
              <button
                type="button"
                onClick={() => router.push("/account")}
                className="mt-3 rounded-lg bg-[#17633F] px-4 py-2 text-xs font-bold text-white"
              >
                Log in
              </button>
            </div>
          ) : selectedId ? (
            <>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#F7FAF8] p-3">
                {loading && <p className="py-6 text-center text-xs text-slate-500">Loading messages...</p>}
                {!loading && messages.length === 0 && (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Start the conversation with the seller.
                  </p>
                )}
                {messages.map((message) => {
                  const mine = message.sender_id === userId;
                  return (
                    <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                        mine
                          ? "rounded-br-sm bg-[#17633F] text-white"
                          : "rounded-bl-sm border border-[#E2ECE5] bg-white text-[#263B30]"
                      }`}>
                        {message.attachment_url && (
                          <a href={message.attachment_url} target="_blank" rel="noreferrer" className="mb-1 block text-xs underline">
                            View attachment
                          </a>
                        )}
                        {message.body && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
                        <p className={`mt-1 text-right text-[9px] ${mine ? "text-emerald-100" : "text-slate-400"}`}>
                          {new Date(message.created_at).toLocaleTimeString([], {
                            hour: "2-digit", minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={sendMessage} className="flex shrink-0 items-end gap-2 border-t border-[#E2ECE5] p-3">
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={2}
                  maxLength={5000}
                  placeholder="Write a message..."
                  className="min-h-10 min-w-0 flex-1 resize-none rounded-xl border border-[#DCE9DF] bg-[#F7FAF8] p-2 text-sm outline-none focus:border-[#15945D]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="h-10 shrink-0 rounded-xl bg-[#17633F] px-4 text-xs font-bold text-white disabled:opacity-40"
                >
                  {sending ? "..." : "Send"}
                </button>
              </form>
            </>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {conversations.length === 0 ? (
                <p className="px-5 py-10 text-center text-xs text-slate-500">
                  No conversations yet. Chat with a seller to get started.
                </p>
              ) : conversations.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void openConversation(item.id)}
                  className="flex w-full items-center gap-3 border-b border-[#EDF2EE] px-4 py-3 text-left transition hover:bg-[#F5FAF6]"
                >
                  {item.product?.image ? (
                    <img src={item.product.image} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#EAF6EE] text-lg">▤</span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-[#263B30]">
                      {item.product?.name || "Seller conversation"}
                    </span>
                    <span className="mt-1 block text-[10px] text-slate-500">
                      Seller · {new Date(item.last_message_at).toLocaleDateString()}
                    </span>
                  </span>
                  {!!item.unread_count && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#168052] px-1.5 text-[10px] font-black text-white">
                      {item.unread_count}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {error && (
            <p className="shrink-0 border-t border-red-100 bg-red-50 px-3 py-2 text-[11px] text-red-700">
              {error}
            </p>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Open inbox"
        className="ml-auto flex h-12 items-center gap-2 rounded-full bg-[#17633F] px-4 text-sm font-extrabold text-white shadow-lg shadow-emerald-950/20 transition hover:bg-[#104D30]"
      >
        <span className="text-lg">✉</span>
        <span>Inbox</span>
        {unreadTotal > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[10px] font-black text-[#17633F]">
            {unreadTotal > 99 ? "99+" : unreadTotal}
          </span>
        )}
      </button>
    </div>
  );
}
