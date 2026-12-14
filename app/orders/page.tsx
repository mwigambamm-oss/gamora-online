"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";

export default function OrdersPage(){
const { language } = useLanguage();
const tr = (en: string, sw: string) => language === "sw" ? sw : en;

return (
<main className="min-h-screen bg-slate-50 p-4">

<div className="mx-auto max-w-5xl">

<h1 className="mb-5 text-xl font-medium text-slate-800">
{tr("My Orders", "Oda Zangu")}
</h1>

<div className="rounded-xl border bg-white p-4 text-center">

<div className="text-4xl">
📦
</div>

<h2 className="mt-3 text-sm font-medium text-slate-700">
{tr("You have no orders yet", "Huna oda bado")}
</h2>

<p className="mt-2 text-xs text-slate-400">
{tr("Products you order will appear here.", "Bidhaa utakazoagiza zitaonekana hapa.")}
</p>

<a
href="/"
className="mt-5 inline-block rounded-lg bg-sky-700 px-5 py-2 text-sm text-white"
>
{tr("Continue Shopping", "Endelea kununua")}
</a>

</div>

</div>

</main>
)

}
