"use client";

import { useCallback, useEffect, useState } from "react";

type BillingData = {
  submissions: any[];
  payment_methods: any[];
  plans: any[];
  prices: any[];
};

const money = (value: unknown) =>
  `TZS ${Number(value || 0).toLocaleString("en-TZ")}`;

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-teal-600";

export default function SellerBillingManagementModule() {
  const [tab, setTab] = useState("submissions");
  const [data, setData] = useState<BillingData>({
    submissions: [],
    payment_methods: [],
    plans: [],
    prices: [],
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [methodForms, setMethodForms] = useState<Record<string, any>>({});
  const [planForms, setPlanForms] = useState<Record<number, any>>({});
  const [priceForms, setPriceForms] = useState<Record<number, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin-new/seller-billing", {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to load billing data.");
      setData({
        submissions: result.submissions || [],
        payment_methods: result.payment_methods || [],
        plans: result.plans || [],
        prices: result.prices || [],
      });
      setMethodForms(
        Object.fromEntries(
          (result.payment_methods || []).map((item: any) => [
            item.provider,
            {
              account_name: item.account_name || "",
              account_number: item.account_number || "",
              instructions: item.instructions || "",
              is_active: item.is_active === true,
            },
          ])
        )
      );
      setPlanForms(
        Object.fromEntries(
          (result.plans || []).map((item: any) => [
            item.id,
            {
              product_limit: item.product_limit ?? "",
              commission_rate: String(item.commission_rate ?? 0),
            },
          ])
        )
      );
      setPriceForms(
        Object.fromEntries(
          (result.prices || []).map((item: any) => [item.id, String(item.price ?? 0)])
        )
      );
    } catch (err: any) {
      setError(err.message || "Unable to load billing data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function update(action: string, payload: Record<string, any>, key = action) {
    setBusy(key);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/admin-new/seller-billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Action failed.");
      setMessage(result.message || "Changes saved successfully.");
      await loadData();
    } catch (err: any) {
      setError(err.message || "Unable to save changes.");
    } finally {
      setBusy("");
    }
  }

  const pending = data.submissions.filter(
    (item) => ["pending", "receipt_requested"].includes(item.status)
  ).length;

  const tabs = [
    { id: "submissions", label: "Payment Submissions", count: pending },
    { id: "methods", label: "Payment Methods" },
    { id: "plans", label: "Plans & Prices" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-teal-700">
            GAMORA ONLINE · SELLER CENTER
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Seller Billing</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage seller subscriptions, payment verification and package pricing.
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          ["Awaiting Review", pending],
          ["Verified Payments", data.submissions.filter((x) => x.status === "verified").length],
          ["Active Payment Methods", data.payment_methods.filter((x) => x.is_active).length],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      {(message || error) && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-sm ${
            error
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {error || message}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-slate-200">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-t-lg px-4 py-3 text-sm font-semibold ${
              tab === item.id
                ? "border-b-2 border-teal-700 bg-teal-50 text-teal-800"
                : "text-slate-500 hover:bg-slate-50"
            }`}
          >
            {item.label}
            {item.count ? (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                {item.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          Loading billing records...
        </div>
      ) : tab === "submissions" ? (
        <div className="space-y-3">
          {data.submissions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
              No seller payment submissions yet.
            </div>
          ) : (
            data.submissions.map((item) => {
              const locked = !["pending", "receipt_requested"].includes(item.status);
              return (
                <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-slate-900">
                        {item.seller?.shop_name || "Seller"} · {item.plan_name}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.seller?.owner_name || "—"} · {item.seller?.phone || "No phone"} · {item.seller?.email || ""}
                      </p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                      item.status === "verified" ? "bg-emerald-100 text-emerald-800" :
                      item.status === "rejected" ? "bg-red-100 text-red-700" :
                      item.status === "receipt_requested" ? "bg-amber-100 text-amber-800" :
                      "bg-blue-100 text-blue-800"
                    }`}>
                      {String(item.status || "pending").replaceAll("_", " ").toUpperCase()}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                    <div><p className="text-xs text-slate-500">Amount</p><p className="font-bold">{money(item.amount)}</p></div>
                    <div><p className="text-xs text-slate-500">Payment</p><p className="font-semibold">{item.payment_method}</p></div>
                    <div><p className="text-xs text-slate-500">Billing</p><p>{item.billing_type} · {item.duration_months} month(s)</p></div>
                    <div><p className="text-xs text-slate-500">Paid on</p><p>{item.paid_at ? new Date(item.paid_at).toLocaleDateString() : "—"}</p></div>
                  </div>

                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                    <span className="text-slate-500">Transaction reference: </span>
                    <strong className="break-all text-slate-900">{item.transaction_reference}</strong>
                    {item.payer_name ? <span className="ml-3 text-slate-600">Payer: {item.payer_name}</span> : null}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {item.receipt_url ? (
                      <a
                        href={item.receipt_url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-teal-200 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50"
                      >
                        View Receipt ↗
                      </a>
                    ) : (
                      <span className="text-xs text-red-600">Receipt link unavailable</span>
                    )}
                    <span className="text-xs text-slate-400">
                      Submitted {item.created_at ? new Date(item.created_at).toLocaleString() : ""}
                    </span>
                  </div>

                  {item.admin_notes ? (
                    <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                      Admin notes: {item.admin_notes}
                    </p>
                  ) : null}

                  {!locked && (
                    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                      <textarea
                        value={notes[item.id] ?? item.admin_notes ?? ""}
                        onChange={(e) => setNotes((old) => ({ ...old, [item.id]: e.target.value }))}
                        rows={2}
                        placeholder="Admin notes (optional)"
                        className={inputClass}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          disabled={!!busy}
                          onClick={() => {
                            if (window.confirm("Verify this payment and activate the seller subscription?")) {
                              update("verify", { submission_id: item.id, notes: notes[item.id] || "" }, `verify-${item.id}`);
                            }
                          }}
                          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {busy === `verify-${item.id}` ? "Verifying..." : "Verify & Activate"}
                        </button>
                        <button
                          disabled={!!busy}
                          onClick={() => {
                            if (window.confirm("Reject this payment submission?")) {
                              update("reject", { submission_id: item.id, notes: notes[item.id] || "" }, `reject-${item.id}`);
                            }
                          }}
                          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          Reject
                        </button>
                        <button
                          disabled={!!busy}
                          onClick={() => update("receipt_requested", {
                            submission_id: item.id,
                            notes: notes[item.id] || "Please upload a clearer payment receipt.",
                          }, `receipt-${item.id}`)}
                          className="rounded-lg border border-amber-300 px-4 py-2 text-sm font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                        >
                          Request New Receipt
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      ) : tab === "methods" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {data.payment_methods.map((method) => {
            const form = methodForms[method.provider] || {};
            return (
              <section key={method.provider} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-slate-900">{method.provider}</h3>
                  <span className={`rounded-full px-2 py-1 text-xs font-bold ${
                    form.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"
                  }`}>
                    {form.is_active ? "ACTIVE" : "INACTIVE"}
                  </span>
                </div>
                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-semibold text-slate-600">
                    Account / Business Name
                    <input className={inputClass + " mt-1"} value={form.account_name || ""} onChange={(e) => setMethodForms((old) => ({ ...old, [method.provider]: { ...old[method.provider], account_name: e.target.value } }))} />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Account / Phone Number
                    <input className={inputClass + " mt-1"} value={form.account_number || ""} onChange={(e) => setMethodForms((old) => ({ ...old, [method.provider]: { ...old[method.provider], account_number: e.target.value } }))} />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Seller Payment Instructions
                    <textarea rows={3} className={inputClass + " mt-1"} value={form.instructions || ""} onChange={(e) => setMethodForms((old) => ({ ...old, [method.provider]: { ...old[method.provider], instructions: e.target.value } }))} />
                  </label>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input type="checkbox" checked={!!form.is_active} onChange={(e) => setMethodForms((old) => ({ ...old, [method.provider]: { ...old[method.provider], is_active: e.target.checked } }))} />
                    Allow sellers to use this method
                  </label>
                  <button
                    disabled={!!busy}
                    onClick={() => update("update_method", { provider: method.provider, ...form }, `method-${method.provider}`)}
                    className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {busy === `method-${method.provider}` ? "Saving..." : "Save Payment Method"}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          {data.plans.map((plan) => {
            const form = planForms[plan.id] || {};
            const planPrices = data.prices.filter((price) => price.plan_id === plan.id);
            return (
              <section key={plan.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                    <p className="text-xs text-slate-500">{plan.description || plan.slug}</p>
                  </div>
                  <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold uppercase text-teal-800">
                    {plan.slug}
                  </span>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <label className="text-xs font-semibold text-slate-600">
                    Product Limit (blank = unlimited)
                    <input
                      className={inputClass + " mt-1"}
                      type="number"
                      min="0"
                      value={form.product_limit ?? ""}
                      onChange={(e) => setPlanForms((old) => ({ ...old, [plan.id]: { ...old[plan.id], product_limit: e.target.value } }))}
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Commission Rate (%)
                    <input
                      className={inputClass + " mt-1"}
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.commission_rate ?? ""}
                      onChange={(e) => setPlanForms((old) => ({ ...old, [plan.id]: { ...old[plan.id], commission_rate: e.target.value } }))}
                    />
                  </label>
                  <div className="flex items-end">
                    <button
                      disabled={!!busy}
                      onClick={() => update("update_plan", {
                        plan_id: plan.id,
                        product_limit: form.product_limit === "" ? null : Number(form.product_limit),
                        commission_rate: Number(form.commission_rate),
                      }, `plan-${plan.id}`)}
                      className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {busy === `plan-${plan.id}` ? "Saving..." : "Save Plan Rules"}
                    </button>
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  <h4 className="mb-3 text-sm font-bold text-slate-800">Package Prices</h4>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {planPrices.map((price) => (
                      <div key={price.id} className="rounded-lg border border-slate-200 p-3">
                        <p className="text-xs font-semibold capitalize text-slate-500">
                          {price.billing_type} · {price.duration_months} month(s)
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-xs text-slate-500">TZS</span>
                          <input
                            className={inputClass}
                            type="number"
                            min="0"
                            value={priceForms[price.id] ?? ""}
                            onChange={(e) => setPriceForms((old) => ({ ...old, [price.id]: e.target.value }))}
                          />
                        </div>
                        <button
                          disabled={!!busy}
                          onClick={() => update("update_price", {
                            price_id: price.id,
                            price: Number(priceForms[price.id]),
                          }, `price-${price.id}`)}
                          className="mt-2 w-full rounded-lg border border-teal-200 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                        >
                          {busy === `price-${price.id}` ? "Saving..." : "Save Price"}
                        </button>
                      </div>
                    ))}
                  </div>
                  {planPrices.length === 0 && (
                    <p className="text-sm text-slate-500">No active price options found for this plan.</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
