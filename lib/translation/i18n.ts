import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { translations } from "@/lib/translations";
import { EN_SW_DICTIONARY } from "@/lib/translation/dictionary";

const englishDictionary = Object.fromEntries(
  Object.keys(EN_SW_DICTIONARY).map((key) => [key, key])
);

const resources = {
  en: {
    translation: {
      ...englishDictionary,
      ...translations.en,
    },
  },
  sw: {
    translation: {
      ...EN_SW_DICTIONARY,
      ...translations.sw,
    },
  },
};

if (!i18n.isInitialized) {
  void i18n
    .use(initReactI18next)
    .init({
      resources,
      lng: "en",
      fallbackLng: "en",
      supportedLngs: ["en", "sw"],
      load: "languageOnly",
      defaultNS: "translation",
      interpolation: {
        escapeValue: false,
      },
      react: {
        useSuspense: false,
      },
    });
}

export default i18n;
