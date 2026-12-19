"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type ChatMessage = {
  id: number;
  sender_id: string;
  body: string | null;
  created_at: string;
  read_at: string | null;
};

export default function InlineProductChat({
  productId,
  sellerName,
  onClose,
}: {
  productId: number;
  sellerName: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState("");
  const [userId, setUserId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const loadMessages = useCallback(async (id: string) => {
    const response = await fetch(`/api/chat/conversations/${id}/messages`, {
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Unable to load messages.");
    setMessages(result.messages || []);
  }, []);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function start() {
      try {
        const { data: { user } } = await supabase.auth.getUser();

        if (!user) {
          router.push("/account");
          return;
        }
        if (!active) return;
        setUserId(user.id);

        const response = await fetch("/api/chat/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId }),
        });
        const result = await response.json().catch(() => ({}));

        if (response.status === 401) {
          router.push("/account");
          return;
        }
        if (!response.ok) {
          throw new Error(result.error || "Unable to open this chat.");
        }

        const id = result.conversation.id;
        if (!active) return;
        setConversationId(id);
        await loadMessages(id);

        channel = supabase
          .channel(`product-chat-${id}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "chat_messages",
              filter: `conversation_id=eq.${id}`,
            },
            () => {
              void loadMessages(id);
            }
          )
          .subscribe();
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to open chat.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void start();

    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [productId, router, loadMessages]);

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !conversationId || sending) return;

    setSending(true);
    setError("");

    try {
      const response = await fetch(
        `/api/chat/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body }),
        }
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Message was not sent.");

      setDraft("");
      await loadMessages(conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message was not sent.");
    } finally {
      setSending(false);
    }
  }

  const quickReplies = [
    "Is this product available?",
    "What is the delivery cost?",
    "Can I get more product details?",
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <section className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <header className="flex items-center justify-between border-b border-[#E5EEE8] bg-[#F5FAF6] px-4 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#6A8978]">
              Gamora Online Marketplace
            </p>
            <h2 className="truncate text-base font-extrabold text-[#173D2B]">
              Chat with {sellerName}
            </h2>
            <p className="text-xs text-slate-500">Private buyer and seller chat</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-xl text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </header>

        <div className="min-h-[260px] flex-1 space-y-3 overflow-y-auto bg-[#F8FBF9] p-4">
          {loading && (
            <p className="py-12 text-center text-sm text-slate-500">Opening conversation...</p>
          )}

          {!loading && !error && messages.length === 0 && (
            <div className="py-8 text-center">
              <p className="text-sm font-bold text-[#173D2B]">Start the conversation</p>
              <p className="mt-1 text-xs text-slate-500">
                Ask the seller about this product.
              </p>
            </div>
          )}

          {messages.map((message) => {
            const mine = message.sender_id === userId;
            return (
              <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${
                  mine
                    ? "rounded-br-sm bg-[#116344] text-white"
                    : "rounded-bl-sm border border-[#E3ECE6] bg-white text-[#263B30]"
                }`}>
                  <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
                  <p className={`mt-1 text-right text-[10px] ${mine ? "text-emerald-100/70" : "text-slate-400"}`}>
                    {new Date(message.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {mine && message.read_at ? " · Read" : ""}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {error && (
          <p className="mx-4 mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <div className="border-t border-[#E5EEE8] bg-white p-3">
          <p className="mb-2 text-[10px] font-semibold text-slate-500">
            QUICK MESSAGES
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            {quickReplies.map((reply) => (
              <button
                key={reply}
                type="button"
                onClick={() => setDraft(reply)}
                className="rounded-full border border-[#D8E8DE] bg-[#F5FAF6] px-3 py-1.5 text-[10px] font-semibold text-[#176344] hover:bg-[#E8F4EC]"
              >
                {reply}
              </button>
            ))}
          </div>

          <form onSubmit={sendMessage} className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={2}
              maxLength={5000}
              placeholder="Write your message..."
              className="min-h-11 flex-1 resize-y rounded-xl border border-[#DCE8E0] p-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending || !conversationId}
              className="rounded-xl bg-[#116344] px-4 py-3 text-xs font-bold text-white hover:bg-[#0B4C33] disabled:opacity-40"
            >
              {sending ? "Sending..." : "Send"}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
