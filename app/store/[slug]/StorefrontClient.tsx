"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import VerifiedBadge from "@/components/VerifiedBadge";

type Store = {
  id: string | null;
  name: string;
  contactName: string | null;
  phone: string | null;
  verified: boolean;
  official: boolean;
};

type StoreProduct = {
  id: number;
  name: string;
  price: number;
  old_price: number | null;
  category: string | null;
  image: string | null;
  images: string[] | null;
  stock: number | null;
  discount: number | null;
};

export default function StorefrontClient({ slug }: { slug: string }) {
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/stores/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Store not found.");
        if (active) {
          setStore(result.store);
          setProducts(result.products || []);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load store.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [slug]);

  const visibleProducts = products.filter((product) =>
    `${product.name} ${product.category || ""}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <main className="min-h-screen bg-[#F5F8F6]">
      <header className="border-b border-[#E3ECE6] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
          <Link href="/" className="text-lg font-black text-[#145D3C]">Gamora Online</Link>
          <Link href="/" className="text-xs font-bold text-[#176344] hover:underline">Continue shopping</Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-7">
        {loading && <p className="py-20 text-center text-sm text-slate-500">Loading store...</p>}
        {error && <p className="rounded-xl bg-red-50 p-5 text-sm text-red-700">{error}</p>}

        {store && !loading && (
          <>
            <section className="rounded-2xl border border-[#DDEBE2] bg-white p-5 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E8F4EC] text-2xl font-black text-[#176344]">
                  {store.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-black text-[#173D2B] sm:text-2xl">{store.name}</h1>
                    {store.verified && <VerifiedBadge className="h-5 w-5" />}
                    {store.official && (
                      <span className="rounded-full bg-[#EAF5EE] px-2.5 py-1 text-[10px] font-bold text-[#176344]">
                        OFFICIAL STORE
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {store.contactName ? `Managed by ${store.contactName}` : "Verified Gamora Online Marketplace Store"}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#27804F]">
                    {products.length} approved products
                  </p>
                </div>
                {store.phone && (
                  <a href={`tel:${store.phone.replace(/[^+\d]/g, "")}`}
                    className="rounded-xl border border-[#D6E7DC] px-4 py-2.5 text-xs font-bold text-[#176344]">
                    Contact Store
                  </a>
                )}
              </div>
            </section>

            <section className="mt-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-black text-[#173D2B]">Store Products</h2>
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search this store..."
                  className="w-full max-w-xs rounded-xl border border-[#DCE8E0] bg-white px-4 py-2.5 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              {visibleProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D5E4DA] bg-white p-12 text-center text-sm text-slate-500">
                  {products.length ? "No products match your search." : "This store has no approved products yet."}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {visibleProducts.map((product) => (
                    <Link
                      key={product.id}
                      href={`/product/${product.id}`}
                      className="overflow-hidden rounded-xl border border-[#E4ECE6] bg-white transition hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <div className="aspect-square bg-[#F5F8F6]">
                        {product.image ? (
                          <img src={product.image} alt={product.name} className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-sm text-slate-400">No image</div>
                        )}
                      </div>
                      <div className="p-3">
                        <p className="line-clamp-2 min-h-10 text-xs font-semibold text-[#23392D]">{product.name}</p>
                        <p className="mt-2 text-sm font-black text-[#176344]">
                          TZS {Number(product.price || 0).toLocaleString("en-TZ")}
                        </p>
                        {product.stock !== null && (
                          <p className="mt-1 text-[10px] text-slate-400">
                            {product.stock > 0 ? "In stock" : "Out of stock"}
                          </p>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
