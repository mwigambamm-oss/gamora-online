"use client";

import { LayoutDashboard, Package, ClipboardList, MessagesSquare, ChartNoAxesColumn, Settings, Search } from "lucide-react";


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
  latest_message?: Message | null;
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
  const [inboxFilter, setInboxFilter] = useState<"all" | "unread">("all");
  const [detailsTab, setDetailsTab] = useState<"profile" | "order">("profile");
  const [moreOpen, setMoreOpen] = useState(false);

  const [error, setError] = useState("");
  const [otherTyping, setOtherTyping] = useState(false);
  const [typingDisplayName, setTypingDisplayName] = useState("Customer");
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inboxListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = inboxListRef.current;
    if (!list) return;
    list.scrollTo({ top: 0, behavior: "smooth" });
  }, [conversations[0]?.id, conversations[0]?.last_message_at]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || !selectedId) return;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, otherTyping, selectedId]);


  useEffect(() => {
    if (mode === "admin") {
      setTypingDisplayName("Gamora");
      return;
    }

    if (mode === "buyer") {
      setTypingDisplayName("Customer");
      return;
    }

    let active = true;

    fetch("/api/seller/profile", { cache: "no-store" })
      .then((response) => response.json())
      .then((result) => {
        if (!active) return;
        const shopName = result?.seller?.shop_name;
        setTypingDisplayName(
          typeof shopName === "string" && shopName.trim()
            ? shopName.trim()
            : "Seller"
        );
      })
      .catch(() => {
        if (active) setTypingDisplayName("Seller");
      });

    return () => {
      active = false;
    };
  }, [mode]);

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
        },
        (payload) => {
          const changedConversationId =
            (payload.new as { conversation_id?: string } | null)?.conversation_id;

          if (changedConversationId === selectedId) {
            loadMessages(selectedId).catch(console.error);
          }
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
    const file = selectedFile;
    const activeId = selectedId;

    if ((!body && !file) || !activeId || sending) return;

    const optimisticId = -Date.now();
    let optimisticAdded = false;

    setSending(true);
    setError("");

    try {
      let attachmentPath = "";

      if (file) {
        attachmentPath = await uploadAttachment(file, activeId);
      }

      const optimisticMessage: Message = {
        id: optimisticId,
        conversation_id: activeId,
        sender_id: userId,
        body: body || null,
        attachment_url: null,
        read_at: null,
        created_at: new Date().toISOString(),
      };

      setMessages((current) => [...current, optimisticMessage]);
      optimisticAdded = true;

      setDraft("");
      setSelectedFile(null);
      setUploadProgress(0);

      const sendUrl = mode === "admin"
        ? `/api/admin-new/messages/${activeId}`
        : `/api/chat/conversations/${activeId}/messages`;

      const response = await fetch(sendUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, attachmentPath }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.message) {
        throw new Error(result.error || "Message failed.");
      }

      setMessages((current) =>
        current.map((message) =>
          message.id === optimisticId ? result.message : message
        )
      );

      if (file) {
        void loadMessages(activeId).catch(() => {});
      }

      void loadConversations().catch(() => {});
    } catch (err) {
      if (optimisticAdded) {
        setMessages((current) =>
          current.filter((message) => message.id !== optimisticId)
        );
      }

      setDraft(body);
      if (file) setSelectedFile(file);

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
    const matchesSearch = !query || [
      conversation.buyer?.name,
      conversation.buyer?.email,
      conversation.product?.name,
    ].some((value) => value?.toLowerCase().includes(query));

    const matchesFilter =
      inboxFilter === "all" || (conversation.unread_count || 0) > 0;

    return matchesSearch && matchesFilter;
  });

  return (
    <main className="min-h-screen bg-[#EEF2F8] p-2 sm:p-4">
      <div className="mx-auto max-w-[1800px]">
        {error && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className={`grid h-[calc(100dvh-32px)] min-h-[560px] overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-sm
          ${mode === "admin"
            ? "grid-cols-1 md:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[350px_minmax(0,1fr)]"
            : "grid-cols-1 md:grid-cols-[54px_270px_minmax(0,1fr)] xl:grid-cols-[54px_300px_minmax(0,1fr)_300px]"}`}>

          {/* LEFT NAVIGATION RAIL */}
          <nav className={`${mode === "admin" ? "hidden" : "hidden md:flex"} flex-col items-center gap-3 border-r border-[#E6EAF0] bg-white py-5`}>
            <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#176B52] text-lg font-black text-white">
              G
            </div>

            {[
              { label: "Dashboard", icon: LayoutDashboard },
              { label: "Products", icon: Package },
              { label: "Orders", icon: ClipboardList },
              { label: "Messages", icon: MessagesSquare },
              { label: "Analytics", icon: ChartNoAxesColumn },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => {
                  const destinations = mode === "admin"
                    ? { Dashboard: "/admin-new?section=Dashboard", Products: "/admin-new?section=Products", Orders: "/admin-new?section=Orders", Messages: "/admin-new?section=Messages", Analytics: "/admin-new?section=Reports" }
                    : mode === "seller"
                    ? { Dashboard: "/seller?section=overview", Products: "/seller?section=products", Orders: "/seller?section=orders", Messages: "/seller?section=messages", Analytics: "/seller?section=analytics" }
                    : { Dashboard: "/", Products: "/all-products", Orders: "/orders", Messages: "/messages", Analytics: "/profile" };
                  window.location.assign(destinations[item.label as keyof typeof destinations]);
                }}
                className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                  item.label === "Messages"
                    ? "bg-[#E8F1FC] text-[#2878C8]"
                    : "text-[#8290A1] hover:bg-[#F0F4F8] hover:text-[#34465C]"
                }`}
              >
                <item.icon
                  size={24}
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
                {item.label === "Messages" && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#E65353]" />
                )}
              </button>
            ))}

            <button
              type="button"
              title="Settings"
              aria-label="Settings"
              onClick={() => {
                window.location.assign(
                  mode === "admin"
                    ? "/admin-new?section=Settings"
                    : mode === "seller"
                    ? "/seller?section=store-settings"
                    : "/account"
                );
              }}
              className="mt-auto flex h-11 w-11 items-center justify-center rounded-xl text-[#8290A1] hover:bg-[#F0F4F8]"
            >
              <Settings size={24} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </nav>

          {/* INBOX */}
          <aside className={`flex min-h-0 min-w-0 flex-col border-b border-[#E6EAF0] bg-white md:border-b-0 md:border-r ${mode === "admin" ? "h-full" : "min-h-[300px]"}`}>
            <div className="border-b border-[#E9EDF2] px-5 py-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold tracking-tight text-[#17212B]">Chats</h2>
                <span className="rounded-full bg-[#F0F3F8] px-2 py-1 text-[10px] font-semibold text-slate-500">
                  {conversations.length} chats
                </span>
              </div>

              <div className="mt-4 flex items-center gap-2 rounded-full border border-transparent bg-[#F0F2F5] px-4 py-3 focus-within:border-[#B8D8F5]">
                <Search size={19} strokeWidth={2} className="shrink-0 text-slate-400" aria-hidden="true" />
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search Messenger"
                  className="w-full min-w-0 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400"
                />
              </div>

              <div className="mt-4 flex items-center gap-5 border-b border-[#EEF0F2] text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setInboxFilter("all")}
                  aria-pressed={inboxFilter === "all"}
                  className={`border-b-2 pb-3 transition ${
                    inboxFilter === "all"
                      ? "border-[#1686D9] text-[#1686D9]"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setInboxFilter("unread")}
                  aria-pressed={inboxFilter === "unread"}
                  className={`flex items-center gap-1.5 border-b-2 pb-3 transition ${
                    inboxFilter === "unread"
                      ? "border-[#1686D9] text-[#1686D9]"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Unread
                  <span className="rounded-full bg-[#EEF2F6] px-1.5 py-0.5 text-[9px]">
                    {conversations.filter((item) => (item.unread_count || 0) > 0).length}
                  </span>
                </button>
              </div>
            </div>

            <div ref={inboxListRef} className="flex-1 overflow-y-auto">
              {loading ? (
                <p className="p-5 text-sm text-slate-400">Loading conversations...</p>
              ) : visibleConversations.length === 0 ? (
                <div className="p-6 text-center text-xs leading-5 text-slate-400">
                  No conversations found.
                </div>
              ) : visibleConversations.map((conversation) => {
                const active = selectedId === conversation.id;
                const personName = mode !== "buyer"
                  ? conversation.buyer?.name || "Customer"
                  : "Seller";

                return (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() => setSelectedId(conversation.id)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition ${
                      active ? "bg-[#EAF3FF]" : "hover:bg-[#F5F6F7]"
                    }`}
                  >
                    <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#E7EDF5] text-base font-bold text-[#53677F]">
                      {conversation.product?.image
                        ? <img
                            src={conversation.product.image}
                            alt={conversation.product.name || "Product"}
                            className="h-full w-full object-cover"
                          />
                        : personName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`truncate text-[13px] ${unreadCount(conversation) > 0 ? "font-extrabold text-[#17212B]" : "font-semibold text-[#263548]"}`}>
                          {personName}
                        </span>
                        <span className="shrink-0 text-[9px] text-slate-400">
                          {new Date(conversation.last_message_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="mt-1 flex min-w-0 items-center gap-1.5">
                        <p className={`min-w-0 flex-1 truncate text-xs ${unreadCount(conversation) > 0 ? "font-semibold text-[#263548]" : "text-slate-500"}`}>
                          {conversation.latest_message?.body?.trim()
                            || (conversation.latest_message?.attachment_url ? "Attachment" : "No messages yet")}
                        </p>
                        {conversation.latest_message?.sender_id === userId &&
                          unreadCount(conversation) === 0 && (
                            <span
                              title={conversation.latest_message.read_at ? "Read" : "Sent"}
                              className={`shrink-0 text-[12px] font-bold ${
                                conversation.latest_message.read_at
                                  ? "text-[#1686D9]"
                                  : "text-slate-400"
                              }`}
                            >
                              {conversation.latest_message.read_at ? "✓✓" : "✓"}
                            </span>
                          )}
                      </div>
                    </div>
                    {unreadCount(conversation) > 0 && (
                      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#1686D9] px-1 text-[10px] font-bold text-white">
                        {unreadCount(conversation) > 99 ? "99+" : unreadCount(conversation)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {mode !== "admin" && (
              <div className="border-t border-[#E8EDF2] bg-[#F8FAFC] p-3">
                <p className="text-xs font-semibold text-[#34465C]">Need help?</p>
                <p className="mt-1 text-[10px] text-slate-500">Gamora Online customer support</p>
              </div>
            )}
          </aside>

          {/* CHAT PANEL */}
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-white">
            <div className={`${mode === "admin" ? "hidden" : "flex"} flex-wrap items-center gap-2 border-b border-[#E2E7EF] bg-white px-4 py-3`}>
              <button type="button" onClick={() => setSearchTerm("")} aria-current="page" className="mr-2 rounded-md px-2 py-2 text-xs font-bold text-[#326FAF] hover:bg-[#F1F6FC]">Inbox</button>
              <a href="/all-products" className="rounded-md border border-[#DCE6F2] bg-[#F1F6FC] px-3 py-2 text-[11px] font-semibold text-[#326FAF] hover:bg-[#E7F0FA]">Marketplace</a>
              <span className="ml-auto text-[10px] text-slate-400">
                {mode === "admin" ? "Admin workspace" : mode === "seller" ? "Seller workspace" : "Buyer workspace"}
              </span>
            </div>

            {selected ? (
              <>
                <header className="flex items-center gap-3 border-b border-[#E8EAED] bg-white px-5 py-4 sm:px-6">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#DFE8F2] text-base font-bold text-[#49617B]">
                    {selected.buyer?.avatar
                      ? <img src={selected.buyer.avatar} alt="" className="h-full w-full object-cover" />
                      : (selected.buyer?.name || "C").charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold text-[#263548]">
                      {mode !== "buyer" ? selected.buyer?.name || "Customer" : "Seller"}
                    </h2>
                    <p className="truncate text-[11px] text-slate-500">
                      {selected.product?.name || `Product #${selected.product_id}`}
                    </p>
                  </div>
                  <span className="hidden text-[11px] font-medium text-slate-400 sm:inline-block">
                    {selected.buyer?.email || "Gamora marketplace conversation"}
                  </span>
                  <div className="relative">
                    <button type="button" title="More options" aria-label="More conversation options" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)} className="rounded-md px-2 py-1 text-xl text-slate-500 hover:bg-[#F1F4F8]">⋯</button>
                    {moreOpen && (
                      <div className="absolute right-0 top-full z-30 mt-2 w-48 overflow-hidden rounded-lg border border-[#E1E7EF] bg-white py-1 shadow-lg">
                        <button type="button" onClick={() => {
                          setMoreOpen(false);
                          Promise.all([loadMessages(selected.id), loadConversations()]).catch((err) => setError(err instanceof Error ? err.message : "Unable to refresh conversation."));
                        }} className="block w-full px-4 py-2.5 text-left text-xs font-medium text-[#34465C] hover:bg-[#F4F7FA]">Refresh conversation</button>
                        <a href={`/product/${selected.product_id}`} target="_blank" rel="noreferrer" onClick={() => setMoreOpen(false)} className="block px-4 py-2.5 text-xs font-medium text-[#34465C] hover:bg-[#F4F7FA]">View product</a>
                      </div>
                    )}
                  </div>
                </header>

                <div ref={messagesContainerRef} className={`min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6 ${mode === "admin" ? "bg-white" : "bg-[#F0F3FA]"}`}>
                  <div className="mx-auto w-fit rounded-full bg-white/80 px-3 py-1 text-[10px] text-slate-400">
                    {new Date(selected.last_message_at).toLocaleDateString()}
                  </div>

                  {messages.length === 0 && !otherTyping && (
                    <div className="py-16 text-center text-xs text-slate-400">
                      Start the conversation by sending a message.
                    </div>
                  )}

                  {messages.map((message) => {
                    const mine = message.sender_id === userId;
                    return (
                      <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div className={`w-fit max-w-[min(78%,560px)] rounded-[20px] px-4 py-2.5 shadow-none sm:max-w-[min(65%,560px)] ${
                          mine
                            ? "rounded-br-[5px] bg-[#1686D9] text-white"
                            : "rounded-bl-[5px] bg-[#F0F2F5] text-[#202124]"
                        }`}>
                          {message.attachment_url && (
                            <div className="mb-2">
                              {message.attachment_url.toLowerCase().includes(".pdf") ? (
                                <a href={message.attachment_url} target="_blank" rel="noreferrer" className="text-xs underline">
                                  View attached PDF
                                </a>
                              ) : (
                                <a href={message.attachment_url} target="_blank" rel="noreferrer">
                                  <img src={message.attachment_url} alt="Chat attachment" className="max-h-64 max-w-full rounded-lg object-contain" />
                                </a>
                              )}
                            </div>
                          )}
                          {message.body && <p className="whitespace-pre-wrap break-words text-[13px] leading-5">{message.body}</p>}
                          <div className={`mt-1 text-right text-[9px] ${mine ? "text-blue-100" : "text-slate-400"}`}>
                            {new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {mine && <span className={`ml-1 font-bold ${message.read_at ? "text-white" : "opacity-70"}`}>{message.read_at ? "✓✓" : "✓"}</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {otherTyping && (
                    <div className="flex w-fit items-center gap-2 rounded-lg border border-[#E3E8EF] bg-white px-4 py-3 text-xs text-slate-500">
                      {selected.role === "buyer" ? "Seller" : "Customer"} is typing
                      <span className="flex gap-1"><i className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" /><i className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:150ms]" /><i className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:300ms]" /></span>
                    </div>
                  )}
                </div>

                <form onSubmit={sendMessage} className="border-t border-[#E8EAED] bg-white px-4 py-4 sm:px-6">
                  {selectedFile && (
                    <div className="mb-2 flex items-center justify-between rounded-md bg-[#F0F4F9] px-3 py-2 text-xs text-slate-600">
                      <span className="truncate">{selectedFile.name}</span>
                      <button type="button" onClick={() => setSelectedFile(null)}>Remove</button>
                    </div>
                  )}
                  {uploading && <p className="mb-2 text-xs text-blue-600">Uploading attachment... {uploadProgress}%</p>}
                  <div className="flex items-end gap-2 rounded-full border border-[#E4E6EB] bg-[#F0F2F5] px-2 py-1.5 focus-within:border-[#B8D8F5]">
                    <label className="flex cursor-pointer items-center justify-center rounded-md px-3 py-2 text-lg text-slate-500 hover:bg-slate-50" title="Attach file">
                      +
                      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(event) => setSelectedFile(event.target.files?.[0] || null)} />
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
                            payload: { sender_id: userId, typing: Boolean(value.trim()), display_name: typingDisplayName },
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
                      placeholder="Write a reply..."
                      className="max-h-28 min-h-10 min-w-0 flex-1 resize-y bg-transparent px-2 py-2.5 text-sm text-slate-700 outline-none placeholder:text-slate-500"
                    />
                    <button type="submit" disabled={(!draft.trim() && !selectedFile) || sending || uploading}
                      className="rounded-full bg-[#1686D9] px-5 py-3 text-xs font-bold text-white hover:bg-[#0866C2] disabled:cursor-not-allowed disabled:opacity-40">
                      {sending ? "Sending..." : "Send"}
                    </button>
                  </div>
                  <p className="mt-2 text-center text-[10px] text-slate-400">Press Enter to send · Shift + Enter for a new line</p>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <div className="mb-1 flex h-20 w-20 items-center justify-center rounded-2xl bg-[#EAF4EF] text-[#176B52]"><MessagesSquare size={40} strokeWidth={2.1} aria-hidden="true" /></div>
                <h2 className="mt-4 text-base font-bold text-[#34465C]">Select a conversation</h2>
                <p className="mt-2 max-w-xs text-xs leading-5 text-slate-400">Choose a customer from the inbox to view the conversation.</p>
              </div>
            )}
          </section>

          {/* PROFILE / ORDER DETAILS */}
          <aside className={`${mode === "admin" ? "hidden" : "hidden xl:flex"} min-w-0 border-l border-[#E3E8EF] bg-white xl:flex-col`}>
            <div className="grid grid-cols-2 border-b border-[#E6EAF0] text-center text-xs font-semibold">
              <button type="button" onClick={() => setDetailsTab("profile")} aria-pressed={detailsTab === "profile"} className={`border-b-2 py-4 transition ${detailsTab === "profile" ? "border-[#4384D5] text-[#326FAF]" : "border-transparent text-slate-400 hover:text-slate-600"}`}>Profile</button>
              <button type="button" onClick={() => setDetailsTab("order")} aria-pressed={detailsTab === "order"} className={`border-b-2 py-4 transition ${detailsTab === "order" ? "border-[#4384D5] text-[#326FAF]" : "border-transparent text-slate-400 hover:text-slate-600"}`}>Order</button>
            </div>

            {selected ? (
              <div className="flex-1 overflow-y-auto p-4">
                {detailsTab === "profile" ? (
                <>
                <div className="border-b border-[#E9EDF2] pb-5 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[#E7EDF5] text-xl font-bold text-[#53677F]">
                    {selected.buyer?.avatar
                      ? <img src={selected.buyer.avatar} alt="" className="h-full w-full object-cover" />
                      : (selected.buyer?.name || "C").charAt(0).toUpperCase()}
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-[#29394D]">
                    {selected.buyer?.name || (mode === "buyer" ? "Seller" : "Customer")}
                  </h3>
                  <p className="mt-1 text-[10px] text-slate-400">Marketplace contact</p>
                </div>

                <div className="border-b border-[#E9EDF2] py-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#34465C]">Information</h4>
                    <span className="text-[10px] text-[#4384D5]">Contact</span>
                  </div>
                  <p className="break-all text-[11px] leading-6 text-slate-500">
                    ✉ {selected.buyer?.email || "Email not available"}
                  </p>
                  <p className="text-[11px] leading-6 text-slate-500">
                    ☎ {selected.buyer?.phone || "Phone not available"}
                  </p>
                </div>

                <div className="border-b border-[#E9EDF2] py-4">
                  <h4 className="mb-3 text-xs font-bold text-[#34465C]">Product enquiry</h4>
                  {selected.product?.image && (
                    <img src={selected.product.image} alt={selected.product.name || "Product"} className="h-32 w-full rounded-md bg-[#F2F5F8] object-contain" />
                  )}
                  <p className="mt-3 text-xs font-semibold text-[#34465C]">
                    {selected.product?.name || `Product #${selected.product_id}`}
                  </p>
                  {selected.product?.price != null && (
                    <p className="mt-2 text-sm font-bold text-[#24744F]">
                      TZS {Number(selected.product.price).toLocaleString("en-TZ")}
                    </p>
                  )}
                  <a href={`/product/${selected.product_id}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-[11px] font-semibold text-[#3979C8] hover:underline">
                    View product →
                  </a>
                </div>

                <div className="py-4">
                  <h4 className="text-xs font-bold text-[#34465C]">Conversation</h4>
                  <p className="mt-2 text-[11px] text-slate-500">{messages.length} messages</p>
                  <p className="mt-1 text-[10px] text-slate-400">Started {new Date(selected.last_message_at).toLocaleDateString()}</p>
                </div>
                </>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-[#29394D]">Order details</h3>
                      <p className="mt-1 text-[11px] leading-5 text-slate-500">Product connected to this conversation.</p>
                    </div>
                    <div className="rounded-lg border border-[#E5EAF0] p-3">
                      {selected.product?.image && <img src={selected.product.image} alt={selected.product.name || "Product"} className="h-36 w-full rounded-md bg-[#F2F5F8] object-contain" />}
                      <p className="mt-3 text-xs font-semibold text-[#34465C]">{selected.product?.name || `Product #${selected.product_id}`}</p>
                      {selected.product?.price != null && <p className="mt-2 text-sm font-bold text-[#24744F]">TZS {Number(selected.product.price).toLocaleString("en-TZ")}</p>}
                      <p className="mt-2 text-[10px] text-slate-400">Product ID: {selected.product_id}</p>
                      <a href={`/product/${selected.product_id}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-[11px] font-semibold text-[#3979C8] hover:underline">View product →</a>
                    </div>
                    <div className="rounded-lg border border-dashed border-[#D8E0E9] bg-[#F8FAFC] p-3">
                      <p className="text-xs font-semibold text-[#34465C]">No linked order</p>
                      <p className="mt-1 text-[11px] leading-5 text-slate-500">This conversation does not currently contain an order record. Order status and payment details will appear here when an order is linked.</p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="p-5 text-xs leading-5 text-slate-400">Select a conversation to view profile and product details.</p>
            )}
          </aside>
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
