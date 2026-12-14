import type { Metadata } from "next";
import { getProducts } from "@/lib/products";
import AllProductsClient from "./AllProductsClient";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "All Products | Gamora Online Tanzania",
  description:
    "Browse fashion, shoes, electronics, home products and more at Gamora Online Tanzania.",
  alternates: {
    canonical: "https://gamoraonline.co.tz/all-products",
  },
};

export default async function AllProductsPage() {
  const products = await getProducts({ limit: 500, offset: 0 });

  return <AllProductsClient products={products} />;
}
