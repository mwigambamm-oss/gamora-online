import type { Metadata } from "next";
import BecomeSellerClient from "./BecomeSellerClient";

export const metadata: Metadata = {
  title: "Become a Seller | Sell on Gamora Online Tanzania",
  description:
    "Join Gamora Online as a seller in Tanzania. Create your account, set up your store and submit products to reach more customers.",
  alternates: {
    canonical: "https://gamoraonline.co.tz/become-a-seller",
  },
  openGraph: {
    title: "Become a Seller | Gamora Online Tanzania",
    description:
      "Start selling on Gamora Online and connect your products with customers across Tanzania.",
    url: "https://gamoraonline.co.tz/become-a-seller",
  },
};

export default function BecomeASellerPage() {
  return <BecomeSellerClient />;
}
