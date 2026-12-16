import type { Metadata } from "next";
import SellerDashboardClient from "./SellerDashboardClient";

export const metadata: Metadata = {
  title: "Seller Center | Gamora Online",
  robots: { index: false, follow: false },
};

export default function SellerPage() {
  return <SellerDashboardClient />;
}
