export const revalidate = 86400;

export async function GET() {
  try {
    const response = await fetch(
      "https://open.er-api.com/v6/latest/USD",
      { next: { revalidate: 86400 } }
    );

    if (!response.ok) {
      throw new Error("Exchange rate service unavailable");
    }

    const data = await response.json();
    const rate = Number(data?.rates?.TZS);

    if (data?.result !== "success" || !Number.isFinite(rate) || rate <= 0) {
      throw new Error("Invalid USD/TZS exchange rate");
    }

    return Response.json({
      success: true,
      usdToTzs: rate,
      lastUpdated: data.time_last_update_utc,
      nextUpdate: data.time_next_update_utc,
    });
  } catch {
    return Response.json(
      { success: false, error: "Exchange rate temporarily unavailable" },
      { status: 503 }
    );
  }
}
