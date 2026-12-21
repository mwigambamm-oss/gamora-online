"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Conversation = {
  id: string;
  last_message_at: string;
  unread_count: number;
  seller: {
    name: string;
    verified: boolean;
    official: boolean;
  };
  latest_message?: {
    id: number;
    conversation_id: string;
    sender_id: string;
    body: string | null;
    attachment_url: string | null;
    created_at: string;
    read_at: string | null;
  } | null;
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

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const formatDate = (value: string) => {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";

  return date.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export default function BuyerInboxWidget() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [open, setOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [error, setError] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedIdRef = useRef(selectedId);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

    void fetch(`/api/chat/conversations/${id}/read`, {
      method: "PATCH",
    }).catch(() => undefined);

    // Refresh the inbox in the background; do not delay displaying messages.
    void loadConversations().catch(() => undefined);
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
        if (active) {
          setError(err instanceof Error ? err.message : "Inbox refresh failed.");
        }
      });
    };

    refresh();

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
    if (!selectedId || !userId) return;

    setOtherTyping(false);

    const channel = supabase
      .channel(`gamora-chat-${selectedId}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.sender_id === userId || payload?.userId === userId) return;

        const isTyping = Boolean(payload?.typing ?? payload?.isTyping);
        setOtherTyping(isTyping);

        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);

        if (isTyping) {
          typingTimerRef.current = setTimeout(() => {
            setOtherTyping(false);
          }, 2500);
        }
      })
      .subscribe();

    typingChannelRef.current = channel;

    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [selectedId, userId]);

  useEffect(() => {
    if (selectedId && !loading) {
      bottomRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [selectedId, messages, loading, otherTyping]);

  async function openConversation(id: string) {
    setSelectedId(id);
    setMessages([]);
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

  async function uploadAttachment(file: File): Promise<string> {
    if (!selectedId || !userId) throw new Error("Chat session is not ready.");

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];

    if (!allowedTypes.includes(file.type)) {
      throw new Error("Choose a JPG, PNG, WEBP or PDF file.");
    }

    if (file.size > 10 * 1024 * 1024) {
      throw new Error("File size must not exceed 10MB.");
    }

    const extension = file.name.split(".").pop()?.toLowerCase() || "file";
    const path = `${selectedId}/${userId}/${crypto.randomUUID()}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("chat-attachments")
      .upload(path, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });

    if (uploadError) throw new Error(uploadError.message);

    return path;
  }

  function broadcastTyping(isTyping: boolean) {
    if (!typingChannelRef.current) return;

    void typingChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: {
        sender_id: userId,
        typing: isTyping,
        userId,
        isTyping,
        display_name: "Customer",
      },
    });
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const body = draft.trim();
    const file = selectedFile;
    const conversationId = selectedId;

    if ((!body && !file) || !conversationId || sending || uploading) return;

    setSending(true);
    setError("");

    try {
      let attachmentPath: string | undefined;

      if (file) {
        setUploading(true);
        attachmentPath = await uploadAttachment(file);
        setUploading(false);
      }

      const response = await fetch(
        `/api/chat/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body, attachmentPath }),
        }
      );

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || "Message was not sent.");
      }

      setDraft("");
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";

      broadcastTyping(false);
      await loadMessages(conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message was not sent.");
    } finally {
      setSending(false);
      setUploading(false);
    }
  }

  const unreadTotal = conversations.reduce(
    (sum, item) => sum + (item.unread_count || 0),
    0
  );

  const selected = conversations.find((item) => item.id === selectedId);

  return (
    <div className="fixed bottom-16 right-3 z-[10000] sm:bottom-6 sm:right-6">
      {open && (
        <section className="mb-3 flex h-[min(380px,calc(100dvh-100px))] w-[min(320px,calc(100vw-16px))] flex-col overflow-hidden rounded-2xl border border-[#DCE9DF] bg-white shadow-[0_18px_65px_rgba(0,0,0,0.22)]">
          <header className="relative flex shrink-0 items-center justify-between overflow-hidden bg-gradient-to-r from-[#104D30] via-[#17633F] to-[#218653] px-3.5 py-3 text-white">
            <div className="absolute -right-5 -top-8 h-24 w-24 rounded-full bg-white/10" />

            <div className="relative flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/15 text-sm font-black">
                G
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-xs font-extrabold">
                  {selected ? selected.seller.name : "Gamora Online"}
                </h2>
                <p className="text-[10px] text-emerald-100">
                  {selected ? "Private conversation" : "Marketplace inbox"}
                </p>
              </div>
            </div>

            <div className="relative flex shrink-0 items-center gap-1">
              {selected && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId("");
                    setMessages([]);
                    setDraft("");
                    setSelectedFile(null);
                    setError("");
                  }}
                  aria-label="Back to inbox"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/15"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
              )}

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close inbox"
                className="flex h-8 w-8 items-center justify-center rounded-full text-xl text-white/90 hover:bg-white/15"
              >
                ×
              </button>
            </div>
          </header>

          {!userId ? (
            <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
              <p className="text-xs font-semibold text-[#263B30]">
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
              <div
                className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
                style={{
                  backgroundColor: "#F5FAF6",
                  backgroundImage:
                    "radial-gradient(circle at 15% 15%, rgba(22,128,82,0.045), transparent 35%)",
                }}
              >
                {loading && (
                  <p className="py-5 text-center text-[10px] text-slate-500">
                    Loading messages...
                  </p>
                )}

                {!loading && messages.length === 0 && (
                  <div className="py-8 text-center">
                    <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#E4F2E8] text-[#17633F]">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5">
                        <path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5Z" />
                      </svg>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Start the conversation with the seller.
                    </p>
                  </div>
                )}

                {messages.map((message, index) => {
                  const mine = message.sender_id === userId;
                  const previous = messages[index - 1];
                  const showDate =
                    !previous ||
                    new Date(previous.created_at).toDateString() !==
                      new Date(message.created_at).toDateString();

                  return (
                    <div key={message.id}>
                      {showDate && (
                        <div className="my-3 flex justify-center">
                          <span className="rounded-full border border-[#E2ECE5] bg-white/90 px-2.5 py-1 text-[9px] font-semibold text-slate-500 shadow-sm">
                            {formatDate(message.created_at)}
                          </span>
                        </div>
                      )}

                      <div className={`mb-2 flex items-end gap-1.5 ${mine ? "justify-end" : "justify-start"}`}>
                        {!mine && (
                          <div className="mb-4 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#DCE9DF] bg-white text-[9px] font-black text-[#17633F]">
                            G
                          </div>
                        )}

                        <div
                          className={`max-w-[82%] rounded-2xl px-3 py-2 shadow-sm ${
                            mine
                              ? "rounded-br-sm bg-gradient-to-br from-[#17633F] to-[#218653] text-white"
                              : "rounded-bl-sm border border-[#E2ECE5] bg-white text-[#263B30]"
                          }`}
                        >
                          {message.attachment_url && (
                            <a
                              href={message.attachment_url}
                              target="_blank"
                              rel="noreferrer"
                              className={`mb-1 block overflow-hidden rounded-lg text-[10px] font-semibold underline ${
                                mine ? "text-emerald-50" : "text-[#17633F]"
                              }`}
                            >
                              {/\.(jpg|jpeg|png|webp)(\?|$)/i.test(message.attachment_url) ? (
                                <img
                                  src={message.attachment_url}
                                  alt="Chat attachment"
                                  className="max-h-32 max-w-full rounded-lg object-cover"
                                />
                              ) : (
                                <span className="flex items-center gap-1.5 rounded-lg bg-black/5 px-2 py-2">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                                    <path d="M14 2v6h6M8 13h8M8 17h6" />
                                  </svg>
                                  View attachment
                                </span>
                              )}
                            </a>
                          )}

                          {message.body && (
                            <p className="whitespace-pre-wrap break-words text-[11px] leading-relaxed">
                              {message.body}
                            </p>
                          )}

                          <p className={`mt-1 flex items-center justify-end gap-1 text-[9px] ${
                            mine ? "text-emerald-100" : "text-slate-400"
                          }`}>
                            {formatTime(message.created_at)}
                            {mine && (
                              <span className={message.read_at ? "font-black text-white" : "text-emerald-100"}>
                                {message.read_at ? "✓✓" : "✓"}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {otherTyping && (
                  <div className="mb-2 flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[9px] font-black text-[#17633F]">
                      G
                    </div>
                    <div className="rounded-2xl rounded-bl-sm border border-[#E2ECE5] bg-white px-3 py-2 text-[10px] text-slate-500">
                      Seller is typing...
                    </div>
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              <form
                onSubmit={sendMessage}
                className="shrink-0 border-t border-[#E2ECE5] bg-white p-2.5"
              >
                {selectedFile && (
                  <div className="mb-2 flex items-center justify-between rounded-lg bg-[#EFF7F1] px-2.5 py-1.5">
                    <span className="min-w-0 truncate text-[10px] font-semibold text-[#17633F]">
                      {selectedFile.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className="ml-2 text-sm font-bold text-slate-500"
                      aria-label="Remove attachment"
                    >
                      ×
                    </button>
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0] || null;
                      if (!file) return;

                      if (file.size > 10 * 1024 * 1024) {
                        setError("File size must not exceed 10MB.");
                        event.target.value = "";
                        return;
                      }

                      setError("");
                      setSelectedFile(file);
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach a file"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF6EE] text-[#17633F] transition hover:bg-[#DCEFE2]"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
                      <path d="m21.4 11.1-8.9 8.9a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
                    </svg>
                  </button>

                  <textarea
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      broadcastTyping(Boolean(event.target.value.trim()));
                    }}
                    onBlur={() => broadcastTyping(false)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    rows={1}
                    maxLength={5000}
                    placeholder="Write a message..."
                    className="max-h-20 min-h-9 min-w-0 flex-1 resize-none rounded-xl border border-[#DCE9DF] bg-[#F7FAF8] px-3 py-2 text-[11px] outline-none transition focus:border-[#15945D]"
                  />

                  <button
                    type="submit"
                    disabled={(!draft.trim() && !selectedFile) || sending || uploading}
                    className="flex h-9 shrink-0 items-center justify-center rounded-xl bg-[#17633F] px-3.5 text-[10px] font-extrabold text-white shadow-sm transition hover:bg-[#104D30] disabled:opacity-40"
                  >
                    {uploading ? "..." : sending ? "..." : "Send"}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto bg-[#FBFDFC]">
              <div className="border-b border-[#EDF2EE] px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#668071]">
                  Your conversations
                </p>
              </div>

              {conversations.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#EAF6EE] text-[#17633F]">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5">
                      <path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5Z" />
                    </svg>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    No conversations yet. Chat with a seller to get started.
                  </p>
                </div>
              ) : (
                conversations.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void openConversation(item.id)}
                    className="flex w-full items-center gap-2.5 border-b border-[#EDF2EE] px-3.5 py-3 text-left transition hover:bg-[#F1F8F3]"
                  >
                    {item.product?.image ? (
                      <img
                        src={item.product.image}
                        alt=""
                        className="h-11 w-11 shrink-0 rounded-full border border-[#E5EEE7] object-cover"
                      />
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EAF6EE] text-sm font-black text-[#17633F]">
                        {item.seller.name.charAt(0).toUpperCase()}
                      </span>
                    )}

                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1">
                        <span className="truncate text-[11px] font-extrabold text-[#263B30]">
                          {item.seller.name}
                        </span>
                        {item.seller.verified && (
                          <svg
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            aria-label="Verified seller"
                            className="h-3.5 w-3.5 shrink-0 text-blue-500"
                          >
                            <path fillRule="evenodd" d="M10 1.5 12.2 3l2.65-.1.85 2.5 2.15 1.55-.85 2.5.85 2.5-2.15 1.55-.85 2.5-2.65-.1L10 17.5l-2.2-1.5-2.65.1-.85-2.5-2.15-1.55.85-2.5-.85-2.5L4.3 5.5l.85-2.5L7.8 3 10 1.5Zm3.25 6.2a.75.75 0 0 0-1.1-1.02L9.1 9.95 7.85 8.7a.75.75 0 1 0-1.06 1.06l1.8 1.8a.75.75 0 0 0 1.08-.02l3.58-3.84Z" clipRule="evenodd" />
                          </svg>
                        )}
                      </span>
                      <span className="mt-1 block truncate text-[9px] text-slate-500">
                        {item.latest_message?.body ||
                          (item.product?.name ? `About ${item.product.name}` : "Open conversation")}
                      </span>
                      <span className="mt-1 block text-[9px] text-slate-400">
                        {formatDate(item.last_message_at)}
                      </span>
                    </span>

                    {!!item.unread_count && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#168052] px-1.5 text-[9px] font-black text-white">
                        {item.unread_count > 99 ? "99+" : item.unread_count}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}

          {error && (
            <p className="shrink-0 border-t border-red-100 bg-red-50 px-3 py-1.5 text-[10px] text-red-700">
              {error}
            </p>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if ("Notification" in window && Notification.permission === "default") {
            void Notification.requestPermission();
          }
        }}
        aria-label="Open inbox"
        className="relative ml-auto flex h-12 items-center gap-2 rounded-full bg-[#17633F] px-4 text-sm font-extrabold text-white shadow-lg shadow-emerald-950/20 transition hover:bg-[#104D30]"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-5 w-5 shrink-0"
          aria-hidden="true"
        >
          <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" />
        </svg>
        <span>Inbox</span>
        {unreadTotal > 0 && (
          <span
            aria-label={`${unreadTotal} unread messages`}
            className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-[10px] font-black text-white shadow-md"
          >
            {unreadTotal > 99 ? "99+" : unreadTotal}
          </span>
        )}
      </button>
    </div>
  );
}
