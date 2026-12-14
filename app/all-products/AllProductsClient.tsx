"use client";

import CurrencyPrice from "@/components/CurrencyPrice";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Product } from "@/lib/products";

export default function AllProductsClient({
  products,
}: {
  products: Product[];
}) {
  const { language } = useLanguage();
  const sw = language === "sw";

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-3 text-2xl font-bold">
        {sw ? "Bidhaa Zote za Gamora Online" : "All Products at Gamora Online"}
      </h1>

      <p className="mb-6">
        {sw
          ? "Angalia katalogi yetu ya bidhaa mbalimbali mtandaoni nchini Tanzania."
          : "Browse our online shopping catalogue in Tanzania."}
      </p>

      <p className="mb-6 text-sm">
        {products.length}{" "}
        {sw ? "bidhaa zinapatikana kwenye katalogi yetu." : "products available in our catalogue."}
      </p>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.map((product) => (
          <li key={product.id} className="border-b py-3">
            <a
              href={`/product/${product.id}`}
              className="font-medium underline"
            >
              {sw ? product.name_sw || product.name : product.name}
            </a>

            <p className="mt-1 text-sm">
              {(sw ? product.category_sw : product.category) ||
                (sw ? "Nunua mtandaoni" : "Shop online")}
            </p>

            <p className="text-sm">
              <CurrencyPrice amount={Number(product.price || 0)} />
            </p>
          </li>
        ))}
      </ul>
    </main>
  );
}
