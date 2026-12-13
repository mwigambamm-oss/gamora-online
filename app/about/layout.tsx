import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About Us | Gamora Online Tanzania",
  description:
    "Learn about Gamora Online, a Tanzania online shopping marketplace connecting customers with products across fashion, shoes, electronics and more.",
  alternates: {
    canonical: "https://gamoraonline.co.tz/about",
  },
  openGraph: {
    title: "About Us | Gamora Online Tanzania",
    description:
      "Learn about Gamora Online and our mission to make online shopping easier in Tanzania.",
    url: "https://gamoraonline.co.tz/about",
  },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
