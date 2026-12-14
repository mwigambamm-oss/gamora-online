"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import i18n from "@/lib/translation/i18n";

export type Language = "sw" | "en";

type LanguageContextType = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: string) => string;
};

const LanguageContext = createContext<LanguageContextType | undefined>(
  undefined
);

function normalizeLanguage(value?: string): Language {
  return value?.toLowerCase().startsWith("sw") ? "sw" : "en";
}

export function LanguageProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [language, setLanguageState] = useState<Language>("en");

  useEffect(() => {
    const syncLanguage = (value: string) => {
      const nextLanguage = normalizeLanguage(value);
      setLanguageState(nextLanguage);
      document.documentElement.lang = nextLanguage;
    };

    const savedLanguage = localStorage.getItem("gamora_language");
    const initialLanguage: Language =
      savedLanguage === "sw" ? "sw" : "en";

    if (!savedLanguage || savedLanguage !== initialLanguage) {
      localStorage.setItem("gamora_language", initialLanguage);
    }

    syncLanguage(initialLanguage);
    void i18n.changeLanguage(initialLanguage);

    i18n.on("languageChanged", syncLanguage);

    return () => {
      i18n.off("languageChanged", syncLanguage);
    };
  }, []);

  const setLanguage = useCallback((nextLanguage: Language) => {
    void i18n.changeLanguage(nextLanguage);

    localStorage.setItem("gamora_language", nextLanguage);
    document.documentElement.lang = nextLanguage;

    window.dispatchEvent(
      new CustomEvent("gamoraLanguageChanged", {
        detail: nextLanguage,
      })
    );
  }, []);

  const t = useCallback(
    (key: string) => String(i18n.t(key)),
    [language]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      t,
    }),
    [language, setLanguage, t]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);

  if (!context) {
    throw new Error("useLanguage must be used within LanguageProvider");
  }

  return context;
}
