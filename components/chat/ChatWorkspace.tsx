"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Conversation = {
  id: string;
  buyer_id: string;
  seller_user_id: string;
  product_id: number;
  role: "buyer" | "seller" | "admin";
  last_message_at: string;
  unread_count?: number;
  product: {
    id: number;
    name: string;
    image: string | null;
    price: number;
  } | null;
  buyer?: {
    name: string;
    email: string | null;
    phone: string | null;
    avatar: string | null;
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

function ChatWorkspaceInner({ mode }: { mode: "buyer" | "seller" | "admin" }) {
  const searchParams = useSearchParams();
  const initialId = searchParams.get("conversation");

  const [userId, setUserId] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState(initialId || "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");

  const [error, setError] = useState("");
  const [otherTyping, setOtherTyping] = useState(false);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selected = conversations.find((item) => item.id === selectedId);

  const loadConversations = useCallback(async () => {
    const inboxUrl = mode === "admin"
      ? "/api/admin-new/messages"
      : `/api/chat/conversations?role=${mode}`;

    const response = await fetch(inboxUrl, {
      cache: "no-store",
    });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error || "Unable to load inbox.");

    setConversations(result.conversations || []);
    return result.conversations || [];
  }, [mode]);

  const loadMessages = useCallback(async (id: string) => {
    const messagesUrl = mode === "admin"
      ? `/api/admin-new/messages/${id}`
      : `/api/chat/conversations/${id}/messages`;

    const response = await fetch(messagesUrl, {
      cache: "no-store",
    });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error || "Unable to load messages.");

    setMessages(result.messages || []);

    const readResponse = await fetch(`/api/chat/conversations/${id}/read`, {
      method: "PATCH",
    });

    if (readResponse.ok) {
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === id
            ? { ...conversation, unread_count: 0 }
            : conversation
        )
      );
      await loadConversations();
    }
  }, [loadConversations, mode]);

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
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.sender_id === userId) return;
        setOtherTyping(Boolean(payload?.typing));

        if (typingTimer.current) clearTimeout(typingTimer.current);
        if (payload?.typing) {
          typingTimer.current = setTimeout(() => setOtherTyping(false), 1800);
        }
      })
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

    channelRef.current = channel;

    return () => {
      channelRef.current = null;
      setOtherTyping(false);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      supabase.removeChannel(channel);
    };
  }, [selectedId, userId, loadMessages, loadConversations]);

  async function uploadAttachment(file: File, conversationId: string) {
    const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (!allowed.includes(file.type)) {
      throw new Error("Choose a JPG, PNG, WebP image or PDF file.");
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error("Attachment must not exceed 10MB.");
    }

    const extension = file.name.split(".").pop()?.toLowerCase() || "file";
    const path = `${conversationId}/${userId}/${crypto.randomUUID()}.${extension}`;

    setUploading(true);
    setUploadProgress(15);

    try {
      const { error } = await supabase.storage
        .from("chat-attachments")
        .upload(path, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type,
        });

      if (error) throw error;
      setUploadProgress(100);
      return path;
    } finally {
      setUploading(false);
    }
  }

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();

    const body = draft.trim();
    if ((!body && !selectedFile) || !selectedId || sending) return;

    setSending(true);
    setError("");

    try {
      let attachmentPath = "";
      if (selectedFile) {
        attachmentPath = await uploadAttachment(selectedFile, selectedId);
      }

      const sendUrl = mode === "admin"
        ? `/api/admin-new/messages/${selectedId}`
        : `/api/chat/conversations/${selectedId}/messages`;

      const response = await fetch(sendUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, attachmentPath }),
      });

      const result = await response.json();

      if (!response.ok) throw new Error(result.error || "Message failed.");

      setDraft("");
      setSelectedFile(null);
      setUploadProgress(0);
      await loadMessages(selectedId);
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send message.");
    } finally {
      setSending(false);
    }
  }

  const unreadCount = (conversation: Conversation) => {
    if (!userId || conversation.id === selectedId) return 0;
    return conversation.unread_count || 0;
  };

  const visibleConversations = conversations.filter((conversation) => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return true;
    return [
      conversation.buyer?.name,
      conversation.buyer?.email,
      conversation.product?.name,
    ].some((value) => value?.toLowerCase().includes(query));
  });

  return (
    <main className="min-h-[75vh] bg-gradient-to-br from-[#F0F7F2] via-white to-[#EAF4ED] px-2 py-4 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-7xl">
        {mode !== "buyer" && (
          <div className="mb-3">
            <h2 className="text-lg font-extrabold text-[#173B2B]">
              Customer Messages
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Chat directly with customers interested in your products.
            </p>
          </div>
        )}

        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-700">
            GAMORA ONLINE · MARKETPLACE
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-[#102D22] sm:text-4xl">
            Messages
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {mode !== "buyer"
              ? "Communicate directly with your customers."
              : "Communicate directly with buyers and sellers."}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className={`grid min-h-[720px] overflow-hidden rounded-[26px] border border-[#DCE9DF] bg-white shadow-[0_25px_80px_rgba(15,50,35,0.12)] ${
          mode !== "buyer"
            ? "md:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_260px]"
            : "md:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[310px_minmax(0,1fr)]"
        }`}>
          <aside className="border-b border-[#E3ECE5] bg-[#F8FBF9] md:border-b-0 md:border-r">
            <div className="border-b border-[#E3ECE5] bg-white px-5 py-5">
              <h2 className="font-extrabold text-[#173B2B]">Your conversations</h2>
              <p className="mt-1 text-xs text-slate-500">
                {conversations.length} conversation(s)
              </p>
              <label className="mt-4 block">
                <span className="sr-only">Search conversations</span>
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search customers or products..."
                  className="w-full rounded-xl border border-[#E0EAE3] bg-[#F7FAF8] px-3 py-2.5 text-xs outline-none transition placeholder:text-slate-400 focus:border-[#15945D] focus:bg-white"
                />
              </label>
            </div>

            <div className="max-h-[280px] overflow-y-auto md:max-h-[610px]">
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
              ) : visibleConversations.map((conversation) => (
                <button
                  key={conversation.id}
                  type="button"
                  onClick={() => setSelectedId(conversation.id)}
                  className={`relative flex w-full items-center gap-3 border-b border-[#EAF0EB] px-4 py-4 text-left transition duration-200 hover:bg-[#EDF7F0] ${
                    selectedId === conversation.id ? "bg-[#E6F3E9] before:absolute before:bottom-2 before:left-0 before:top-2 before:w-1 before:rounded-r-full before:bg-[#15945D]" : ""
                  }`}
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#DCECE1] text-lg font-black text-[#176342] shadow-sm ring-2 ring-white">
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
                      {mode !== "buyer"
                        ? conversation.buyer?.name || "Customer"
                        : conversation.product?.name || `Product #${conversation.product_id}`}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-slate-500">
                      {conversation.product?.name || `Product #${conversation.product_id}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[10px] text-slate-400">
                      {new Date(conversation.last_message_at).toLocaleDateString()}
                    </span>
                    {unreadCount(conversation) > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#15945D] px-1.5 text-[10px] font-black text-white">
                        {unreadCount(conversation) > 99 ? "99+" : unreadCount(conversation)}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </aside>

          <section className="flex min-h-[560px] min-w-0 flex-col bg-white">
            {selected ? (
              <>
                <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-[#E5ECE7] bg-white/95 px-4 py-4 shadow-[0_3px_12px_rgba(20,50,30,0.035)] backdrop-blur sm:px-6">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#DDF1E3] to-[#C6E5D0] text-lg font-black text-[#176342] shadow-sm">
                    {selected.role === "buyer" ? "S" : "B"}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-extrabold text-[#173B2B]">
                      {mode !== "buyer"
                        ? selected.buyer?.name || "Customer"
                        : "Seller"}
                    </h2>
                    <p className="truncate text-xs text-slate-500">
                      {selected.product?.name || `Product #${selected.product_id}`}
                    </p>
                  </div>
                  <span className="ml-auto rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-700">
                    PRIVATE CHAT
                  </span>
                </header>

                <div className="flex-1 space-y-4 overflow-y-auto bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#F1F8F3] via-[#F8FBF9] to-[#F5F9F6] px-4 py-6 sm:px-6 sm:py-8">
                  {otherTyping && (
                    <div className="flex w-fit items-center gap-2 rounded-2xl rounded-bl-md border border-emerald-100 bg-white px-4 py-3 text-xs font-medium text-emerald-800 shadow-sm">
                      <span>{selected.role === "buyer" ? "Seller is typing" : "Buyer is typing"}</span>
                      <span className="flex items-center gap-1">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-600" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-600 [animation-delay:150ms]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-600 [animation-delay:300ms]" />
                      </span>
                    </div>
                  )}
                  {messages.length === 0 ? (
                    <div className="py-16 text-center">
                      <p className="text-sm font-bold text-slate-600">Start the conversation</p>
                      <p className="mt-1 text-xs text-slate-400">Send a message about this product.</p>
                    </div>
                  ) : messages.map((message) => {
                    const mine = message.sender_id === userId;

                    return (
                      <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[88%] rounded-[20px] px-4 py-3.5 shadow-[0_3px_12px_rgba(20,50,30,0.07)] sm:max-w-[72%] ${
                          mine
                            ? "rounded-br-md bg-gradient-to-br from-[#168052] to-[#0E5B3B] text-white shadow-[0_5px_16px_rgba(17,99,68,0.16)]"
                            : "rounded-bl-md border border-[#E5ECE7] bg-white text-[#24372D]"
                        }`}>
                          {message.attachment_url && (
                            <div className="mb-2">
                              {message.attachment_url.toLowerCase().includes(".pdf") ? (
                                <a
                                  href={message.attachment_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-sm underline"
                                >
                                  View attached PDF
                                </a>
                              ) : (
                                <a href={message.attachment_url} target="_blank" rel="noreferrer">
                                  <img
                                    src={message.attachment_url}
                                    alt="Chat attachment"
                                    className="max-h-64 max-w-full rounded-lg object-contain"
                                  />
                                </a>
                              )}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap break-words text-sm leading-6">
                            {message.body}
                          </p>
                          <div className={`mt-2 text-right text-[10px] ${mine ? "text-emerald-100/70" : "text-slate-400"}`}>
                            {new Date(message.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {mine && (
                              <span
                                className={`ml-1 font-extrabold ${
                                  message.read_at ? "text-sky-300" : "opacity-80"
                                }`}
                                title={message.read_at ? "Read" : "Sent"}
                                aria-label={message.read_at ? "Read" : "Sent"}
                              >
                                {message.read_at ? "✓✓" : "✓"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={sendMessage} className="border-t border-[#E5ECE7] bg-white p-3 sm:p-5">
                  {selectedFile && (
                    <div className="mb-2 flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      <span className="truncate">{selectedFile.name}</span>
                      <button type="button" onClick={() => setSelectedFile(null)}>Remove</button>
                    </div>
                  )}
                  {uploading && (
                    <p className="mb-2 text-xs text-emerald-700">
                      Uploading attachment... {uploadProgress}%
                    </p>
                  )}

                  <div className="flex items-end gap-2 rounded-[20px] border border-[#D8E6DC] bg-[#F7FAF8] p-2 shadow-inner transition focus-within:border-[#15945D] focus-within:bg-white focus-within:ring-4 focus-within:ring-emerald-50">
<label className="flex cursor-pointer items-center justify-center rounded-xl border border-[#DCE8E0] px-3 py-2 text-xs font-bold text-[#176344] hover:bg-[#E8F4EC]">
                      Attach
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        className="hidden"
                        onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                      />
                    </label>
                                        <textarea
                      value={draft}
                      onChange={(event) => {
                        const value = event.target.value;
                        setDraft(value);
                        if (userId && channelRef.current) {
                          void channelRef.current.send({
                            type: "broadcast",
                            event: "typing",
                            payload: { sender_id: userId, typing: Boolean(value.trim()) },
                          });
                        }
                      }}
                      onBlur={() => {
                        if (userId && channelRef.current) {
                          void channelRef.current.send({
                            type: "broadcast",
                            event: "typing",
                            payload: { sender_id: userId, typing: false },
                          });
                        }
                      }}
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
                      disabled={(!draft.trim() && !selectedFile) || sending || uploading}
                      className="rounded-2xl bg-gradient-to-r from-[#168052] to-[#0E5B3B] px-5 py-3.5 text-xs font-extrabold text-white shadow-md shadow-emerald-900/15 transition hover:-translate-y-0.5 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-40"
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

          {mode !== "buyer" && (
            <aside className="hidden border-l border-[#E5ECE7] bg-[#FAFCFA] xl:block">
              <div className="border-b border-[#E5ECE7] bg-white px-5 py-5">
                <h2 className="text-sm font-extrabold text-[#173B2B]">Customer Profile</h2>
                <p className="mt-1 text-[11px] text-slate-500">Customer information</p>
              </div>

              {selected ? (
                <div className="space-y-5 p-5">
                  <div className="text-center">
                    <div className="mx-auto flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-[#DCECE1] text-2xl font-black text-[#176342] ring-4 ring-white shadow-md">
                      {selected.buyer?.avatar ? (
                        <img
                          src={selected.buyer.avatar}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        (selected.buyer?.name || "C").charAt(0).toUpperCase()
                      )}
                    </div>
                    <h3 className="mt-3 break-words text-sm font-extrabold text-[#173B2B]">
                      {selected.buyer?.name || "Customer"}
                    </h3>
                    <p className="mt-1 text-[11px] text-slate-500">Gamora customer</p>
                  </div>

                  <div className="rounded-2xl border border-[#E4ECE6] bg-white p-4">
                    <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-[#789082]">
                      Contact information
                    </h4>
                    <div className="mt-3 space-y-3 text-xs">
                      <div>
                        <p className="text-[10px] text-slate-400">Email</p>
                        <p className="mt-1 break-all font-semibold text-[#294536]">
                          {selected.buyer?.email || "Not provided"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400">Phone</p>
                        <p className="mt-1 font-semibold text-[#294536]">
                          {selected.buyer?.phone || "Not provided"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-2xl border border-[#E4ECE6] bg-white">
                    <div className="border-b border-[#EDF2EE] px-4 py-3">
                      <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-[#789082]">
                        Product enquiry
                      </h4>
                    </div>
                    {selected.product?.image && (
                      <img
                        src={selected.product.image}
                        alt={selected.product.name}
                        className="h-36 w-full object-cover"
                      />
                    )}
                    <div className="p-4">
                      <p className="text-xs font-bold leading-5 text-[#294536]">
                        {selected.product?.name || `Product #${selected.product_id}`}
                      </p>
                      {selected.product?.price != null && (
                        <p className="mt-2 text-sm font-black text-[#15945D]">
                          TZS {Number(selected.product.price).toLocaleString("en-TZ")}
                        </p>
                      )}
                      <a
                        href={`/product/${selected.product_id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 inline-flex text-[11px] font-bold text-[#15945D] hover:underline"
                      >
                        View product →
                      </a>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#E4ECE6] bg-white p-4">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#789082]">
                      Conversation
                    </p>
                    <p className="mt-2 text-xs font-semibold text-[#294536]">
                      {messages.length} messages
                    </p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      Started {new Date(selected.last_message_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="p-5 text-xs leading-5 text-slate-500">
                  Select a conversation to view customer and product details.
                </p>
              )}
            </aside>
          )}
        </div>
      </div>
    </main>
  );
}

export default function ChatWorkspace({
  mode = "buyer",
}: {
  mode?: "buyer" | "seller" | "admin";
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
