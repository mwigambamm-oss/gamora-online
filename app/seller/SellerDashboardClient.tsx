"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/components/providers/LanguageProvider";
import SellerOrdersPanel from "@/components/seller/SellerOrdersPanel";

type Seller = {
  id: number;
  shop_name: string;
  owner_name: string | null;
  phone: string | null;
  email: string | null;
  location: string | null;
  status: string;
  commission_rate: number;
  balance: number;
  total_sales: number;
  total_commission: number;
};

type Product = {
  id: number;
  name: string;
  price: number;
  stock: number;
  approval_status: string;
  created_at: string;
  image: string | null;
};

export default function SellerDashboardClient() {
  const router = useRouter();
  const { language, setLanguage } = useLanguage();
  const sw = language === "sw";

  const [loading, setLoading] = useState(true);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    setProfileLoaded(false);

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      router.replace("/seller/access?mode=login");
      return;
    }

    try {
      const response = await fetch("/api/seller/profile", {
        cache: "no-store",
      });
      const result = await response.json();

      if (response.status === 401) {
        router.replace("/seller/access?mode=login");
        setLoading(false);
        return;
      }

      if (!response.ok) {
        setError(result.error || "Unable to load seller profile.");
        setLoading(false);
        return;
      }

      if (
        !Object.prototype.hasOwnProperty.call(result, "seller") ||
        (result.seller !== null && typeof result.seller !== "object")
      ) {
        setError("Unable to load seller profile.");
        setLoading(false);
        return;
      }

      setSeller(result.seller);
      setProfileLoaded(true);

      if (result.seller) {
        const productsResponse = await fetch("/api/seller/products", {
          cache: "no-store",
        });
        const productsResult = await productsResponse.json();

        if (productsResponse.ok) {
          setProducts(productsResult.products || []);
        } else {
          setError(productsResult.error || "Unable to load products.");
        }
      }
    } catch {
      setError("Unable to connect. Please try again.");
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/account");
  }

  const approved = seller?.status?.toLowerCase() === "approved";
  const pending = seller?.status?.toLowerCase() === "pending";

  if (loading) {
    return (
      <main className="min-h-screen bg-gray-50 p-6">
        <div className="mx-auto max-w-6xl rounded-xl bg-white p-8 text-center text-gray-500">
          {sw ? "Inapakia Seller Center..." : "Loading Seller Center..."}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 text-gray-800">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
          <div>
            <Link href="/" className="text-xl font-black tracking-tight text-[#0F766E]">
              GAMORA ONLINE
            </Link>
            <p className="mt-1 text-xs font-semibold text-gray-500">
              SELLER CENTER
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1 rounded-full border border-gray-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setLanguage("en")}
                aria-pressed={language === "en"}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  language === "en"
                    ? "bg-[#0F766E] text-white"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage("sw")}
                aria-pressed={language === "sw"}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  language === "sw"
                    ? "bg-[#0F766E] text-white"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                SW
              </button>
            </div>

            <Link href="/" className="text-sm font-semibold text-gray-600 hover:text-[#0F766E]">
              {sw ? "Soko" : "Marketplace"}
            </Link>
            <button
              onClick={logout}
              className="rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-gray-50"
            >
              {sw ? "Toka" : "Logout"}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8">
        <div className="mb-8">
          <h1 className="text-2xl font-extrabold text-gray-900">
            {sw ? "Dashibodi ya Muuzaji" : "Seller Dashboard"}
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            {sw
              ? "Simamia duka lako na bidhaa zako kwenye GAMORA ONLINE."
              : "Manage your store and products on GAMORA ONLINE."}
          </p>
        </div>

        {error && (
          <div className="mb-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {!seller ? (
          profileLoaded ? (
            <section className="mx-auto max-w-2xl rounded-xl border bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-gray-900">
                {sw ? "Usajili wa muuzaji unahitajika" : "Seller registration required"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                {sw
                  ? "Akaunti hii bado haina wasifu wa muuzaji. Kamilisha usajili wa muuzaji ili kuanzisha duka lako."
                  : "This account does not have a seller profile yet. Complete seller registration to set up your store."}
              </p>
              <Link
                href="/seller/access?mode=register"
                className="mt-5 inline-block rounded-lg bg-[#0F766E] px-5 py-3 text-sm font-bold text-white hover:bg-[#0D6B63]"
              >
                {sw ? "Endelea na Usajili wa Muuzaji" : "Continue Seller Registration"}
              </Link>
            </section>
          ) : null
        ) : (
          <>
            <section className="mb-6 rounded-xl border bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    {sw ? "Duka lako" : "Your store"}
                  </p>
                  <h2 className="mt-2 text-2xl font-extrabold text-gray-900">
                    {seller.shop_name}
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {seller.location} {seller.phone ? `· ${seller.phone}` : ""}
                  </p>
                </div>

                <span className={`rounded-full px-4 py-2 text-xs font-bold ${
                  approved
                    ? "bg-green-100 text-green-700"
                    : pending
                      ? "bg-amber-100 text-amber-700"
                      : "bg-red-100 text-red-700"
                }`}>
                  {approved
                    ? (sw ? "IMEIDHINISHWA" : "APPROVED")
                    : pending
                      ? (sw ? "INASUBIRI IDHINI" : "PENDING APPROVAL")
                      : seller.status.toUpperCase()}
                </span>
              </div>

              {pending && (
                <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                  {sw
                    ? "Ombi lako la kujiunga limepokelewa. Timu ya GAMORA inakagua taarifa zako. Utaweza kuongeza bidhaa baada ya kuidhinishwa."
                    : "Your seller application has been received. GAMORA is reviewing your details. You can submit products after approval."}
                </div>
              )}

              {!approved && !pending && (
                <div className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {sw
                    ? "Akaunti yako ya muuzaji haijaidhinishwa. Wasiliana na GAMORA kwa msaada."
                    : "Your seller account is not approved. Please contact GAMORA for assistance."}
                </div>
              )}
            </section>

            <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: sw ? "Bidhaa Zote" : "Total Products",
                  value: products.length,
                },
                {
                  label: sw ? "Zilizoidhinishwa" : "Approved Products",
                  value: products.filter((p) => p.approval_status === "approved").length,
                },
                {
                  label: sw ? "Zinazosubiri" : "Pending Products",
                  value: products.filter((p) => p.approval_status === "pending").length,
                },
                {
                  label: sw ? "Jumla ya Mauzo" : "Total Sales",
                  value: `TZS ${Number(seller.total_sales || 0).toLocaleString("en-TZ")}`,
                },
              ].map((item) => (
                <article key={item.label} className="rounded-xl border bg-white p-5 shadow-sm">
                  <p className="text-sm text-gray-500">{item.label}</p>
                  <p className="mt-3 text-2xl font-extrabold text-gray-900">{item.value}</p>
                </article>
              ))}
            </section>

            {approved && <SellerOrdersPanel />}

            <section className="rounded-xl border bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    {sw ? "Bidhaa Zangu" : "My Products"}
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {sw ? "Bidhaa ulizowasilisha kwenye GAMORA." : "Products submitted to GAMORA."}
                  </p>
                </div>

                {approved && (
                  <Link
                    href="/seller/products/new"
                    className="rounded-lg bg-[#0F766E] px-5 py-3 text-sm font-bold text-white hover:bg-[#0D6B63]"
                  >
                    + {sw ? "Ongeza Bidhaa" : "Add Product"}
                  </Link>
                )}
              </div>

              {products.length === 0 ? (
                <div className="mt-6 rounded-lg bg-gray-50 p-8 text-center text-sm text-gray-500">
                  {sw ? "Bado hujawasilisha bidhaa." : "You have not submitted any products yet."}
                </div>
              ) : (
                <div className="mt-6 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-sm">
                    <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
                      <tr>
                        <th className="px-4 py-3">{sw ? "Bidhaa" : "Product"}</th>
                        <th className="px-4 py-3">{sw ? "Bei" : "Price"}</th>
                        <th className="px-4 py-3">{sw ? "Stock" : "Stock"}</th>
                        <th className="px-4 py-3">{sw ? "Hali" : "Status"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {products.map((product) => (
                        <tr key={product.id}>
                          <td className="px-4 py-4 font-semibold text-gray-800">
                            {product.name}
                          </td>
                          <td className="px-4 py-4">
                            TZS {Number(product.price).toLocaleString("en-TZ")}
                          </td>
                          <td className="px-4 py-4">{product.stock}</td>
                          <td className="px-4 py-4">
                            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
                              {product.approval_status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
