"use client";

import { Suspense } from "react";
import ChatWorkspace from "@/components/chat/ChatWorkspace";

export default function MessagesPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#F3F7F5] p-8 text-center text-slate-500">Loading messages...</main>}>
      <ChatWorkspace />
    </Suspense>
  );
}
