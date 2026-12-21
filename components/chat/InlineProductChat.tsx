"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type ChatMessage = {
  id: number;
  sender_id: string;
  body: string | null;
  attachment_url: string | null;
  created_at: string;
  read_at: string | null;
};

type SenderProfile = {
  name: string;
  avatar: string | null;
};

function getChatDateLabel(value: string): string {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(date, today)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";

  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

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
  const [senderProfiles, setSenderProfiles] = useState<Record<string, SenderProfile>>({});
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [error, setError] = useState("");
  const [otherTyping, setOtherTyping] = useState(false);
  const [otherTypingName, setOtherTypingName] = useState("Seller");
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, otherTyping]);

  const loadMessages = useCallback(async (id: string) => {
    const response = await fetch(`/api/chat/conversations/${id}/messages`, {
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Unable to load messages.");
    setMessages(result.messages || []);
    setSenderProfiles(result.senderProfiles || {});

    // Opening the conversation marks incoming messages as read.
    await fetch(`/api/chat/conversations/${id}/read`, {
      method: "PATCH",
    });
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

        const id = result?.conversation?.id;
        if (typeof id !== "string" || !id.trim()) {
          throw new Error(
            result?.error || "Chat could not obtain a conversation ID. Please refresh and try again."
          );
        }

        if (!active) return;
        setConversationId(id);
        await loadMessages(id);
        if (!active) return;

        channel = supabase
          .channel(`gamora-chat-${id}`)
          .on("broadcast", { event: "typing" }, ({ payload }) => {
            if (payload?.sender_id === user.id) return;
            setOtherTyping(Boolean(payload?.typing));
            if (payload?.typing) {
              setOtherTypingName(
                typeof payload?.display_name === "string" && payload.display_name.trim()
                  ? payload.display_name.trim()
                  : sellerName || "Seller"
              );
            }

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
              filter: `conversation_id=eq.${id}`,
            },
            () => {
              void loadMessages(id);
            }
          )
          .subscribe();

        channelRef.current = channel;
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
      channelRef.current = null;
      if (typingTimer.current) clearTimeout(typingTimer.current);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [productId, router, loadMessages]);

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

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const body = draft.trim();
    const file = selectedFile;
    const activeConversationId = conversationId;

    if ((!body && !file) || !activeConversationId || sending) return;

    const optimisticId = -Date.now();
    let optimisticAdded = false;

    setSending(true);
    setError("");

    try {
      let attachmentPath = "";

      if (file) {
        attachmentPath = await uploadAttachment(file, activeConversationId);
      }

      const optimisticMessage: ChatMessage = {
        id: optimisticId,
        sender_id: userId,
        body: body || null,
        attachment_url: null,
        created_at: new Date().toISOString(),
        read_at: null,
      };

      setMessages((previous) => [...previous, optimisticMessage]);
      optimisticAdded = true;

      setDraft("");
      setSelectedFile(null);
      setUploadProgress(0);

      const response = await fetch(
        `/api/chat/conversations/${activeConversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body, attachmentPath }),
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.message) {
        throw new Error(result.error || "Message was not sent.");
      }

      setMessages((previous) =>
        previous.map((message) =>
          message.id === optimisticId ? result.message : message
        )
      );

      if (file) {
        void loadMessages(activeConversationId).catch((refreshError) => {
          console.warn("Chat attachment refresh failed:", refreshError);
        });
      }
    } catch (err) {
      if (optimisticAdded) {
        setMessages((previous) =>
          previous.filter((message) => message.id !== optimisticId)
        );
      }

      if (!draft.trim()) setDraft(body);
      if (file) setSelectedFile(file);

      setError(err instanceof Error ? err.message : "Message was not sent.");
    } finally {
      setSending(false);
    }
  }

  const buyerHasSentMessage = messages.some((message) => message.sender_id === userId);

  const quickReplies = [
    "Is this product available?",
    "What is the delivery cost?",
    "Can I get more product details?",
  ];

  return (
    <div className="fixed bottom-16 right-2 z-[100] flex w-[min(320px,calc(100vw-16px))] sm:bottom-6 sm:right-6">
      <section className="flex h-[min(380px,calc(100dvh-100px))] max-h-[calc(100dvh-100px)] w-full flex-col overflow-hidden rounded-[18px] border border-[#DCE9DF] bg-white shadow-[0_18px_55px_rgba(0,0,0,0.22)]">
        <header className="relative flex items-center justify-between border-b border-[#E0ECE3] bg-gradient-to-r from-[#EAF6EE] via-white to-[#F2F9F4] px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#15945D]">
              Gamora Online Marketplace
            </p>
            <h2 className="mt-1 truncate text-base font-black tracking-tight text-[#123D29]">
              Chat with {sellerName}
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><span className="h-2 w-2 rounded-full bg-[#15945D]" /> Private buyer and seller chat</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#E2ECE5] bg-white text-xl text-slate-500 shadow-sm transition hover:bg-red-50 hover:text-red-600"
          >
            ×
          </button>
        </header>

        <div ref={messagesContainerRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#EDF7F0] via-[#F8FBF9] to-[#F3F8F4] px-3 py-3">
          {otherTyping && (
            <div className="flex w-fit items-center gap-2 rounded-2xl rounded-bl-md border border-emerald-100 bg-white px-4 py-3 text-xs font-medium text-emerald-800 shadow-sm">
              <span>{otherTypingName} is typing</span>
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#1686D9]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#1686D9] [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#1686D9] [animation-delay:300ms]" />
              </span>
            </div>
          )}
          {loading && (
            <p className="py-12 text-center text-sm text-slate-500">Opening conversation...</p>
          )}

          {!loading && !error && messages.length === 0 && (
            <div className="mx-auto max-w-xs rounded-3xl border border-dashed border-[#CFE3D5] bg-white/80 px-5 py-8 text-center shadow-sm">
              <p className="text-sm font-bold text-[#173D2B]">Start the conversation</p>
              <p className="mt-1 text-xs text-slate-500">
                Ask the seller about this product.
              </p>
            </div>
          )}

          {messages.map((message, index) => {
            const mine = message.sender_id === userId;
            const profile = senderProfiles[message.sender_id];
            const displayName = profile?.name || (mine ? "You" : sellerName);
            const initial = displayName.trim().charAt(0).toUpperCase() || "?";
            const currentDate = new Date(message.created_at).toDateString();
            const previousDate = index > 0
              ? new Date(messages[index - 1].created_at).toDateString()
              : null;
            const showDate = index === 0 || currentDate !== previousDate;
            return (
              <div key={message.id}>
                {showDate && (
                  <div className="flex justify-center py-3">
                    <span className="rounded-full border border-[#E3ECE6] bg-white px-3 py-1 text-[10px] font-semibold text-slate-500">
                      {getChatDateLabel(message.created_at)}
                    </span>
                  </div>
                )}
                <div className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
                {!mine && (
                  <div
                    className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#E5F1E9] text-xs font-bold text-[#17613F]"
                    title={displayName}
                  >
                    {profile?.avatar ? (
                      <img src={profile.avatar} alt={displayName} className="h-full w-full object-cover" />
                    ) : initial}
                  </div>
                )}
                <div className="flex w-fit max-w-[88%] flex-col sm:max-w-[78%]">
                  <div className={`w-full rounded-[18px] px-3 py-2.5 shadow-[0_3px_12px_rgba(20,50,30,0.06)] ${
                    mine
                      ? "rounded-br-md bg-gradient-to-br from-[#168052] to-[#0E5B3B] text-white shadow-[0_6px_18px_rgba(17,99,68,0.17)]"
                      : "rounded-bl-md border border-[#E3ECE6] bg-white text-[#263B30]"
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
                          <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
                </div>
                <div className={`mt-1 flex items-center gap-1 px-1 text-[10px] text-slate-400 ${
                  mine ? "justify-end" : "justify-start"
                }`}>
                  <span>
                    {new Date(message.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {mine && (
                    <span
                      className={`font-extrabold ${
                        message.read_at ? "text-sky-500" : "text-slate-400"
                      }`}
                      title={message.read_at ? "Read" : "Sent"}
                      aria-label={message.read_at ? "Read" : "Sent"}
                    >
                      {message.read_at ? "✓✓" : "✓"}
                    </span>
                  )}
                </div>
                </div>
                {mine && (
                  <div
                    className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#DDF0E4] text-xs font-bold text-[#17613F]"
                    title={displayName}
                  >
                    {profile?.avatar ? (
                      <img src={profile.avatar} alt={displayName} className="h-full w-full object-cover" />
                    ) : initial}
                  </div>
                )}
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

        <div className="shrink-0 border-t border-[#E2ECE5] bg-white p-3 shadow-[0_-5px_20px_rgba(20,50,30,0.035)]">
          {!buyerHasSentMessage && (
            <div className="mb-3">
              <p className="mb-2 text-[10px] font-extrabold tracking-[0.14em] text-[#789082]">
                QUICK MESSAGES
              </p>
              <div className="flex flex-wrap gap-2">
                {quickReplies.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    onClick={() => setDraft(reply)}
                    className="rounded-full border border-[#D6E8DB] bg-[#F3F9F5] px-3 py-2 text-[10px] font-bold text-[#176344] hover:bg-[#E8F4EC]"
                  >
                    {reply}
                  </button>
                ))}
              </div>
            </div>
          )}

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

          <form onSubmit={sendMessage} className="flex items-end gap-2 rounded-[20px] border border-[#DCE9DF] bg-[#F7FAF8] p-2 focus-within:border-[#15945D] focus-within:bg-white">
            <label className="flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#DCE8E0] bg-white px-3 text-xs font-bold text-[#176344]">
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
              rows={2}
              maxLength={5000}
              placeholder="Write your message..."
              className="block min-h-11 min-w-0 flex-1 resize-y border-0 bg-transparent p-3 text-sm text-[#24372D] outline-none placeholder:text-[#91A499] focus:ring-0"
            />

            <button
              type="submit"
              disabled={(!draft.trim() && !selectedFile) || sending || uploading || !conversationId}
              className="h-11 shrink-0 rounded-xl bg-[#168052] px-5 text-xs font-extrabold text-white transition hover:bg-[#0E5B3B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {sending ? "Sending..." : "Send"}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
