"use client";

import { useCallback, useEffect, useState } from "react";

type Conversation = {
  id: string;
  buyer_id: string;
  seller_user_id: string;
  last_message_at: string;
  product: { id: number; name: string; image?: string; price?: number } | null;
  buyer: { name: string; email: string | null } | null;
  seller: { name: string; email: string | null } | null;
  latest_message: {
    body: string | null;
    created_at: string;
    sender_id: string;
  } | null;
  unread_count: number;
};

type ChatMessage = {
  id: number;
  sender_id: string;
  body: string | null;
  attachment_url: string | null;
  read_at: string | null;
  created_at: string;
};

export default function MessagesModule() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reply, setReply] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const loadInbox = useCallback(async () => {
    try {
      const response = await fetch("/api/admin-new/messages", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Inbox could not load.");
      setConversations(data.conversations || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Inbox could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (id: string) => {
    try {
      const response = await fetch(`/api/admin-new/messages/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Messages could not load.");
      setMessages(data.messages || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Messages could not load.");
    }
  }, []);

  useEffect(() => {
    void loadInbox();
    const timer = window.setInterval(() => void loadInbox(), 5000);
    return () => window.clearInterval(timer);
  }, [loadInbox]);

  useEffect(() => {
    if (!selected) return;
    void loadMessages(selected.id);
    const timer = window.setInterval(() => void loadMessages(selected.id), 3000);
    return () => window.clearInterval(timer);
  }, [selected, loadMessages]);

  async function sendReply(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || !reply.trim() || sending) return;

    setSending(true);
    setError("");

    try {
      const response = await fetch(`/api/admin-new/messages/${selected.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: reply.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Message failed to send.");

      setMessages((current) => [...current, data.message]);
      setReply("");
      void loadInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message failed to send.");
    } finally {
      setSending(false);
    }
  }

  const filtered = conversations.filter((item) => {
    const term = search.toLowerCase();
    return [
      item.buyer?.name,
      item.buyer?.email,
      item.seller?.name,
      item.product?.name,
    ].some((value) => value?.toLowerCase().includes(term));
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-slate-900">Live Chat Management</h2>
          <p className="text-sm text-slate-500">
            Monitor and reply to buyer and seller conversations.
          </p>
        </div>
        <button
          onClick={() => void loadInbox()}
          className="rounded-xl border px-4 py-2 text-sm font-bold hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid min-h-[620px] gap-4 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.5fr)]">
        <aside className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 bg-white p-5">
            <div className="mb-2 flex justify-between text-sm font-bold">
              <span>Conversations</span>
              <span className="text-slate-500">{conversations.length}</span>
            </div>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search buyer, seller or product..."
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-green-600"
            />
          </div>

          <div className="max-h-[540px] overflow-y-auto">
            {loading ? (
              <p className="p-5 text-sm text-slate-500">Loading conversations...</p>
            ) : filtered.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">No conversations found.</p>
            ) : filtered.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setSelected(item);
                  setError("");
                }}
                className={`w-full border-b p-4 text-left hover:bg-green-50 ${
                  selected?.id === item.id ? "bg-green-50" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-bold text-slate-900">
                    {item.buyer?.name || "Buyer"}
                  </span>
                  {item.unread_count > 0 && (
                    <span className="rounded-full bg-green-600 px-2 py-0.5 text-xs font-bold text-white">
                      {item.unread_count}
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate text-xs text-slate-500">
                  Seller: {item.seller?.name || "Seller"}
                </p>
                <p className="mt-1 truncate text-xs text-slate-600">
                  {item.product?.name || "Product conversation"}
                </p>
                <p className="mt-2 truncate text-sm text-slate-500">
                  {item.latest_message?.body || "Attachment"}
                </p>
              </button>
            ))}
          </div>
        </aside>

        <section className="flex min-h-[620px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          {!selected ? (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-slate-500">
              Select a conversation to view messages and reply.
            </div>
          ) : (
            <>
              <header className="border-b p-4">
                <h3 className="font-black text-slate-900">
                  {selected.buyer?.name || "Buyer"}
                </h3>
                <p className="text-xs text-slate-500">
                  {selected.buyer?.email || "No buyer email"} · Seller:{" "}
                  {selected.seller?.name || "Seller"}
                </p>
                <p className="mt-1 text-xs font-semibold text-green-700">
                  Product: {selected.product?.name || "Unavailable"}
                </p>
              </header>

              <div className="flex-1 space-y-4 overflow-y-auto bg-gradient-to-b from-slate-50 to-white p-5 sm:p-6">
                {messages.map((message) => {
                  const isBuyer = message.sender_id === selected.buyer_id;
                  const isSeller = message.sender_id === selected.seller_user_id;
                  const isAdmin = !isBuyer && !isSeller;

                  return (
                    <div
                      key={message.id}
                      className={`flex w-full ${
                        isBuyer ? "justify-start" : "justify-end"
                      }`}
                    >
                      <div className={`max-w-[82%] min-w-[120px] overflow-hidden rounded-2xl shadow-sm ${
                        isBuyer
                          ? "rounded-br-md border border-emerald-200 bg-emerald-100 text-emerald-950"
                          : isSeller
                            ? "rounded-bl-md border border-slate-200 bg-white text-slate-800"
                            : "rounded-br-md border border-green-800 bg-green-800 text-white"
                      }`}>
                        <div className={`flex items-center gap-2 border-b px-4 py-2 text-[10px] font-extrabold tracking-wider ${
                          isBuyer
                            ? "border-emerald-200 text-emerald-700"
                            : isSeller
                              ? "border-slate-100 text-slate-500"
                              : "border-green-600 text-green-100"
                        }`}>
                          <span className={`h-2 w-2 rounded-full ${
                            isBuyer ? "bg-emerald-500" :
                            isSeller ? "bg-slate-400" : "bg-lime-300"
                          }`} />
                          {isBuyer ? (selected.buyer?.name || "Buyer") : isSeller ? (selected.seller?.name || "Seller") : "GAMORA SUPPORT"}
                        </div>
                        <div className="px-4 py-3">
                        {message.body && (
                          <p className="whitespace-pre-wrap break-words text-sm leading-6">
                            {message.body}
                          </p>
                        )}
                        {message.attachment_url && (
                          <a
                            href={message.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 block rounded-lg bg-black/5 p-3 text-sm font-semibold underline"
                          >
                            View attachment
                          </a>
                        )}
                        <p className="mt-2 flex items-center justify-end gap-1 text-[10px] opacity-70">
                          {new Date(message.created_at).toLocaleString()}
                          {(isBuyer || isSeller || isAdmin) && (
                            <span
                              className={`font-extrabold ${
                                message.read_at
                                  ? isSeller ? "text-sky-500" : "text-sky-300"
                                  : isSeller ? "text-slate-400" : "opacity-80"
                              }`}
                              title={message.read_at ? "Read" : "Sent"}
                              aria-label={message.read_at ? "Read" : "Sent"}
                            >
                              {message.read_at ? "✓✓" : "✓"}
                            </span>
                          )}
                        </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={sendReply} className="border-t bg-white p-3">
                <textarea
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                  maxLength={5000}
                  rows={3}
                  placeholder="Write a reply to this conversation..."
                  className="w-full resize-y rounded-xl border p-3 text-sm outline-none focus:border-green-600"
                />
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">{reply.length}/5000</span>
                  <button
                    type="submit"
                    disabled={!reply.trim() || sending}
                    className="rounded-xl bg-green-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-green-800 disabled:opacity-50"
                  >
                    {sending ? "Sending..." : "Send Reply"}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
