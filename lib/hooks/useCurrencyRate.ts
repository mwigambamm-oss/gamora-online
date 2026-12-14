"use client";

import { useEffect, useState } from "react";

const FALLBACK_RATE = 2640;
const STORAGE_KEY = "gamora_usd_tzs_rate";

export function useCurrencyRate() {
  const [rate, setRate] = useState(FALLBACK_RATE);

  useEffect(() => {
    let cancelled = false;

    const savedRate = Number(localStorage.getItem(STORAGE_KEY));

    if (Number.isFinite(savedRate) && savedRate > 0) {
      setRate(savedRate);
    }

    async function updateRate() {
      try {
        const response = await fetch("/api/currency");
        if (!response.ok) throw new Error("Rate request failed");

        const data = await response.json();
        const newRate = Number(data.usdToTzs);

        if (
          !cancelled &&
          data.success &&
          Number.isFinite(newRate) &&
          newRate > 0
        ) {
          localStorage.setItem(STORAGE_KEY, String(newRate));
          setRate(newRate);
        }
      } catch (error) {
        console.warn("Using saved USD/TZS exchange rate:", error);
      }
    }

    updateRate();

    return () => {
      cancelled = true;
    };
  }, []);

  return rate;
}
