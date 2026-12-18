"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";

type SellerOrder = {
  id: number;
  order_id: number;
  status: string;
  subtotal: number;
  created_at: string;
  order: {
    order_number: string;
    customer_name: string | null;
    customer_phone: string | null;
    customer_address: string | null;
    customer_notes: string | null;
    delivery_method: string | null;
    status: string;
  } | null;
  items: {
    id: number;
    product_name: string;
    price: number;
    quantity: number;
    total: number;
    selected_color: string | null;
    selected_size: string | null;
  }[];
};

const nextStatus: Record<string, string> = {
  Pending: "Confirmed",
  Confirmed: "Processing",
  Processing: "Ready for Delivery",
};

export default function SellerOrdersPanel({ compact = false }: { compact?: boolean }) {
  const { language } = useLanguage();
  const sw = language === "sw";

  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState<number | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/seller/orders", {
        cache: "no-store",
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to load orders.");
      }

      setOrders(result.orders || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load seller orders."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  async function updateStatus(orderId: number, status: string) {
    setUpdating(orderId);
    setError("");

    try {
      const response = await fetch("/api/seller/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor_order_id: orderId,
          status,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update order.");
      }

      await loadOrders();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update order."
      );
    } finally {
      setUpdating(null);
    }
  }

  const money = (value: number) =>
    `TZS ${Number(value || 0).toLocaleString("en-TZ")}`;

  const statusLabel = (status: string) => {
    if (!sw) return status;

    const labels: Record<string, string> = {
      Pending: "Inasubiri",
      Confirmed: "Imethibitishwa",
      Processing: "Inaandaliwa",
      "Ready for Delivery": "Tayari kwa usafirishaji",
      Completed: "Imekamilika",
      Cancelled: "Imeghairiwa",
    };

    return labels[status] || status;
  };

  return (
    <section className={compact ? "" : "mb-6 rounded-[1.6rem] border border-white bg-white p-6 shadow-[0_16px_45px_rgba(17,54,39,0.07)]"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!compact && (
          <div>
            <h2 className="text-lg font-bold text-gray-900">
              {sw ? "Oda Zangu" : "My Orders"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {sw
                ? "Oda za wateja zilizoelekezwa kwenye duka lako."
                : "Customer orders assigned to your store."}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={loadOrders}
          disabled={loading}
          className="rounded-xl border border-[#DCE9E0] bg-white px-4 py-2.5 text-sm font-bold text-[#174634] shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50"
        >
          {loading
            ? (sw ? "Inapakia..." : "Loading...")
            : (sw ? "Onyesha upya" : "Refresh")}
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-sm text-gray-500">
          {sw ? "Inapakia oda..." : "Loading orders..."}
        </div>
      ) : orders.length === 0 ? (
        <div className="mt-5 rounded-lg bg-gray-50 p-8 text-center text-sm text-gray-500">
          {sw
            ? "Bado hakuna oda zilizotumwa kwenye duka lako."
            : "There are no orders assigned to your store yet."}
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          {orders.map((sellerOrder) => {
            const order = sellerOrder.order;
            const next = nextStatus[sellerOrder.status];

            return (
              <article
                key={sellerOrder.id}
                className="rounded-[1.35rem] border border-[#E3ECE6] bg-gradient-to-br from-white to-[#F5FAF6] p-5 shadow-[0_8px_24px_rgba(17,54,39,0.04)] transition hover:border-emerald-200"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
                  <div>
                    <p className="font-bold text-gray-900">
                      {order?.order_number || `Order #${sellerOrder.order_id}`}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      {new Date(sellerOrder.created_at).toLocaleString(
                        sw ? "sw-TZ" : "en-TZ"
                      )}
                    </p>
                  </div>

                  <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
                    {statusLabel(sellerOrder.status)}
                  </span>
                </div>

                <div className="grid gap-4 py-4 sm:grid-cols-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase text-gray-500">
                      {sw ? "Taarifa za mteja" : "Customer details"}
                    </h3>
                    <p className="mt-2 text-sm font-semibold text-gray-900">
                      {order?.customer_name || (sw ? "Haijatajwa" : "Not provided")}
                    </p>
                    {order?.customer_phone && (
                      <p className="mt-1 text-sm text-gray-600">
                        {order.customer_phone}
                      </p>
                    )}
                    {order?.customer_address && (
                      <p className="mt-1 text-sm text-gray-600">
                        {order.customer_address}
                      </p>
                    )}
                    {order?.delivery_method && (
                      <p className="mt-1 text-xs text-gray-500">
                        {sw ? "Usafirishaji: " : "Delivery: "}
                        {order.delivery_method}
                      </p>
                    )}
                    {order?.customer_notes && (
                      <p className="mt-2 text-sm text-gray-600">
                        {sw ? "Maelezo: " : "Notes: "}
                        {order.customer_notes}
                      </p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase text-gray-500">
                      {sw ? "Jumla ya bidhaa zako" : "Your items subtotal"}
                    </h3>
                    <p className="mt-2 text-xl font-extrabold text-gray-900">
                      {money(sellerOrder.subtotal)}
                    </p>
                  </div>
                </div>

                <div className="border-t pt-3">
                  <h3 className="mb-3 text-sm font-bold text-gray-800">
                    {sw ? "Bidhaa zilizoagizwa" : "Ordered items"}
                  </h3>

                  <div className="space-y-3">
                    {sellerOrder.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7EFE9] bg-[#F3F8F4] p-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-gray-900">
                            {item.product_name}
                          </p>
                          <p className="mt-1 text-xs text-gray-500">
                            {sw ? "Idadi: " : "Qty: "}
                            {item.quantity}
                            {item.selected_color
                              ? ` · ${sw ? "Rangi" : "Color"}: ${item.selected_color}`
                              : ""}
                            {item.selected_size
                              ? ` · ${sw ? "Ukubwa" : "Size"}: ${item.selected_size}`
                              : ""}
                          </p>
                        </div>
                        <p className="text-sm font-bold text-gray-800">
                          {money(item.total)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {next && (
                  <div className="mt-4 flex justify-end border-t pt-4">
                    <button
                      type="button"
                      onClick={() => updateStatus(sellerOrder.id, next)}
                      disabled={updating === sellerOrder.id}
                      className="rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0D6B63] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {updating === sellerOrder.id
                        ? (sw ? "Inasasisha..." : "Updating...")
                        : `${sw ? "Badilisha kuwa" : "Move to"}: ${statusLabel(next)}`}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
