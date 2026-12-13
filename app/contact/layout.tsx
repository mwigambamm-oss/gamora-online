import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contact Us | Gamora Online Tanzania",
  description:
    "Contact Gamora Online for help with products, orders, payments and delivery in Tanzania.",
  alternates: {
    canonical: "https://gamoraonline.co.tz/contact",
  },
  openGraph: {
    title: "Contact Us | Gamora Online Tanzania",
    description:
      "Get in touch with Gamora Online for customer support and shopping assistance.",
    url: "https://gamoraonline.co.tz/contact",
  },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
