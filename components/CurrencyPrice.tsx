"use client";

import { formatCurrency } from "@/lib/currency";
import { useCurrencyRate } from "@/lib/hooks/useCurrencyRate";
import { useSelectedCurrency } from "@/lib/hooks/useSelectedCurrency";

export default function CurrencyPrice({
  amount,
  className,
}: {
  amount: number;
  className?: string;
}) {
  const currency = useSelectedCurrency();
  const rate = useCurrencyRate();

  return (
    <span className={className}>
      {formatCurrency(Number(amount || 0), currency, rate)}
    </span>
  );
}
