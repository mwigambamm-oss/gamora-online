"use client";

import { useEffect, useState } from "react";
import type { Currency } from "@/lib/currency";

const STORAGE_KEY = "gamora_currency";

export function useSelectedCurrency() {
  const [currency, setCurrency] = useState<Currency>("TZS");

  useEffect(() => {
    const readCurrency = () => {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "TZS" || saved === "USD") {
        setCurrency(saved);
      }
    };

    const handleCurrencyChange = (event: Event) => {
      const selected = (event as CustomEvent<Currency>).detail;

      if (selected === "TZS" || selected === "USD") {
        setCurrency(selected);
      } else {
        readCurrency();
      }
    };

    readCurrency();

    window.addEventListener("gamoraCurrencyChanged", handleCurrencyChange);
    window.addEventListener("storage", readCurrency);

    return () => {
      window.removeEventListener("gamoraCurrencyChanged", handleCurrencyChange);
      window.removeEventListener("storage", readCurrency);
    };
  }, []);

  return currency;
}
