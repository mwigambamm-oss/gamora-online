"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";

type BillingData = {
  plans: any[];
  prices: any[];
  payment_methods: any[];
  submissions: any[];
  subscription: any;
};

const inputClass =
  "mt-1 w-full rounded-xl border border-[#DCE8E0] bg-[#FBFDFC] px-4 py-3 shadow-sm transition focus:ring-4 focus:ring-emerald-100 text-sm text-gray-800 outline-none focus:border-teal-600";

export default function SellerBillingPanel({ sw }: { sw: boolean }) {
  const [data, setData] = useState<BillingData>({
    plans: [],
    prices: [],
    payment_methods: [],
    submissions: [],
    subscription: null,
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState("");
  const [selectedPrice, setSelectedPrice] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [payerName, setPayerName] = useState("");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [receipt, setReceipt] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/seller/billing", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to load billing details.");

      setData({
        plans: result.plans || [],
        prices: result.prices || [],
        payment_methods: result.payment_methods || [],
        submissions: result.submissions || [],
        subscription: result.subscription || null,
      });
    } catch (err: any) {
      setError(err.message || "Unable to load billing information.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const availablePrices = useMemo(
    () => data.prices.filter((price) => String(price.plan_id) === selectedPlan),
    [data.prices, selectedPlan]
  );

  const chosenPrice = data.prices.find(
    (price) => String(price.id) === selectedPrice
  );

  const chosenPlan = data.plans.find(
    (plan) => String(plan.id) === selectedPlan
  );

  function choosePlan(planId: string) {
    setSelectedPlan(planId);
    setSelectedPrice("");
    setMessage("");
    setError("");
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");

    if (!chosenPrice || !chosenPlan) {
      setError(sw ? "Chagua kifurushi kwanza." : "Select a subscription package.");
      return;
    }

    if (!paymentMethod || !payerName.trim() || !reference.trim() || !receipt) {
      setError(sw
        ? "Jaza taarifa zote na uweke risiti."
        : "Complete all payment details and attach your receipt.");
      return;
    }

    if (receipt.size > 5 * 1024 * 1024) {
      setError(sw ? "Risiti isizidi MB 5." : "Receipt must not exceed 5 MB.");
      return;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];

    if (!allowedTypes.includes(receipt.type)) {
      setError(sw
        ? "Weka risiti ya JPG, PNG, WebP au PDF."
        : "Use a JPG, PNG, WebP or PDF receipt.");
      return;
    }

    setSubmitting(true);
    let uploadedPath = "";

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        throw new Error(sw ? "Ingia tena kwenye akaunti yako." : "Please log in again.");
      }

      const extension = receipt.name.split(".").pop()?.toLowerCase() || "file";
      uploadedPath = `${authData.user.id}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("seller-payment-receipts")
        .upload(uploadedPath, receipt, {
          contentType: receipt.type,
          upsert: false,
        });

      if (uploadError) throw new Error(uploadError.message);

      const response = await fetch("/api/seller/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_price_id: Number(selectedPrice),
          payment_method: paymentMethod,
          payer_name: payerName.trim(),
          transaction_reference: reference.trim(),
          paid_at: paidAt,
          receipt_path: uploadedPath,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        await supabase.storage.from("seller-payment-receipts").remove([uploadedPath]);
        uploadedPath = "";
        throw new Error(result.error || "Unable to submit payment.");
      }

      setMessage(
        sw
          ? "Malipo yamewasilishwa. Yanasubiri kuhakikiwa na Gamora Online."
          : "Payment submitted successfully. It is now awaiting Gamora Online verification."
      );

      setPayerName("");
      setReference("");
      setReceipt(null);
      setSelectedPrice("");
      await loadData();
    } catch (err: any) {
      setError(err.message || "Payment submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const statusLabel = (status: string) => {
    const labels: Record<string, { en: string; sw: string }> = {
      pending: { en: "Awaiting Review", sw: "Inasubiri uhakiki" },
      receipt_requested: { en: "New Receipt Required", sw: "Risiti mpya inahitajika" },
      verified: { en: "Verified", sw: "Imethibitishwa" },
      rejected: { en: "Rejected", sw: "Imekataliwa" },
    };
    return labels[status]?.[sw ? "sw" : "en"] || status;
  };

  const money = (amount: number, currency = "TZS") =>
    `${currency} ${Number(amount || 0).toLocaleString("en-TZ")}`;

  if (loading) {
    return (
      <div className="mt-6 rounded-2xl border border-[#E1ECE4] bg-gradient-to-br from-[#F1F8F3] to-white p-7 text-center text-sm text-[#60766B]">
        {sw ? "Inapakia taarifa za malipo..." : "Loading billing information..."}
      </div>
    );
  }

  return (
    <div className="mt-9 space-y-7 border-t border-[#DFEBE3] pt-8">
      <div>
        <h3 className="text-xl font-extrabold tracking-tight text-[#103D2D] sm:text-2xl">
          {sw ? "Boresha au Huisha Mpango" : "Upgrade or Renew Your Plan"}
        </h3>
        <p className="mt-1 text-sm text-gray-500">
          {sw
            ? "Chagua kifurushi kinachofaa biashara yako na wasilisha uthibitisho wa malipo."
            : "Choose a package that suits your business and submit your payment receipt."}
        </p>
      </div>

      {(error || message) && (
        <div
          role="status"
          className={`rounded-xl border p-4 text-sm shadow-sm ${
            error
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {error || message}
        </div>
      )}

      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-emerald-700">
              GAMORA ONLINE · SELLER MEMBERSHIP
            </p>
            <h4 className="mt-2 text-2xl font-extrabold tracking-tight text-[#142B22] sm:text-3xl">
              {sw ? "Chagua mpango unaokua na biashara yako" : "Plans built for your next stage of growth"}
            </h4>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#718078]">
              {sw
                ? "Linganisha vifurushi, gharama na kamisheni kabla ya kuchagua."
                : "Compare product capacity, pricing and commission to find the right fit for your store."}
            </p>
          </div>
          <span className="rounded-full border border-[#DCE9E1] bg-white px-4 py-2 text-xs font-semibold text-[#52665B]">
            {sw ? "Mipango 4 inapatikana" : "4 plans available"}
          </span>
        </div>

        <div className="grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {data.plans.map((plan) => {
            const selected = selectedPlan === String(plan.id);
            const prices = data.prices.filter((price) => price.plan_id === plan.id);
            const planKey = String(plan.slug || plan.name || "").toLowerCase();
            const isBusiness = planKey.includes("business");
            const isPremium = planKey.includes("premium");
            const isFree = planKey.includes("free");
            const startingPrice = prices.length > 0
              ? (prices.some((price) => price.billing_type === "monthly")
                  ? Number(prices.find((price) => price.billing_type === "monthly")?.price)
                  : Math.min(...prices.map((price) => Number(price.price))))
              : (isFree ? 0 : null);

            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => choosePlan(String(plan.id))}
                aria-pressed={selected}
                className={`group relative flex min-h-[310px] flex-col overflow-hidden rounded-[1.35rem] border p-6 text-left transition-all duration-300 hover:-translate-y-1.5 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 ${
                  isPremium
                    ? "border-[#183E30] bg-[#142F25] text-white shadow-[0_18px_45px_rgba(16,48,35,0.20)] hover:bg-[#193B2E]"
                    : isBusiness
                      ? "border-[#16845B] bg-white text-[#172D23] shadow-[0_15px_40px_rgba(20,100,67,0.11)] ring-1 ring-[#16845B]/20"
                      : "border-[#E5EBE7] bg-white text-[#172D23] shadow-[0_8px_28px_rgba(22,45,33,0.045)] hover:border-[#A8C8B5] hover:shadow-[0_18px_38px_rgba(22,65,43,0.10)]"
                } ${selected ? "ring-2 ring-emerald-500 ring-offset-2" : ""}`}
              >
                {isBusiness && (
                  <span className="absolute right-0 top-0 rounded-bl-xl bg-[#167A53] px-3 py-2 text-[9px] font-extrabold tracking-[0.13em] text-white">
                    MOST POPULAR
                  </span>
                )}

                {isPremium && (
                  <div className="absolute -right-12 top-7 rotate-45 bg-[#C6A96B] px-12 py-1 text-[9px] font-extrabold tracking-[0.15em] text-[#172D23]">
                    PREMIUM
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-bold uppercase tracking-[0.18em] ${
                    isPremium ? "text-emerald-300" : isBusiness ? "text-emerald-700" : "text-[#829087]"
                  }`}>
                    {isFree ? "ENTRY" : isBusiness ? "GROWTH" : isPremium ? "ELITE" : "ESSENTIALS"}
                  </span>
                  {selected && (
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                      isPremium ? "bg-white text-[#173D2D]" : "bg-[#E4F3E9] text-[#167A53]"
                    }`}>✓</span>
                  )}
                </div>

                <h5 className={`mt-5 text-2xl font-extrabold tracking-tight ${
                  isPremium ? "text-white" : "text-[#172D23]"
                }`}>
                  {plan.name}
                </h5>

                <div className="mt-5">
                  <p className={`text-[10px] font-bold uppercase tracking-[0.16em] ${
                    isPremium ? "text-emerald-200/70" : "text-[#89968E]"
                  }`}>
                    {sw ? "Bei ya kuanzia" : "Starting price"}
                  </p>
                  <p className={`mt-1 whitespace-nowrap text-[1.7rem] font-extrabold tracking-tight ${
                    isPremium ? "text-white" : "text-[#173D2D]"
                  }`}>
                    {startingPrice !== null ? money(startingPrice) : (sw ? "Wasiliana nasi" : "Contact us")}
                  </p>
                </div>

                <div className={`mt-5 border-t pt-5 ${
                  isPremium ? "border-white/15" : "border-[#EDF1EE]"
                }`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs ${
                      isPremium ? "text-white/65" : "text-[#7D8982]"
                    }`}>
                      {sw ? "Uwezo wa bidhaa" : "Product capacity"}
                    </span>
                    <strong className={`text-sm ${
                      isPremium ? "text-white" : "text-[#263D31]"
                    }`}>
                      {plan.product_limit == null
                        ? (sw ? "Bila kikomo" : "Unlimited")
                        : `${Number(plan.product_limit).toLocaleString()} ${sw ? "bidhaa" : "products"}`}
                    </strong>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className={`text-xs ${
                      isPremium ? "text-white/65" : "text-[#7D8982]"
                    }`}>
                      {sw ? "Kamisheni" : "Commission"}
                    </span>
                    <strong className={`text-lg font-extrabold ${
                      isPremium ? "text-[#D7C18E]" : "text-[#16845B]"
                    }`}>
                      {Number(plan.commission_rate)}%
                    </strong>
                  </div>
                </div>

                <div className={`mt-auto flex items-center justify-between pt-6 text-xs font-bold ${
                  isPremium ? "text-[#D7C18E]" : "text-[#167A53]"
                }`}>
                  <span>
                    {selected
                      ? (sw ? "Mpango umechaguliwa" : "Currently selected")
                      : (sw ? "Chagua mpango" : "Select this plan")}
                  </span>
                  <span className="text-base transition-transform duration-200 group-hover:translate-x-1">→</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {chosenPlan && (
        <div className="overflow-hidden rounded-2xl border border-[#E1ECE5] bg-gradient-to-br from-white to-[#F7FAF8] p-6 shadow-[0_12px_35px_rgba(15,55,38,0.06)]">
          <h4 className="font-bold text-gray-900">
            {sw ? `Chagua muda wa ${chosenPlan.name}` : `Choose ${chosenPlan.name} billing period`}
          </h4>

          {chosenPlan.slug === "free" ? (
            <p className="mt-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">
              {sw
                ? "Free Plan hutolewa moja kwa moja bila malipo. Wasiliana na Gamora Online ikiwa unahitaji kubadilishiwa mpango."
                : "The Free Plan is assigned automatically at no cost. Contact Gamora Online if you need assistance."}
            </p>
          ) : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {availablePrices.map((price) => (
                  <button
                    key={price.id}
                    type="button"
                    onClick={() => setSelectedPrice(String(price.id))}
                    className={`rounded-xl border p-4 text-left transition duration-200 ${
                      selectedPrice === String(price.id)
                        ? "border-[#11734D] bg-gradient-to-br from-[#EAF6EE] to-white shadow-md ring-1 ring-emerald-100"
                        : "border-[#E2EBE5] bg-white hover:border-emerald-300 hover:shadow-md"
                    }`}
                  >
                    <p className="text-xs font-semibold capitalize text-gray-500">
                      {price.billing_type === "monthly"
                        ? (sw ? "Malipo ya mwezi" : "Monthly subscription")
                        : (sw ? "Kifurushi cha muda" : "Package payment")}
                    </p>
                    <p className="mt-1 font-bold text-gray-900">
                      {price.duration_months} {sw ? "mwezi" : "month(s)"}
                    </p>
                    <p className="mt-1 text-sm font-bold text-teal-800">
                      {money(price.price, price.currency)}
                    </p>
                  </button>
                ))}
              </div>

              {selectedPrice && (
                <form onSubmit={submitPayment} className="mt-6 space-y-5 rounded-2xl border-t border-[#E5EEE8] bg-[#F8FBF9] p-5 pt-6">
                  <h4 className="font-bold text-gray-900">
                    {sw ? "Taarifa za Malipo" : "Payment Details"}
                  </h4>

                  <div className="rounded-2xl border border-emerald-100 bg-gradient-to-r from-[#E7F5EC] to-[#F3FAF5] p-5">
                    <p className="text-xs text-teal-800">
                      {sw ? "Kiasi cha kulipa" : "Amount to pay"}
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-teal-900">
                      {money(chosenPrice?.price, chosenPrice?.currency)}
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm font-semibold text-gray-700">
                      {sw ? "Njia ya Malipo" : "Payment Method"}
                      <select
                        required
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">{sw ? "Chagua njia" : "Select payment method"}</option>
                        {data.payment_methods.map((method) => (
                          <option key={method.id} value={method.provider}>
                            {method.provider}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-sm font-semibold text-gray-700">
                      {sw ? "Jina la Aliyelipa" : "Payer Name"}
                      <input
                        required
                        value={payerName}
                        onChange={(e) => setPayerName(e.target.value)}
                        className={inputClass}
                        maxLength={150}
                        placeholder={sw ? "Jina kamili" : "Full name"}
                      />
                    </label>

                    <label className="text-sm font-semibold text-gray-700">
                      {sw ? "Namba ya Muamala" : "Transaction Reference"}
                      <input
                        required
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        className={inputClass}
                        maxLength={120}
                        placeholder={sw ? "Namba ya uthibitisho" : "Payment reference"}
                      />
                    </label>

                    <label className="text-sm font-semibold text-gray-700">
                      {sw ? "Tarehe ya Malipo" : "Payment Date"}
                      <input
                        required
                        type="date"
                        value={paidAt}
                        onChange={(e) => setPaidAt(e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  </div>

                  {paymentMethod && (
                    <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-[#EAF6EE] to-white p-5 shadow-sm">
                      <p className="text-sm font-bold text-teal-900">
                        {sw ? "Taarifa za kulipia" : "Payment Instructions"}
                      </p>
                      {data.payment_methods
                        .filter((method) => method.provider === paymentMethod)
                        .map((method) => (
                          <div key={method.id} className="mt-2 text-sm text-teal-900">
                            <p><strong>{method.account_name}</strong></p>
                            <p className="text-lg font-extrabold">{method.account_number}</p>
                            {method.instructions && (
                              <p className="mt-2 whitespace-pre-line">{method.instructions}</p>
                            )}
                          </div>
                        ))}
                    </div>
                  )}

                  <label className="block text-sm font-semibold text-gray-700">
                    {sw ? "Pakia Risiti ya Malipo" : "Upload Payment Receipt"}
                    <input
                      required
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => setReceipt(e.target.files?.[0] || null)}
                      className="mt-2 block w-full rounded-xl border border-[#DCE8E0] bg-white p-3.5 text-sm shadow-sm outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100"
                    />
                    <span className="mt-1 block text-xs font-normal text-gray-500">
                      {sw ? "JPG, PNG, WebP au PDF. Kiwango cha juu MB 5." : "JPG, PNG, WebP or PDF. Maximum 5 MB."}
                    </span>
                  </label>

                  {receipt && (
                    <p className="text-xs text-gray-500">
                      {receipt.name} · {(receipt.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-gradient-to-r from-[#0A382B] to-[#117453] px-7 py-3.5 text-sm font-extrabold text-white shadow-[0_9px_22px_rgba(10,75,52,0.20)] transition hover:-translate-y-0.5 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                  >
                    {submitting
                      ? (sw ? "Inawasilisha..." : "Submitting...")
                      : (sw ? "Wasilisha Malipo" : "Submit Payment")}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}

      <div>
        <h4 className="mb-3 font-bold text-gray-900">
          {sw ? "Historia ya Malipo" : "Payment History"}
        </h4>

        {data.submissions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#DCE8E0] bg-[#F7FAF8] p-6 text-center text-sm text-gray-500">
            {sw ? "Bado hujawasilisha malipo." : "You have not submitted any payments yet."}
          </p>
        ) : (
          <div className="space-y-3">
            {data.submissions.map((item) => (
              <article key={item.id} className="rounded-2xl border border-[#E2EBE5] bg-white p-5 shadow-[0_6px_20px_rgba(15,55,38,0.045)] transition hover:shadow-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-gray-900">{item.plan_name}</p>
                    <p className="mt-1 text-xs text-gray-500">
                      {item.payment_method} · {item.duration_months} {sw ? "mwezi" : "month(s)"}
                    </p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                    item.status === "verified" ? "bg-emerald-100 text-emerald-800" :
                    item.status === "rejected" ? "bg-red-100 text-red-700" :
                    "bg-amber-100 text-amber-800"
                  }`}>
                    {statusLabel(item.status)}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
                  <strong>{money(item.amount, item.currency)}</strong>
                  <span className="text-xs text-gray-500">
                    {item.created_at ? new Date(item.created_at).toLocaleDateString() : ""}
                  </span>
                </div>
                {item.admin_notes && (
                  <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                    <strong>{sw ? "Ujumbe wa Admin:" : "Admin note:"}</strong>{" "}
                    {item.admin_notes}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
