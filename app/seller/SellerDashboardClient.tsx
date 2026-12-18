"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/components/providers/LanguageProvider";
import SellerOrdersPanel from "@/components/seller/SellerOrdersPanel";
import SellerBillingPanel from "@/components/seller/SellerBillingPanel";

type Seller = {
  id: number;
  shop_name: string;
  owner_name: string | null;
  phone: string | null;
  email: string | null;
  business_contact_email: string | null;
  location: string | null;
  status: string;
  commission_rate: number;
  balance: number;
  total_sales: number;
  total_commission: number;
};

type SellerSubscription = {
  id?: number;
  plan_name?: string;
  amount?: number;
  currency?: string;
  starts_at?: string;
  ends_at?: string;
  grace_period_days?: number;
  status?: string;
  notes?: string | null;
  plan_id?: number;
  product_limit?: number | null;
  commission_rate?: number;
  billing_type?: string;
  duration_months?: number;
  activated_at?: string;
  access_status: string;
};

type Product = {
  id: number;
  name: string;
  price: number;
  stock: number;
  approval_status: string;
  created_at: string;
  image: string | null;
};

export default function SellerDashboardClient() {
  const router = useRouter();
  const { language, setLanguage } = useLanguage();
  const sw = language === "sw";

  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("overview");
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [subscription, setSubscription] = useState<SellerSubscription | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState("");
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileForm, setProfileForm] = useState({
    shop_name: "",
    owner_name: "",
    phone: "",
    business_contact_email: "",
    location: "",
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    setProfileLoaded(false);

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      router.replace("/seller/access?mode=login");
      return;
    }

    try {
      const response = await fetch("/api/seller/profile", {
        cache: "no-store",
      });
      const result = await response.json();

      if (response.status === 401) {
        router.replace("/seller/access?mode=login");
        setLoading(false);
        return;
      }

      if (!response.ok) {
        setError(result.error || "Unable to load seller profile.");
        setLoading(false);
        return;
      }

      if (
        !Object.prototype.hasOwnProperty.call(result, "seller") ||
        (result.seller !== null && typeof result.seller !== "object")
      ) {
        setError("Unable to load seller profile.");
        setLoading(false);
        return;
      }

      setSeller(result.seller);
      setSubscription(result.subscription || null);
      setProfileLoaded(true);

      if (result.seller) {
        setProfileForm({
          shop_name: result.seller.shop_name || "",
          owner_name: result.seller.owner_name || "",
          phone: result.seller.phone || "",
          business_contact_email: result.seller.business_contact_email || "",
          location: result.seller.location || "",
        });
        const productsResponse = await fetch("/api/seller/products", {
          cache: "no-store",
        });
        const productsResult = await productsResponse.json();

        if (productsResponse.ok) {
          setProducts(productsResult.products || []);
        } else {
          setError(productsResult.error || "Unable to load products.");
        }
      }
    } catch {
      setError("Unable to connect. Please try again.");
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileMessage("");
    setError("");

    try {
      const response = await fetch("/api/seller/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profileForm),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update store profile.");
      }

      setSeller(result.seller);
      setEditingProfile(false);
      setProfileMessage(
        sw ? "Taarifa za duka zimehifadhiwa." : "Store profile updated successfully."
      );
    } catch (err) {
      setProfileMessage(
        err instanceof Error
          ? err.message
          : (sw ? "Imeshindikana kuhifadhi taarifa." : "Unable to save changes.")
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/seller/access?mode=login");
  }

  const approved = seller?.status?.toLowerCase() === "approved";
  const pending = seller?.status?.toLowerCase() === "pending";
  const subscriptionStatus = subscription?.access_status || "not_required";

  const subscriptionLabel: Record<string, string> = {
    not_required: sw ? "Haihitajiki" : "Not Required",
    required: sw ? "Inahitajika" : "Required",
    active: sw ? "Inatumika" : "Active",
    expired: sw ? "Imeisha Muda" : "Expired",
    pending: sw ? "Inasubiri" : "Pending",
    cancelled: sw ? "Imeghairiwa" : "Cancelled",
  };

  const subscriptionTone =
    subscriptionStatus === "active" || subscriptionStatus === "not_required"
      ? "bg-emerald-50 text-emerald-700"
      : subscriptionStatus === "pending"
        ? "bg-amber-50 text-amber-700"
        : "bg-red-50 text-red-700";

  const formatSubscriptionDate = (value?: string) =>
    value
      ? new Date(value).toLocaleDateString(sw ? "sw-TZ" : "en-TZ", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "—";

  const navItems = [
    { label: sw ? "Dashibodi" : "Dashboard", href: "#overview", icon: "▦" },
    { label: sw ? "Bidhaa" : "Products", href: "#products", icon: "□" },
    { label: sw ? "Oda" : "Orders", href: "#orders", icon: "▤" },
    { label: sw ? "Mipangilio ya Duka" : "Store Settings", href: "#store-settings", icon: "⚙" },
    { label: sw ? "Boresha Mpango" : "Upgrade Plan", href: "#upgrade-plan", icon: "◇" },
    { label: sw ? "Msaada" : "Support", href: "#support", icon: "?" },
  ];

  if (loading) {
    return (
      <main className="min-h-screen bg-gray-50 p-6">
        <div className="mx-auto max-w-6xl rounded-xl bg-white p-8 text-center text-gray-500">
          {sw ? "Inapakia Seller Center..." : "Loading Seller Center..."}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#EAF0ED] text-[#172923] selection:bg-emerald-200">
      <div className="flex min-h-screen">
        {mobileMenuOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-black/40 md:hidden"
          />
        )}

        <aside className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-white/10 bg-gradient-to-b from-[#061B16] via-[#09271F] to-[#0B3D30] text-white shadow-[18px_0_55px_rgba(4,25,19,0.12)] transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}>
          <div className="flex h-20 items-center border-b border-white/10 px-6">
            <Link href="/" className="flex items-center">
              <img src="/gamora-online-logo.png" alt="Gamora Online" className="h-10 max-w-[155px] object-contain" />
            </Link>
          </div>

          <div className="px-5 pb-3 pt-7 text-[10px] font-extrabold uppercase tracking-[0.22em] text-emerald-200/50">
            {sw ? "Menyu Kuu" : "Main Menu"}
          </div>

          <nav className="flex-1 space-y-1 px-3">
            {navItems.map((item, index) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => {
                  setActiveSection(item.href.slice(1));
                  setMobileMenuOpen(false);
                }}
                className={`flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-semibold transition ${
                  activeSection === item.href.slice(1)
                    ? "bg-gradient-to-r from-[#C5F36B] to-[#8FE0A8] text-[#09251B] shadow-[0_8px_24px_rgba(157,229,113,0.18)]"
                    : "text-emerald-50/65 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span className="flex h-6 w-6 items-center justify-center text-base">{item.icon}</span>
                {item.label}
              </a>
            ))}
          </nav>

          <div className="border-t border-gray-100 p-4">
            <a href="https://wa.me/255798555221" target="_blank" rel="noreferrer" className="group block rounded-2xl border border-white/10 bg-white/[0.07] p-4 transition duration-300 hover:-translate-y-1 hover:border-emerald-300/40 hover:bg-white/[0.12]">
              <p className="text-sm font-extrabold text-white">{sw ? "Unahitaji msaada?" : "Need help?"}</p>
              <p className="mt-1 text-xs leading-5 text-emerald-100/55">{sw ? "Wasiliana na timu ya Gamora." : "Contact the Gamora support team."}</p>
              <span className="mt-3 inline-block text-xs font-extrabold text-[#C5F36B]">{sw ? "Pata Msaada →" : "Get Support →"}</span>
            </a>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 border-b border-[#DCE7E1]/80 bg-white/90 shadow-[0_5px_25px_rgba(10,40,28,0.035)] backdrop-blur-xl">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  aria-label="Open navigation"
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen(true)}
                  className="rounded-lg border border-gray-200 px-3 py-2 text-lg text-gray-700 md:hidden"
                >
                  ☰
                </button>
                <div>
                  <Link href="/" className="text-xl font-black tracking-[-0.06em] text-[#0B3D30]">GAMORA ONLINE</Link>
                  <p className="mt-1 text-[10px] font-extrabold tracking-[0.24em] text-[#789087]">SELLER CENTER</p>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-4">
                <div className="flex items-center gap-1 rounded-full border border-gray-200 bg-white p-1">
                  <button type="button" onClick={() => setLanguage("en")} aria-pressed={language === "en"} className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${language === "en" ? "bg-[#0F766E] text-white" : "text-gray-600 hover:bg-gray-100"}`}>EN</button>
                  <button type="button" onClick={() => setLanguage("sw")} aria-pressed={language === "sw"} className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${language === "sw" ? "bg-[#0F766E] text-white" : "text-gray-600 hover:bg-gray-100"}`}>SW</button>
                </div>
                <Link href="/" className="hidden text-sm font-semibold text-gray-600 hover:text-[#0F766E] sm:inline">{sw ? "Soko" : "Marketplace"}</Link>
                <button onClick={logout} className="rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-gray-50 sm:px-4">{sw ? "Toka" : "Logout"}</button>
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <section id="overview" className="relative mb-8 isolate overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#061B16] via-[#0A382B] to-[#116B52] px-6 py-8 text-white shadow-[0_24px_70px_rgba(7,48,34,0.20)] sm:px-9 sm:py-10">
          <div className="pointer-events-none absolute -right-16 -top-28 -z-10 h-80 w-80 rounded-full border border-emerald-100/10" />
          <div className="pointer-events-none absolute -right-2 -top-16 -z-10 h-64 w-64 rounded-full border border-emerald-100/10" />
          <div className="pointer-events-none absolute -bottom-32 right-1/4 -z-10 h-72 w-72 rounded-full bg-[#B8F36B]/10 blur-3xl" />
          <div className="relative flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-100/20 bg-white/[0.08] px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#C5F36B]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#C5F36B] shadow-[0_0_12px_#C5F36B]" />
                GAMORA NEXUS · SELLER WORKSPACE
              </div>
              <h1 className="text-3xl font-black tracking-[-0.045em] sm:text-4xl">
                {activeSection === "overview" ? (sw ? "Karibu kwenye duka lako" : "Welcome to your store") : (navItems.find((item) => item.href.slice(1) === activeSection)?.label || (sw ? "Dashibodi ya Muuzaji" : "Seller Dashboard"))}
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/65 sm:text-base">
                {activeSection === "overview"
                  ? (sw ? "Simamia biashara yako, fuatilia bidhaa na endelea kukuza mauzo yako kupitia Gamora Online." : "Your business command center. Manage products, track orders and grow your sales with Gamora Online.")
                  : (sw ? "Simamia biashara yako kupitia mfumo wa Gamora Online." : "Manage your business through your Gamora Online workspace.")}
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/[0.08] px-5 py-4 backdrop-blur-md">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-100/55">{sw ? "Duka lako" : "YOUR STORE"}</p>
              <p className="mt-1 max-w-[220px] truncate text-lg font-extrabold tracking-tight">{seller?.shop_name || "Gamora Seller"}</p>
              <p className="mt-1 text-xs text-[#C5F36B]">{sw ? "Akaunti ya muuzaji" : "Seller account"}</p>
            </div>
          </div>
        </section>

        {error && (
          <div className="mb-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {!seller ? (
          profileLoaded ? (
            <section className="mx-auto max-w-2xl rounded-[1.6rem] border border-white bg-white p-6 shadow-[0_16px_45px_rgba(17,54,39,0.07)] sm:p-7">
              <h2 className="text-xl font-bold text-gray-900">
                {sw ? "Usajili wa muuzaji unahitajika" : "Seller registration required"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                {sw
                  ? "Akaunti hii bado haina wasifu wa muuzaji. Kamilisha usajili wa muuzaji ili kuanzisha duka lako."
                  : "This account does not have a seller profile yet. Complete seller registration to set up your store."}
              </p>
              <Link
                href="/seller/access?mode=register"
                className="mt-5 inline-block rounded-lg bg-[#0F766E] px-5 py-3 text-sm font-bold text-white hover:bg-[#0D6B63]"
              >
                {sw ? "Endelea na Usajili wa Muuzaji" : "Continue Seller Registration"}
              </Link>
            </section>
          ) : null
        ) : (
          <>
            {activeSection === "overview" && (
              <>
<section className="mb-6 overflow-hidden rounded-[1.6rem] border border-white bg-gradient-to-br from-white via-white to-[#EAF5EF] p-6 shadow-[0_16px_45px_rgba(17,54,39,0.07)] sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    {sw ? "Duka lako" : "Your store"}
                  </p>
                  <h2 className="mt-2 text-2xl font-extrabold text-gray-900">
                    {seller.shop_name}
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {seller.location} {seller.phone ? `· ${seller.phone}` : ""}
                  </p>
                </div>

                <span className={`rounded-full px-4 py-2 text-xs font-bold ${
                  approved
                    ? "bg-green-100 text-green-700"
                    : pending
                      ? "bg-amber-100 text-amber-700"
                      : "bg-red-100 text-red-700"
                }`}>
                  {approved
                    ? (sw ? "IMEIDHINISHWA" : "APPROVED")
                    : pending
                      ? (sw ? "INASUBIRI IDHINI" : "PENDING APPROVAL")
                      : seller.status.toUpperCase()}
                </span>
              </div>

              {pending && (
                <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                  {sw
                    ? "Ombi lako la kujiunga limepokelewa. Timu ya GAMORA inakagua taarifa zako. Utaweza kuongeza bidhaa baada ya kuidhinishwa."
                    : "Your seller application has been received. GAMORA is reviewing your details. You can submit products after approval."}
                </div>
              )}

              {!approved && !pending && (
                <div className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {sw
                    ? "Akaunti yako ya muuzaji haijaidhinishwa. Wasiliana na GAMORA kwa msaada."
                    : "Your seller account is not approved. Please contact GAMORA for assistance."}
                </div>
              )}
            </section>
              </>
            )}

            {activeSection === "store-settings" && (
              <>
<section id="store-settings" className="mb-6 scroll-mt-24 rounded-xl border bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    {sw ? "Mipangilio ya Duka" : "Store Settings"}
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {sw
                      ? "Sasisha taarifa za biashara yako."
                      : "Update your store and business contact information."}
                  </p>
                </div>

                {!editingProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileForm({
                        shop_name: seller.shop_name || "",
                        owner_name: seller.owner_name || "",
                        phone: seller.phone || "",
                        business_contact_email: seller.business_contact_email || "",
                        location: seller.location || "",
                      });
                      setProfileMessage("");
                      setEditingProfile(true);
                    }}
                    className="rounded-lg border border-[#0F766E] px-4 py-2 text-sm font-bold text-[#0F766E] hover:bg-teal-50"
                  >
                    {sw ? "Hariri Taarifa" : "Edit Profile"}
                  </button>
                )}
              </div>

              {profileMessage && (
                <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800">
                  {profileMessage}
                </div>
              )}

              {editingProfile && (
                <form onSubmit={saveProfile} className="mt-5 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-sm font-semibold text-gray-700">
                        {sw ? "Jina la duka" : "Store Name"}
                      </span>
                      <input
                        required
                        minLength={2}
                        maxLength={120}
                        value={profileForm.shop_name}
                        onChange={(e) => setProfileForm({ ...profileForm, shop_name: e.target.value })}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#0F766E]"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-sm font-semibold text-gray-700">
                        {sw ? "Jina la mmiliki" : "Owner Name"}
                      </span>
                      <input
                        required
                        maxLength={120}
                        value={profileForm.owner_name}
                        onChange={(e) => setProfileForm({ ...profileForm, owner_name: e.target.value })}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#0F766E]"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-sm font-semibold text-gray-700">
                        {sw ? "Namba ya simu" : "Phone Number"}
                      </span>
                      <input
                        required
                        type="tel"
                        value={profileForm.phone}
                        onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#0F766E]"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-sm font-semibold text-gray-700">
                        {sw ? "Email ya biashara" : "Business Contact Email"}
                      </span>
                      <input
                        required
                        type="email"
                        maxLength={320}
                        value={profileForm.business_contact_email}
                        onChange={(e) => setProfileForm({ ...profileForm, business_contact_email: e.target.value })}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#0F766E]"
                      />
                    </label>

                    <label className="block sm:col-span-2">
                      <span className="mb-1 block text-sm font-semibold text-gray-700">
                        {sw ? "Eneo la biashara" : "Business Location"}
                      </span>
                      <input
                        required
                        maxLength={200}
                        value={profileForm.location}
                        onChange={(e) => setProfileForm({ ...profileForm, location: e.target.value })}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#0F766E]"
                      />
                    </label>
                  </div>

                  <p className="text-xs text-gray-500">
                    {sw
                      ? "Email ya kuingia kwenye akaunti yako haibadilishwi hapa."
                      : "Your account login email cannot be changed here."}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0D6B63] disabled:opacity-50"
                    >
                      {savingProfile
                        ? (sw ? "Inahifadhi..." : "Saving...")
                        : (sw ? "Hifadhi Mabadiliko" : "Save Changes")}
                    </button>
                    <button
                      type="button"
                      disabled={savingProfile}
                      onClick={() => {
                        setEditingProfile(false);
                        setProfileMessage("");
                      }}
                      className="rounded-lg border px-5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      {sw ? "Ghairi" : "Cancel"}
                    </button>
                  </div>
                </form>
              )}
            </section>
              </>
            )}

            {activeSection === "overview" && (
              <>
<section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  label: sw ? "Bidhaa Zote" : "Total Products",
                  value: products.length,
                },
                {
                  label: sw ? "Zilizoidhinishwa" : "Approved Products",
                  value: products.filter((p) => p.approval_status === "approved").length,
                },
                {
                  label: sw ? "Zinazosubiri" : "Pending Products",
                  value: products.filter((p) => p.approval_status === "pending").length,
                },
                {
                  label: sw ? "Jumla ya Mauzo" : "Total Sales",
                  value: `TZS ${Number(seller.total_sales || 0).toLocaleString("en-TZ")}`,
                },
              ].map((item, index) => (
                <article key={item.label} className={`group relative isolate overflow-hidden rounded-[1.5rem] border p-5 shadow-[0_14px_38px_rgba(18,48,35,0.07)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_22px_48px_rgba(18,48,35,0.13)] ${
                  [
                    "border-emerald-100 bg-gradient-to-br from-[#E0F6E9] via-white to-[#C9EED8]",
                    "border-sky-100 bg-gradient-to-br from-[#E4F2FF] via-white to-[#D6E9FF]",
                    "border-amber-100 bg-gradient-to-br from-[#FFF2D9] via-white to-[#FFE6B7]",
                    "border-violet-100 bg-gradient-to-br from-[#F0E9FF] via-white to-[#E4D9FF]"
                  ][index]
                }`}>
                  <div className="pointer-events-none absolute -right-8 -top-10 -z-10 h-32 w-32 rounded-full bg-white/70 blur-2xl transition duration-500 group-hover:scale-150" />
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#60766B]">{item.label}</p>
                  <p className="mt-4 break-words text-2xl font-black tracking-tight text-[#102D22] sm:text-3xl">{item.value}</p>
                </article>
              ))}
            </section>
              </>
            )}

            {approved && activeSection === "orders" && (
              <section id="orders" className="mb-6 overflow-hidden rounded-[1.6rem] border border-white bg-white p-5 shadow-[0_16px_45px_rgba(17,54,39,0.07)] sm:p-7">
                <div className="flex cursor-pointer list-none items-center justify-between gap-3">
                  <span className="text-lg font-bold text-gray-900">
                    {sw ? "Oda Zangu" : "My Orders"}
                  </span>
                  <span className="text-xl text-[#0F766E] transition-transform">⌄</span>
                </div>
                <div className="mt-4">
                  <SellerOrdersPanel compact />
                </div>
              </section>
            )}

            {activeSection === "upgrade-plan" && (
              <>
<section
              id="upgrade-plan"
              className="mb-6 scroll-mt-24 overflow-hidden rounded-[1.75rem] border border-[#E2EDE6] bg-gradient-to-br from-white via-white to-[#F2F8F4] p-6 shadow-[0_18px_55px_rgba(12,55,37,0.09)] ring-1 ring-emerald-950/[0.02] sm:p-8"
            >
              <div className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#092F25] via-[#10543D] to-[#147451] p-5 text-white shadow-[0_12px_28px_rgba(9,47,37,0.20)] sm:p-6">
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                    {sw ? "Mpango wa Usajili" : "Subscription Plan"}
                  </h2>
                  <p className="mt-1.5 text-sm text-emerald-50/80">
                    {sw
                      ? "Angalia hali ya usajili wa duka lako na taarifa za muda wake."
                      : "View your store subscription status and validity details."}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`rounded-full border border-white/20 px-4 py-2 text-xs font-extrabold uppercase tracking-wider shadow-sm ${subscriptionTone}`}>
                    {subscriptionLabel[subscriptionStatus] || subscriptionStatus}
                  </span>
                  <span className="text-xl text-[#0F766E] transition-transform">⌄</span>
                </div>
              </div>
              <div className="mt-6 border-t border-[#E6EFE9] pt-6">

              <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <div className="group relative overflow-hidden rounded-2xl border border-[#E5EEE8] bg-white p-5 shadow-[0_5px_18px_rgba(15,55,38,0.045)] transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-[0_12px_28px_rgba(15,55,38,0.09)]">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {sw ? "Jina la Mpango" : "Plan Name"}
                  </p>
                  <p className="mt-3 text-lg font-extrabold tracking-tight text-[#123D2E]">
                    {subscription?.plan_name || (subscriptionStatus === "not_required"
                      ? (sw ? "Hakuna malipo yanayohitajika" : "No subscription required")
                      : (sw ? "Hakuna mpango uliowekwa" : "No plan assigned"))}
                  </p>
                </div>

                <div className="group relative overflow-hidden rounded-2xl border border-[#E5EEE8] bg-white p-5 shadow-[0_5px_18px_rgba(15,55,38,0.045)] transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-[0_12px_28px_rgba(15,55,38,0.09)]">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {sw ? "Tarehe ya Kuanza" : "Start Date"}
                  </p>
                  <p className="mt-3 text-lg font-extrabold tracking-tight text-[#123D2E]">
                    {formatSubscriptionDate(subscription?.starts_at)}
                  </p>
                </div>

                <div className="group relative overflow-hidden rounded-2xl border border-[#E5EEE8] bg-white p-5 shadow-[0_5px_18px_rgba(15,55,38,0.045)] transition duration-200 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-[0_12px_28px_rgba(15,55,38,0.09)]">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {sw ? "Tarehe ya Mwisho" : "End Date"}
                  </p>
                  <p className="mt-3 text-lg font-extrabold tracking-tight text-[#123D2E]">
                    {formatSubscriptionDate(subscription?.ends_at)}
                  </p>
                </div>
              </div>

              {subscription && (
                <div className="mt-5 overflow-hidden rounded-2xl border border-[#DCEBE1] bg-gradient-to-br from-white to-[#F3F9F5] p-5 shadow-[0_7px_22px_rgba(15,55,38,0.05)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-gray-900">
                        {sw ? "Matumizi ya Bidhaa" : "Product Usage"}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        {sw
                          ? "Bidhaa zote zinahesabiwa, hata zinazosubiri kuidhinishwa."
                          : "All products count, including those awaiting approval."}
                      </p>
                    </div>
                    <p className="rounded-xl bg-[#E5F3EA] px-4 py-2 text-xl font-black tracking-tight text-[#08734B]">
                      {products.length} / {subscription.product_limit == null
                        ? (sw ? "Bila kikomo" : "Unlimited")
                        : subscription.product_limit}
                    </p>
                  </div>

                  {subscription.product_limit != null && (
                    <>
                      <div className="mt-4 h-3 overflow-hidden rounded-full bg-[#E5EEE8] ring-1 ring-[#DCE9E0]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            products.length >= subscription.product_limit
                              ? "bg-gradient-to-r from-amber-400 to-orange-500"
                              : "bg-gradient-to-r from-[#0C6847] to-[#22A06B]"
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              (products.length / Math.max(1, subscription.product_limit)) * 100
                            )}%`,
                          }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-gray-500">
                        {products.length >= subscription.product_limit
                          ? (sw
                              ? "Umefikia kikomo cha bidhaa. Boresha mpango kuongeza bidhaa."
                              : "You have reached your product limit. Upgrade your plan to add more.")
                          : (sw
                              ? `Una nafasi ya kuongeza bidhaa ${subscription.product_limit - products.length}.`
                              : `You can add ${subscription.product_limit - products.length} more product(s).`)}
                      </p>
                    </>
                  )}
                </div>
              )}

              {subscription && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5EEE8] bg-white p-5 shadow-sm">
                  <p className="text-sm text-gray-600">
                    {sw ? "Muda wa nyongeza (Grace Period):" : "Grace Period:"}
                    <strong className="ml-2 text-gray-900">
                      {Number(subscription.grace_period_days || 0)} {sw ? "siku" : "days"}
                    </strong>
                  </p>
                  {subscription.notes && (
                    <p className="mt-2 text-sm text-gray-500">{subscription.notes}</p>
                  )}
                </div>
              )}

              {subscriptionStatus === "expired" ||
              subscriptionStatus === "required" ||
              subscriptionStatus === "cancelled" ? (
                <div className="mt-5 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-5 shadow-sm">
                  <p className="text-sm font-bold text-amber-900">
                    {sw ? "Unahitaji kuhuisha usajili wako" : "Subscription renewal required"}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-amber-800">
                    {sw
                      ? "Wasiliana na timu ya Gamora Online ili kupata maelekezo ya kuboresha au kuhuisha mpango wako."
                      : "Contact the Gamora Online team for assistance with upgrading or renewing your subscription."}
                  </p>
                  <a
                    href="https://wa.me/255798555221"
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0D6B63]"
                  >
                    {sw ? "Wasiliana nasi" : "Contact Gamora Online"}
                  </a>
                </div>
              ) : subscriptionStatus === "pending" ? (
                <p className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
                  {sw
                    ? "Usajili wako unasubiri kuthibitishwa na uongozi wa Gamora Online."
                    : "Your subscription is awaiting confirmation by Gamora Online administration."}
                </p>
              ) : subscriptionStatus === "active" ? (
                <p className="mt-5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-green-50 p-5 text-sm font-medium text-emerald-800 shadow-sm">
                  {sw
                    ? "Usajili wako unatumika. Asante kwa kutumia Gamora Online."
                    : "Your subscription is active. Thank you for using Gamora Online."}
                </p>
              ) : subscriptionStatus === "not_required" ? (
                <p className="mt-5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-green-50 p-5 text-sm font-medium text-emerald-800 shadow-sm">
                  {sw
                    ? "Kwa sasa akaunti yako haihitaji malipo ya usajili."
                    : "Your account does not currently require a paid subscription."}
                </p>
              ) : null}

              <SellerBillingPanel sw={sw} />
              </div>
            </section>
              </>
            )}

            {activeSection === "products" && (
              <>
<section id="products" className="scroll-mt-24 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    {sw ? "Bidhaa Zangu" : "My Products"}
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {sw ? "Bidhaa ulizowasilisha kwenye GAMORA." : "Products submitted to GAMORA."}
                  </p>
                </div>
                <span className="text-xl text-[#0F766E] transition-transform">⌄</span>
              </div>

              <div className="mt-6 border-t border-[#E6EFE9] pt-6">
                {approved && (
                  <div className="mb-5 flex justify-end">
                    <Link
                      href="/seller/products/new"
                      className="rounded-xl bg-gradient-to-r from-[#0A382B] to-[#117453] px-5 py-3 text-sm font-extrabold text-white shadow-[0_9px_22px_rgba(10,75,52,0.20)] transition hover:-translate-y-0.5 hover:shadow-lg"
                    >
                      + {sw ? "Ongeza Bidhaa" : "Add Product"}
                    </Link>
                  </div>
                )}

              {products.length === 0 ? (
                <div className="mt-6 rounded-lg bg-gray-50 p-8 text-center text-sm text-gray-500">
                  {sw ? "Bado hujawasilisha bidhaa." : "You have not submitted any products yet."}
                </div>
              ) : (
                <div className="mt-6 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-sm">
                    <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
                      <tr>
                        <th className="px-4 py-3">{sw ? "Bidhaa" : "Product"}</th>
                        <th className="px-4 py-3">{sw ? "Bei" : "Price"}</th>
                        <th className="px-4 py-3">{sw ? "Stock" : "Stock"}</th>
                        <th className="px-4 py-3">{sw ? "Hali" : "Status"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {products.map((product) => (
                        <tr key={product.id}>
                          <td className="px-4 py-4 font-semibold text-gray-800">
                            {product.name}
                          </td>
                          <td className="px-4 py-4">
                            TZS {Number(product.price).toLocaleString("en-TZ")}
                          </td>
                          <td className="px-4 py-4">{product.stock}</td>
                          <td className="px-4 py-4">
                            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
                              {product.approval_status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </div>
            </section>
              </>
            )}

            {activeSection === "support" && (
              <>
<section
              id="support"
              className="group mt-6 scroll-mt-24 rounded-xl border border-gray-200 bg-white p-6 shadow-sm"
            >
              <div className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    {sw ? "Msaada wa Gamora Online" : "Gamora Online Support"}
                  </h2>
                  <p className="mt-1 text-sm text-gray-500">
                    {sw
                      ? "Timu yetu ipo tayari kukusaidia kuhusu duka, bidhaa, oda na usajili."
                      : "Our team is ready to assist with your store, products, orders and subscription."}
                  </p>
                </div>
                <span className="text-xl text-[#0F766E] transition-transform">⌄</span>
              </div>
              <div className="mt-6 border-t border-[#E6EFE9] pt-6">

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <a
                  href="https://wa.me/255798555221"
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-gray-200 p-4 transition hover:border-[#0F766E] hover:bg-[#F0F8F5]"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">WhatsApp</p>
                  <p className="mt-2 font-bold text-[#0F766E]">+255 798 555 221</p>
                  <p className="mt-1 text-xs text-gray-500">
                    {sw ? "Tuma ujumbe kwa timu yetu" : "Chat with our support team"}
                  </p>
                </a>

                <a
                  href="mailto:officialgamoraonline@gmail.com"
                  className="rounded-lg border border-gray-200 p-4 transition hover:border-[#0F766E] hover:bg-[#F0F8F5]"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Email</p>
                  <p className="mt-2 break-all font-bold text-[#0F766E]">
                    officialgamoraonline@gmail.com
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    {sw ? "Tutumie barua pepe" : "Send us an email"}
                  </p>
                </a>
              </div>

              <div className="mt-4 rounded-lg bg-gray-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {sw ? "Ofisi" : "Office"}
                </p>
                <p className="mt-2 text-sm font-semibold text-gray-800">
                  Gamora Online, Kariakoo, Dar es Salaam, Tanzania
                </p>
              </div>
            </div>
            </section>
              </>
            )}

          </>
        )}
      </div>
        </div>
      </div>
    </main>
  );
}
