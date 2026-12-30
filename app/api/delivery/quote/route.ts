import { NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { createDeliveryQuote } from "@/lib/delivery/quote";

export async function POST(request: Request) {
  const rate = await enforceRateLimit(
    request,
    "delivery-quote",
    30,
    900
  );

  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many delivery quote requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfter),
        },
      }
    );
  }

  try {
    const body = await request.json();

    const latitude = Number(body?.latitude);
    const longitude = Number(body?.longitude);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return NextResponse.json(
        { error: "Valid delivery coordinates are required." },
        { status: 400 }
      );
    }

    const quote = await createDeliveryQuote(
      latitude,
      longitude
    );

    return NextResponse.json(quote, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("DELIVERY QUOTE ERROR:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to calculate delivery quote.",
      },
      { status: 503 }
    );
  }
}
