import type { Metadata } from "next";
import NewSellerProductClient from "./NewSellerProductClient";

export const metadata: Metadata = {
  title: "Add Product | Seller Center | Gamora Online",
  robots: { index: false, follow: false },
};

export default function NewSellerProductPage() {
  return <NewSellerProductClient />;
}
