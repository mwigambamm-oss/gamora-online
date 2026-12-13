import type { Metadata } from "next";
import Link from "next/link";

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
  return (
    <main className="min-h-screen bg-white text-gray-800">
      <section className="bg-[#F0FDF9] px-5 py-20">
        <div className="mx-auto max-w-5xl text-center">
          <p className="font-bold tracking-widest text-[#0F766E]">
            GAMORA ONLINE MARKETPLACE
          </p>

          <h1 className="mt-5 text-4xl font-extrabold leading-tight text-gray-900 sm:text-5xl">
            Become a Seller on Gamora Online
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-gray-600">
            Grow your business by showcasing your products on Gamora Online.
            Connect with customers across Tanzania through our online marketplace.
          </p>

          <div className="mt-9 flex flex-wrap justify-center gap-4">
            <Link
              href="/register"
              className="rounded-lg bg-[#0F766E] px-8 py-4 font-bold text-white hover:bg-[#0D6B63]"
            >
              Create Seller Account
            </Link>

            <Link
              href="/login"
              className="rounded-lg border border-[#0F766E] bg-white px-8 py-4 font-bold text-[#0F766E] hover:bg-gray-50"
            >
              Already Have an Account? Login
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-16">
        <h2 className="text-center text-2xl font-bold text-gray-900 sm:text-3xl">
          Start Selling in Three Steps
        </h2>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          <article className="rounded-xl border border-gray-200 p-6">
            <p className="text-sm font-bold text-[#0F766E]">STEP 01</p>
            <h3 className="mt-3 text-lg font-bold">Create an Account</h3>
            <p className="mt-2 leading-7 text-gray-600">
              Register on Gamora Online or log in if you already have an account.
            </p>
          </article>

          <article className="rounded-xl border border-gray-200 p-6">
            <p className="text-sm font-bold text-[#0F766E]">STEP 02</p>
            <h3 className="mt-3 text-lg font-bold">Set Up Your Store</h3>
            <p className="mt-2 leading-7 text-gray-600">
              Open Seller Center and provide your store name, contact details,
              location and store description.
            </p>
          </article>

          <article className="rounded-xl border border-gray-200 p-6">
            <p className="text-sm font-bold text-[#0F766E]">STEP 03</p>
            <h3 className="mt-3 text-lg font-bold">Submit Your Products</h3>
            <p className="mt-2 leading-7 text-gray-600">
              Add your product information for review through Seller Center.
            </p>
          </article>
        </div>

        <div className="mt-12 rounded-xl bg-gray-50 p-7 text-center">
          <h2 className="text-2xl font-bold text-gray-900">
            Ready to Grow Your Business?
          </h2>
          <p className="mx-auto mt-3 max-w-2xl leading-7 text-gray-600">
            Join the Gamora Online marketplace and take the next step in
            bringing your products to more customers.
          </p>
          <Link
            href="/register"
            className="mt-6 inline-block rounded-lg bg-[#0F766E] px-8 py-3 font-bold text-white hover:bg-[#0D6B63]"
          >
            Get Started
          </Link>
        </div>
      </section>
    </main>
  );
}
