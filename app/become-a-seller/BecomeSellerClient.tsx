"use client";

import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";

export default function BecomeSellerClient() {
  const { language } = useLanguage();
  const sw = language === "sw";

  const steps = sw
    ? [
        {
          title: "Fungua Akaunti",
          description: "Jisajili Gamora Online au ingia ikiwa tayari una akaunti.",
        },
        {
          title: "Andaa Duka Lako",
          description:
            "Fungua Seller Center na ujaze jina la duka, mawasiliano, eneo na maelezo ya duka.",
        },
        {
          title: "Wasilisha Bidhaa Zako",
          description:
            "Ongeza taarifa za bidhaa zako ili zikaguliwe kupitia Seller Center.",
        },
      ]
    : [
        {
          title: "Create an Account",
          description: "Register on Gamora Online or log in if you already have an account.",
        },
        {
          title: "Set Up Your Store",
          description:
            "Open Seller Center and provide your store name, contact details, location and store description.",
        },
        {
          title: "Submit Your Products",
          description:
            "Add your product information for review through Seller Center.",
        },
      ];

  return (
    <main className="min-h-screen bg-white text-gray-800">
      <section className="bg-[#F0FDF9] px-5 py-20">
        <div className="mx-auto max-w-5xl text-center">
          <p className="font-bold tracking-widest text-[#0F766E]">
            GAMORA ONLINE MARKETPLACE
          </p>

          <h1 className="mt-5 text-4xl font-extrabold leading-tight text-gray-900 sm:text-5xl">
            {sw ? "Kuwa Muuzaji kwenye Gamora Online" : "Become a Seller on Gamora Online"}
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-gray-600">
            {sw
              ? "Kuza biashara yako kwa kuonyesha bidhaa zako kwenye Gamora Online. Wafikie wateja kote Tanzania kupitia soko letu la mtandaoni."
              : "Grow your business by showcasing your products on Gamora Online. Connect with customers across Tanzania through our online marketplace."}
          </p>

          <div className="mt-9 flex flex-wrap justify-center gap-4">
            <Link href="/seller/access?mode=register" className="rounded-lg bg-[#0F766E] px-8 py-4 font-bold text-white hover:bg-[#0D6B63]">
              {sw ? "Fungua Akaunti ya Muuzaji" : "Create Seller Account"}
            </Link>

            <Link href="/seller/access?mode=login" className="rounded-lg border border-[#0F766E] bg-white px-8 py-4 font-bold text-[#0F766E] hover:bg-gray-50">
              {sw ? "Tayari Una Akaunti? Ingia" : "Already Have an Account? Login"}
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-16">
        <h2 className="text-center text-2xl font-bold text-gray-900 sm:text-3xl">
          {sw ? "Anza Kuuza kwa Hatua Tatu" : "Start Selling in Three Steps"}
        </h2>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((step, index) => (
            <article key={step.title} className="rounded-xl border border-gray-200 p-6">
              <p className="text-sm font-bold text-[#0F766E]">
                STEP 0{index + 1}
              </p>
              <h3 className="mt-3 text-lg font-bold">{step.title}</h3>
              <p className="mt-2 leading-7 text-gray-600">{step.description}</p>
            </article>
          ))}
        </div>

        <div className="mt-12 rounded-xl bg-gray-50 p-7 text-center">
          <h2 className="text-2xl font-bold text-gray-900">
            {sw ? "Uko Tayari Kukuza Biashara Yako?" : "Ready to Grow Your Business?"}
          </h2>
          <p className="mx-auto mt-3 max-w-2xl leading-7 text-gray-600">
            {sw
              ? "Jiunge na soko la Gamora Online na uwafikie wateja wengi zaidi kwa bidhaa zako."
              : "Join the Gamora Online marketplace and take the next step in bringing your products to more customers."}
          </p>
          <Link href="/register" className="mt-6 inline-block rounded-lg bg-[#0F766E] px-8 py-3 font-bold text-white hover:bg-[#0D6B63]">
            {sw ? "Anza Sasa" : "Get Started"}
          </Link>
        </div>
      </section>
    </main>
  );
}
