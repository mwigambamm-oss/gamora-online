export type Currency = "TZS" | "USD";

export const USD_TO_TZS = 2640;

export function convertFromTZS(
  amountTZS: number,
  currency: Currency,
  usdToTzsRate: number = USD_TO_TZS
): number {
  const amount = Number(amountTZS || 0);
  const rate =
    Number.isFinite(usdToTzsRate) && usdToTzsRate > 0
      ? usdToTzsRate
      : USD_TO_TZS;

  return currency === "USD" ? amount / rate : amount;
}

export function formatCurrency(
  amountTZS: number,
  currency: Currency,
  usdToTzsRate: number = USD_TO_TZS
): string {
  const amount = convertFromTZS(amountTZS, currency, usdToTzsRate);

  if (currency === "USD") {
    return `USD ${amount.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  return `TZS ${Math.round(amount).toLocaleString("en-US")}`;
}
