"use client";

import { useCallback, useEffect, useState } from "react";

type Vendor = {
  id: number | string;
  user_id: string;
  business_name: string;
  status: string;
};

type Seller = {
  id: number;
  user_id: string;
  shop_name: string;
  owner_name: string | null;
  phone: string;
  email: string | null;
  location: string;
  status: string;
  created_at: string;
  vendor: Vendor | null;
  vendor_count: number;
  is_archived?: boolean;
};

type Product = {
  id: number;
  name: string;
  category: string;
  price: number;
  stock: number;
  image: string | null;
  images: string[] | null;
  vendor_id: string;
  created_at: string;
};

function hasSellerVendorMismatch(seller: Seller) {
  if (seller.vendor_count !== 1 || !seller.vendor) return true;

  if (seller.shop_name.trim().toLocaleLowerCase() !== seller.vendor.business_name.trim().toLocaleLowerCase()) {
    return true;
  }

  const expectedVendorStatus: Record<string, string> = {
    pending: "pending",
    approved: "active",
    rejected: "rejected",
    suspended: "suspended",
  };

  return expectedVendorStatus[seller.status.toLowerCase()] !== seller.vendor.status.toLowerCase();
}

export default function SellerManagementModule() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<"sellers" | "products">("sellers");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin-new/seller-management", {
        cache: "no-store",
      });
      const result = await response.json();

      if (!response.ok) throw new Error(result.error || "Unable to load data.");

      setSellers(result.sellers || []);
      setProducts(result.products || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function review(type: "seller" | "product", id: number, status: "approved" | "rejected") {
    const key = `${type}-${id}`;
    const label = type === "seller" ? "seller application" : "product";

    if (!window.confirm(`Are you sure you want to ${status === "approved" ? "approve" : "reject"} this ${label}?`)) {
      return;
    }

    setWorking(key);
    setMessage("");

    try {
      const response = await fetch("/api/admin-new/seller-management", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, status }),
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Action failed.");

      setMessage(`${label} successfully ${status}.`);
      await loadData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Action failed.");
    } finally {
      setWorking(null);
    }
  }

  async function manageSeller(seller: Seller, action: "edit" | "suspend" | "activate" | "archive" | "restore") {
    let payload: Record<string, unknown> = {
      type: "seller",
      id: seller.id,
      action,
    };

    if (action === "edit") {
      const shop_name = window.prompt("Shop name:", seller.shop_name);
      if (shop_name === null) return;
      const owner_name = window.prompt("Owner name:", seller.owner_name || "");
      if (owner_name === null) return;
      const phone = window.prompt("Phone number:", seller.phone || "");
      if (phone === null) return;
      const email = window.prompt("Email:", seller.email || "");
      if (email === null) return;
      const location = window.prompt("Location:", seller.location || "");
      if (location === null) return;

      payload = { ...payload, shop_name, owner_name, phone, email, location };
    } else {
      const labels: Record<string, string> = {
        suspend: "Suspend this seller? Their seller access will be disabled.",
        activate: "Activate this seller again?",
        archive: "Archive this seller? Their business history will be preserved.",
        restore: "Restore this archived seller?",
      };
      if (!window.confirm(labels[action])) return;
    }

    const key = `seller-${seller.id}`;
    setWorking(key);
    setMessage("");

    try {
      const response = await fetch("/api/admin-new/seller-management", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Seller update failed.");

      setMessage(
        action === "edit" ? "Seller details updated."
        : action === "suspend" ? "Seller suspended."
        : action === "activate" ? "Seller activated."
        : action === "archive" ? "Seller archived."
        : "Seller restored."
      );
      await loadData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Seller update failed.");
    } finally {
      setWorking(null);
    }
  }

  const pendingSellers = sellers.filter((seller) => seller.status === "pending");

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-800">Seller Center Management</h2>
        <p className="mt-1 text-sm text-slate-500">
          Review seller applications and products submitted to GAMORA ONLINE.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-sm text-slate-500">Pending Applications</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{pendingSellers.length}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-sm text-slate-500">Approved Sellers</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">
            {sellers.filter((seller) => seller.status === "approved").length}
          </p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-sm text-slate-500">Products Awaiting Review</p>
          <p className="mt-1 text-2xl font-bold text-blue-600">{products.length}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setTab("sellers")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "sellers" ? "bg-[#0F766E] text-white" : "bg-white text-slate-700 border"}`}
        >
          Seller Applications ({pendingSellers.length})
        </button>
        <button
          onClick={() => setTab("products")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "products" ? "bg-[#0F766E] text-white" : "bg-white text-slate-700 border"}`}
        >
          Product Reviews ({products.length})
        </button>
        <button
          onClick={loadData}
          className="ml-auto rounded-lg border bg-white px-4 py-2 text-sm font-semibold text-slate-700"
        >
          Refresh
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
          {message}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border bg-white p-8 text-center text-slate-500">
          Loading seller management...
        </div>
      ) : tab === "sellers" ? (
        <div className="space-y-3">
          {sellers.length === 0 && (
            <div className="rounded-xl border bg-white p-8 text-center text-slate-500">
              No seller applications found.
            </div>
          )}

          {sellers.map((seller) => (
            <div key={seller.id} className="rounded-xl border bg-white p-4">
              <div className="flex flex-col justify-between gap-4 md:flex-row">
                <div className="space-y-1">
                  <h3 className="font-bold text-slate-800">{seller.shop_name}</h3>
                  <p className="text-sm text-slate-600">
                    Seller business: {seller.shop_name} · Status: {seller.status}
                  </p>
                  <p className="text-sm text-slate-600">
                    Vendor business: {seller.vendor?.business_name || "No vendor record"} · Status: {seller.vendor?.status || "—"}
                  </p>
                  <p className="text-sm text-slate-600">Owner: {seller.owner_name || "Not provided"}</p>
                  <p className="text-sm text-slate-600">Phone: {seller.phone}</p>
                  <p className="text-sm text-slate-600">Email: {seller.email || "Not provided"}</p>
                  <p className="text-sm text-slate-600">Location: {seller.location}</p>
                  <p className="text-xs text-slate-400">
                    Applied: {seller.created_at ? new Date(seller.created_at).toLocaleString() : "—"}
                  </p>
                </div>

                <div className="flex flex-col items-start gap-2 md:items-end">
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${seller.is_archived ? "bg-slate-200 text-slate-700" : seller.status === "approved" ? "bg-emerald-100 text-emerald-700" : seller.status === "rejected" ? "bg-red-100 text-red-700" : seller.status === "suspended" ? "bg-orange-100 text-orange-700" : "bg-amber-100 text-amber-700"}`}>
                    {seller.is_archived ? "archived" : seller.status}
                  </span>
                  {seller.status === "pending" && (
                    <div className="flex gap-2">
                      <button
                        disabled={working === `seller-${seller.id}`}
                        onClick={() => review("seller", seller.id, "approved")}
                        className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        disabled={working === `seller-${seller.id}`}
                        onClick={() => review("seller", seller.id, "rejected")}
                        className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <button
                      disabled={working === `seller-${seller.id}`}
                      onClick={() => manageSeller(seller, "edit")}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
                    >
                      Edit
                    </button>
                    {seller.status === "approved" && !seller.is_archived && (
                      <button
                        disabled={working === `seller-${seller.id}`}
                        onClick={() => manageSeller(seller, "suspend")}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 disabled:opacity-50"
                      >
                        Suspend
                      </button>
                    )}
                    {seller.status === "suspended" && !seller.is_archived && (
                      <button
                        disabled={working === `seller-${seller.id}`}
                        onClick={() => manageSeller(seller, "activate")}
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                      >
                        Activate
                      </button>
                    )}
                    {!seller.is_archived ? (
                      <button
                        disabled={working === `seller-${seller.id}`}
                        onClick={() => manageSeller(seller, "archive")}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50"
                      >
                        Archive
                      </button>
                    ) : (
                      <button
                        disabled={working === `seller-${seller.id}`}
                        onClick={() => manageSeller(seller, "restore")}
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                      >
                        Restore
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {hasSellerVendorMismatch(seller) && (
                <div role="alert" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900">
                  {seller.vendor_count > 1
                    ? `Warning: ${seller.vendor_count} vendor records are linked to this user. Reconcile the duplicate records.`
                    : !seller.vendor
                      ? "Warning: no vendor record is linked to this seller. Reconcile the records before approval."
                      : "Warning: seller and vendor business names or statuses do not match. Reconcile the records before taking action."}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {products.length === 0 && (
            <div className="rounded-xl border bg-white p-8 text-center text-slate-500">
              No seller products are awaiting review.
            </div>
          )}

          {products.map((product) => (
            <div key={product.id} className="flex flex-col gap-4 rounded-xl border bg-white p-4 sm:flex-row">
              <img
                src={product.image || product.images?.[0] || "/placeholder.png"}
                alt={product.name}
                className="h-28 w-28 rounded-lg border object-contain"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-slate-800">{product.name}</h3>
                <p className="text-sm text-slate-500">{product.category}</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  TZS {Number(product.price).toLocaleString()}
                </p>
                <p className="text-xs text-slate-500">Stock: {product.stock} | Seller ID: {product.vendor_id}</p>
                <p className="mt-1 text-xs text-slate-400">
                  Submitted: {product.created_at ? new Date(product.created_at).toLocaleString() : "—"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  disabled={working === `product-${product.id}`}
                  onClick={() => review("product", product.id, "approved")}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  disabled={working === `product-${product.id}`}
                  onClick={() => review("product", product.id, "rejected")}
                  className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
