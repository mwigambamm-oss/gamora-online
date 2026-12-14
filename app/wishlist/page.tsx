"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";

export default function WishlistPage(){
const { language } = useLanguage();
const tr = (en: string, sw: string) => language === "sw" ? sw : en;

return (
<main className="min-h-screen bg-slate-50 p-4">

<div className="mx-auto max-w-5xl">

<h1 className="mb-5 text-xl font-medium text-slate-800">
{tr("My Wishlist", "Orodha ya Matamanio")}
</h1>

<div className="rounded-xl border bg-white p-4 text-center">

<div className="text-4xl">
♡
</div>

<h2 className="mt-3 text-sm font-medium text-slate-700">
{tr("Your wishlist is empty", "Hakuna bidhaa kwenye matamanio")}
</h2>

<p className="mt-2 text-xs text-slate-400">
{tr("Products you save will appear here.", "Bidhaa utakazopenda zitaonekana hapa.")}
</p>

<a
href="/"
className="mt-5 inline-block rounded-lg bg-sky-700 px-5 py-2 text-sm text-white"
>
{tr("Browse Products", "Angalia bidhaa")}
</a>

</div>

</div>

</main>
)

}
