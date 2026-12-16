import { NextResponse } from "next/server";
import { searchCatalog } from "@/lib/telegram/catalog-search";
import { generateCustomerReply } from "@/lib/telegram/ai";
import { timingSafeEqual } from "crypto";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { readLimitedBody } from "@/lib/server/read-limited-body";

type TelegramUpdate = {
  message?: {
    chat?: {
      id?: number;
    };
    text?: string;
  };
};

export async function POST(request: Request) {
  try {
    const configuredSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const suppliedSecret = request.headers.get("x-telegram-bot-api-secret-token");
    if (!configuredSecret) return NextResponse.json({ ok: false, error: "Webhook is not configured." }, { status: 503 });
    const expected = Buffer.from(configuredSecret);
    const supplied = Buffer.from(suppliedSecret || "");
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
    const rate = await enforceRateLimit(request, "telegram-webhook", 60, 60);
    if (!rate.allowed) return NextResponse.json({ ok: false, error: "Rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
    const rawBody = await readLimitedBody(request, 64 * 1024);
    if (rawBody === null) return NextResponse.json({ ok: false, error: "Request is too large." }, { status: 413 });
    const update = JSON.parse(rawBody) as TelegramUpdate;

    const chatId = update.message?.chat?.id;
    const customerMessage = update.message?.text?.trim();

    if (!chatId || !customerMessage) {
      return NextResponse.json({ ok: true });
    }

    const products = await searchCatalog(customerMessage, 8);

    const reply = await generateCustomerReply(
      customerMessage,
      products
    );

    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      console.error("TELEGRAM_BOT_TOKEN is missing");
      return NextResponse.json(
        { ok: false, error: "Telegram bot token is not configured" },
        { status: 500 }
      );
    }

    const telegramResponse = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: reply,
        }),
      }
    );

    if (!telegramResponse.ok) {
      const errorText = await telegramResponse.text();

      console.error(
        "Telegram sendMessage failed:",
        telegramResponse.status,
        errorText
      );

      return NextResponse.json(
        { ok: false, error: "Failed to send Telegram reply" },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
    });
  } catch (error) {
    console.error("Telegram webhook error:", error);

    return NextResponse.json(
      {
        ok: false,
        error: "Telegram webhook processing failed",
      },
      { status: 500 }
    );
  }
}
