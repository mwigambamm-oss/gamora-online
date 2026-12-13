import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Login | Gamora Online",
  robots: {
    index: false,
    follow: true,
    googleBot: {
      index: false,
      follow: true,
    },
  },
};

export default function PrivateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
