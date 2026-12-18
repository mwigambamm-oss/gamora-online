"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/components/providers/LanguageProvider";

type Mode = "login" | "register" | "forgot";
type SellerRegistration = {
  first_name: string;
  last_name: string;
  email: string;
  business_contact_email: string;
  shop_name: string;
  owner_name: string;
  phone: string;
  location: string;
};

const PENDING_SELLER_REGISTRATION_KEY = "gamora_pending_seller_registration";

export default function SellerAccessPage() {
  const router = useRouter();
  const { language, setLanguage } = useLanguage();
  const sw = language === "sw";

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [shopName, setShopName] = useState("");
  const [businessContactEmail, setBusinessContactEmail] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [sellerMissing, setSellerMissing] = useState(false);
  const [registrationComplete, setRegistrationComplete] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submitSellerProfile(registration: SellerRegistration) {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/seller/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shop_name: registration.shop_name,
          business_contact_email: registration.business_contact_email,
          owner_name: registration.owner_name,
          phone: registration.phone,
          location: registration.location,
        }),
      });
      const result = await response.json();

      if (!response.ok) {
        setError(result.error || "Seller registration could not be completed.");
        return false;
      }

      window.localStorage.removeItem(PENDING_SELLER_REGISTRATION_KEY);
      setSellerMissing(false);
      setRegistrationComplete(true);
      setMessage(
        sw
          ? "Usajili wa duka umewasilishwa. Timu ya GAMORA itakagua ombi lako kabla ya kuanza kuuza."
          : "Seller registration submitted. GAMORA must approve your application before you can start selling."
      );
      return true;
    } catch {
      setError("Unable to connect. Your registration details are saved; please retry.");
      return false;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const requestedMode = params.get("mode");
    const initialMode: Mode = requestedMode === "register" || requestedMode === "forgot"
      ? requestedMode
      : "login";
    setMode(initialMode);

    async function checkSessionAndSeller() {
      // Password recovery must work without an existing login session.
      if (initialMode === "forgot") {
        setChecking(false);
        return;
      }

      try {
        const { data, error: userError } = await supabase.auth.getUser();
        if (!active) return;

        const user = data.user;

        // No existing session is normal when opening the Seller Login page.
        if (
          userError?.name === "AuthSessionMissingError" ||
          (!userError && !user)
        ) {
          setChecking(false);
          return;
        }

        if (userError) {
          setError(userError.message);
          setChecking(false);
          return;
        }

        if (!user) {
          setChecking(false);
          return;
        }

        setHasSession(true);
        setEmail(user.email || "");
        setFirstName(user.user_metadata?.first_name || "");
        setLastName(user.user_metadata?.last_name || "");

        const response = await fetch("/api/seller/profile", { cache: "no-store" });
        const result = await response.json();
        if (!active) return;

        if (response.status === 401) {
          setHasSession(false);
          setChecking(false);
          return;
        }

        if (!response.ok) {
          setError(result.error || "Unable to check seller registration.");
          setChecking(false);
          return;
        }

        if (
          !Object.prototype.hasOwnProperty.call(result, "seller") ||
          (result.seller !== null && typeof result.seller !== "object")
        ) {
          setError("Unable to check seller registration.");
          setChecking(false);
          return;
        }

        if (result.seller) {
          router.replace("/seller");
          return;
        }

        setSellerMissing(true);
        if (initialMode === "register") {
          try {
            const saved = window.localStorage.getItem(PENDING_SELLER_REGISTRATION_KEY);
            const registration = saved ? JSON.parse(saved) as SellerRegistration : null;
            if (registration && registration.email.toLowerCase() === (user.email || "").toLowerCase()) {
              setFirstName(registration.first_name);
              setLastName(registration.last_name);
              setShopName(registration.shop_name);
              setBusinessContactEmail(registration.business_contact_email || registration.email || "");
              setOwnerName(registration.owner_name);
              setPhone(registration.phone);
              setLocation(registration.location);
              setChecking(false);
              await submitSellerProfile(registration);
              return;
            }
          } catch {
            setError("Unable to restore your saved seller registration. Please enter the business details again.");
          }
        } else {
          setMessage(
            sw
              ? "Akaunti hii haijasajiliwa kama akaunti ya muuzaji. Tumia kiungo hapa chini kujiandikisha."
              : "This account is not registered as a seller. Use the link below to register as a seller."
          );
        }
        setChecking(false);
      } catch {
        if (!active) return;
        setError("Unable to check your seller account. Please try again.");
        setChecking(false);
      }
    }

    checkSessionAndSeller();

    return () => {
      active = false;
    };
  }, [router]);

  function changeMode(next: Mode) {
    setMode(next);
    setError("");
    setMessage("");
    setSellerMissing(false);
    setRegistrationComplete(false);
    setPassword("");
    setConfirmPassword("");
    setOtp("");
    setOtpSent(false);
    setOtpVerified(false);
    setResendSeconds(0);
    window.history.replaceState(null, "", `/seller/access?mode=${next}`);
  }

  useEffect(() => {
    if (resendSeconds <= 0) return;

    const timer = window.setTimeout(() => {
      setResendSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  async function resendOtp() {
    if (loading || resendSeconds > 0) return;

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError(sw ? "Weka email sahihi." : "Enter a valid email address.");
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
      if (error) throw error;

      setOtp("");
      setResendSeconds(60);
      setMessage(sw
        ? "OTP mpya imetumwa kwenye email yako."
        : "A new OTP has been sent to your email.");
    } catch (err) {
      setError(err instanceof Error ? err.message : (sw ? "OTP haikutumwa." : "Unable to resend OTP."));
    } finally {
      setLoading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSellerMissing(false);

    const cleanEmail = email.trim().toLowerCase();

    if (mode === "login") {
      if (!cleanEmail || !password) {
        setError(sw ? "Weka email na nenosiri." : "Enter your email and password.");
        return;
      }

      setLoading(true);
      try {
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (loginError) {
          setError(sw ? "Email au nenosiri si sahihi." : "Incorrect email or password.");
          return;
        }

        setHasSession(true);
        const response = await fetch("/api/seller/profile", { cache: "no-store" });
        const result = await response.json();

        if (response.status === 401) {
          setError(sw ? "Ingia tena ili kuendelea." : "Please sign in again to continue.");
          return;
        }
        if (!response.ok) {
          setError(result.error || "Unable to check seller registration.");
          return;
        }
        if (
          !Object.prototype.hasOwnProperty.call(result, "seller") ||
          (result.seller !== null && typeof result.seller !== "object")
        ) {
          setError("Unable to check seller registration.");
          return;
        }
        if (result.seller) {
          router.replace("/seller");
          return;
        }

        setSellerMissing(true);
        setMessage(
          sw
            ? "Akaunti hii haijasajiliwa kama akaunti ya muuzaji. Tumia kiungo hapa chini kujiandikisha."
            : "This account is not registered as a seller. Use the link below to register as a seller."
        );
      } catch {
        setError("Unable to check seller registration. Please try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === "register") {
      if (!shopName.trim() || !businessContactEmail.trim() || !phone.trim() || !location.trim()) {
        setError(sw ? "Jaza jina la duka, simu na eneo." : "Enter your business name, phone number and location.");
        return;
      }

      if (!hasSession && (!firstName.trim() || !lastName.trim() || !cleanEmail || !password || !confirmPassword)) {
        setError(sw ? "Jaza taarifa zote za akaunti." : "Complete all account details.");
        return;
      }

      if (!hasSession && password.length < 8) {
        setError(sw ? "Nenosiri liwe na angalau herufi 8." : "Password must contain at least 8 characters.");
        return;
      }

      if (!hasSession && password !== confirmPassword) {
        setError(sw ? "Manenosiri hayalingani." : "Passwords do not match.");
        return;
      }

      const registration: SellerRegistration = {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: cleanEmail || email.trim().toLowerCase(),
        shop_name: shopName.trim(),
        business_contact_email: businessContactEmail.trim().toLowerCase(),
        owner_name: ownerName.trim(),
        phone: phone.trim(),
        location: location.trim(),
      };

      window.localStorage.setItem(PENDING_SELLER_REGISTRATION_KEY, JSON.stringify(registration));

      if (hasSession) {
        await submitSellerProfile(registration);
        return;
      }

      setLoading(true);
      const { data, error: registerError } = await supabase.auth.signUp({
        email: registration.email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/seller/access?mode=register`,
          data: {
            first_name: registration.first_name,
            last_name: registration.last_name,
            account_type: "seller",
          },
        },
      });
      setLoading(false);

      if (registerError) {
        setError(registerError.message);
        return;
      }

      if (data.session) {
        setHasSession(true);
        await submitSellerProfile(registration);
        return;
      }

      setMessage(
        sw
          ? "Akaunti imetengenezwa. Thibitisha email yako. Ukirudi hapa, taarifa za duka zitawasilishwa kwa kutumia akaunti yako."
          : "Your account was created. Confirm your email; when you return here, your saved business details will be submitted using your signed-in account."
      );
      return;
    }

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError(sw ? "Weka email sahihi." : "Enter a valid email address.");
      return;
    }

    setLoading(true);
    try {
      if (!otpSent) {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
        if (error) throw error;

        setOtpSent(true);
        setResendSeconds(60);
        setMessage(sw
          ? "OTP ya tarakimu 8 imetumwa kwenye email yako."
          : "An 8-digit OTP has been sent to your email.");
        return;
      }

      if (!otpVerified) {
        if (!/^\d{8}$/.test(otp.trim())) {
          setError(sw ? "Weka OTP sahihi ya tarakimu 8." : "Enter a valid 8-digit OTP.");
          return;
        }

        const { data, error } = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: otp.trim(),
          type: "recovery",
        });

        if (error) throw error;
        if (!data.session) {
          throw new Error(sw ? "OTP haijafungua session. Jaribu tena." : "OTP verification did not create a session. Please try again.");
        }

        setOtpVerified(true);
        setMessage(sw
          ? "OTP imethibitishwa. Weka nenosiri jipya."
          : "OTP verified. Enter your new password.");
        return;
      }

      const strongPassword =
        password.length >= 12 &&
        /[a-z]/.test(password) &&
        /[A-Z]/.test(password) &&
        /\d/.test(password) &&
        /[^A-Za-z0-9]/.test(password);

      if (!strongPassword) {
        setError(sw
          ? "Nenosiri liwe na angalau herufi 12, herufi kubwa na ndogo, namba moja na alama maalumu (mfano @, # au !)."
          : "Use at least 12 characters, including uppercase and lowercase letters, a number, and a special character (e.g. @, # or !).");
        return;
      }

      if (password !== confirmPassword) {
        setError(sw ? "Manenosiri hayalingani." : "Passwords do not match.");
        return;
      }

      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      // End the recovery session and immediately show the sign-in form.
      await supabase.auth.signOut();

      setPassword("");
      setConfirmPassword("");
      setOtp("");
      setOtpSent(false);
      setOtpVerified(false);
      setResendSeconds(0);
      setShowPassword(false);
      setHasSession(false);
      setMode("login");
      setMessage(sw
        ? "Nenosiri limebadilishwa kikamilifu. Tafadhali ingia kwa kutumia email yako na nenosiri jipya."
        : "Your password has been changed successfully. Please sign in using your email and new password.");

      window.history.replaceState(null, "", "/seller/access?mode=login");
    } catch (err) {
      setError(err instanceof Error ? err.message : (sw ? "Hitilafu imetokea." : "Something went wrong."));
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white">
        <p className="text-sm text-gray-500">Loading...</p>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-7 shadow-sm sm:p-9">
        <div className="mb-7 flex justify-center">
          <Link href="/">
            <Image
              src="/gamora-logo.png"
              alt="GAMORA ONLINE"
              width={190}
              height={75}
              priority
              className="h-auto max-h-16 w-auto object-contain"
            />
          </Link>
        </div>

        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-gray-900">
            {sw ? "Seller Portal" : "Seller Portal"}
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            {mode === "login"
              ? (sw ? "Ingia kusimamia GAMORA ONLINE" : "Sign in to manage GAMORA ONLINE")
              : mode === "register"
                ? (sw ? "Fungua akaunti ya muuzaji" : "Create your seller account")
                : (sw ? "Badilisha nenosiri lako" : "Reset your password")}
          </p>
        </div>

        <div className="mb-6 flex justify-center gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => setLanguage("en")}
            className={`rounded px-3 py-1.5 ${!sw ? "bg-[#0F766E] text-white" : "bg-gray-100 text-gray-600"}`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLanguage("sw")}
            className={`rounded px-3 py-1.5 ${sw ? "bg-[#0F766E] text-white" : "bg-gray-100 text-gray-600"}`}
          >
            SW
          </button>
        </div>

        {mode === "login" && sellerMissing && (
          <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p>{message}</p>
            <button
              type="button"
              onClick={() => changeMode("register")}
              className="mt-3 inline-block font-bold text-[#0F766E] underline"
            >
              {sw ? "Jisajili kama muuzaji" : "Register as a seller"}
            </button>
          </div>
        )}

        {registrationComplete ? (
          <div className="space-y-4">
            {message && (
              <div role="status" className="rounded-lg bg-green-50 p-4 text-sm text-green-800">
                {message}
              </div>
            )}
            <Link
              href="/seller"
              className="block rounded-lg bg-[#0F766E] px-4 py-3 text-center font-bold text-white"
            >
              {sw ? "Fungua Seller Dashboard" : "Open Seller Dashboard"}
            </Link>
          </div>
        ) : (
        <form onSubmit={submit} className="space-y-4">
          {mode === "register" && !hasSession && (
            <>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Jina la kwanza" : "First name"}
                </label>
                <input
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Jina la mwisho" : "Last name"}
                </label>
                <input
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
            </>
          )}

          {mode === "register" && hasSession && (
            <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
              {sw ? "Akaunti iliyounganishwa:" : "Using your signed-in account:"} <strong>{email}</strong>
            </div>
          )}

          {(mode !== "register" || !hasSession) && <div>
            <label className="mb-1 block text-sm font-semibold text-gray-700">
              Email
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={mode === "forgot" && otpSent}
              autoComplete="email"
              placeholder="name@example.com"
              className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
            />
          </div>}

          {mode === "forgot" && otpSent && !otpVerified && (
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-700">
                {sw ? "OTP ya tarakimu 8" : "8-digit OTP"}
              </label>
              <input
                required
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 8))}
                placeholder="12345678"
                className="w-full rounded-lg border border-gray-300 px-3 py-3 text-center text-xl font-bold tracking-[0.4em] outline-none focus:border-[#0F766E]"
              />

              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-xs text-gray-500" aria-live="polite">
                  {resendSeconds > 0
                    ? (sw ? "Tuma OTP nyingine baada ya" : "Resend OTP in")
                    : (sw ? "Hujapokea OTP?" : "Didn't receive the OTP?")}
                  {resendSeconds > 0 && (
                    <span className="ml-1 font-semibold text-[#0F766E]">
                      {String(Math.floor(resendSeconds / 60)).padStart(2, "0")}:
                      {String(resendSeconds % 60).padStart(2, "0")}
                    </span>
                  )}
                </p>

                <button
                  type="button"
                  onClick={resendOtp}
                  disabled={loading || resendSeconds > 0}
                  className="shrink-0 rounded-lg border border-[#0F766E] px-3 py-2 text-xs font-bold text-[#0F766E] transition hover:bg-[#F0FDFA] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {loading
                    ? (sw ? "Inatuma..." : "Sending...")
                    : (sw ? "Tuma tena OTP" : "Resend OTP")}
                </button>
              </div>
            </div>
          )}

          {mode !== "forgot" && (mode !== "register" || !hasSession) && (
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-700">
                {sw ? "Nenosiri" : "Password"}
              </label>
              <div className="relative">
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 pr-16 outline-none focus:border-[#0F766E]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#0F766E]"
                >
                  {showPassword ? "HIDE" : "SHOW"}
                </button>
              </div>
            </div>
          )}

          {mode === "register" && !hasSession && (
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-700">
                {sw ? "Thibitisha nenosiri" : "Confirm password"}
              </label>
              <input
                required
                type={showPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
              />
            </div>
          )}

          {mode === "forgot" && otpVerified && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Nenosiri jipya" : "New password"}
                </label>
                <div className="relative">
                  <input
                    required
                    type={showPassword ? "text" : "password"}
                    minLength={12}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-gray-300 px-3 py-3 pr-16 outline-none focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#0F766E]"
                  >
                    {showPassword ? "HIDE" : "SHOW"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  {sw
                    ? "Tumia angalau herufi 12: herufi kubwa na ndogo, namba na alama maalumu."
                    : "Use at least 12 characters with uppercase and lowercase letters, a number, and a special character."}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Thibitisha nenosiri jipya" : "Confirm new password"}
                </label>
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  minLength={12}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>
          )}

          {mode === "register" && (
            <div className="space-y-4 border-t border-gray-100 pt-4">
              <h2 className="text-sm font-bold text-gray-900">
                {sw ? "Taarifa za biashara" : "Business details"}
              </h2>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Jina la duka/biashara *" : "Shop/business name *"}
                </label>
                <input
                  required
                  value={shopName}
                  onChange={(event) => setShopName(event.target.value)}
                  maxLength={100}
                  autoComplete="organization"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Barua pepe ya mawasiliano ya biashara *" : "Business contact email *"}
                </label>
                <input
                  required
                  type="email"
                  value={businessContactEmail}
                  onChange={(event) => setBusinessContactEmail(event.target.value)}
                  maxLength={320}
                  autoComplete="email"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Jina la mmiliki/mwasiliani" : "Owner/contact name"}
                </label>
                <input
                  value={ownerName}
                  onChange={(event) => setOwnerName(event.target.value)}
                  maxLength={120}
                  autoComplete="name"
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Namba ya simu *" : "Phone number *"}
                </label>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  maxLength={30}
                  autoComplete="tel"
                  placeholder="+255..."
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">
                  {sw ? "Eneo la biashara *" : "Business location *"}
                </label>
                <input
                  required
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                  maxLength={150}
                  autoComplete="address-level2"
                  placeholder={sw ? "Mfano: Dar es Salaam" : "e.g. Dar es Salaam"}
                  className="w-full rounded-lg border border-gray-300 px-3 py-3 outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>
          )}

          {mode === "login" && (
            <div className="text-right">
              <button
                type="button"
                onClick={() => changeMode("forgot")}
                className="text-sm font-medium text-[#0F766E] hover:underline"
              >
                {sw ? "Umesahau nenosiri?" : "Forgot Password?"}
              </button>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {message && !registrationComplete && !(mode === "login" && sellerMissing) && (
            <div role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-700">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#0F766E] px-4 py-3 font-bold text-white transition hover:bg-[#0D625B] disabled:opacity-60"
          >
            {loading
              ? (sw ? "Tafadhali subiri..." : "Please wait...")
              : mode === "login"
                ? (sw ? "Ingia" : "Sign In")
                : mode === "register"
                  ? (sw ? "Jisajili" : "Register")
                  : !otpSent
                    ? (sw ? "Tuma OTP" : "Send OTP")
                    : !otpVerified
                      ? (sw ? "Thibitisha OTP" : "Verify OTP")
                      : (sw ? "Hifadhi Nenosiri Jipya" : "Save New Password")}
          </button>
        </form>
        )}

        <div className="mt-6 border-t border-gray-100 pt-5 text-center text-sm">
          {mode === "login" ? (
            <p className="text-gray-600">
              {sw ? "Huna akaunti?" : "Don't have an account?"}{" "}
              <button
                type="button"
                onClick={() => changeMode("register")}
                className="font-bold text-[#0F766E] hover:underline"
              >
                {sw ? "Register" : "Register"}
              </button>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => changeMode("login")}
              className="font-semibold text-[#0F766E] hover:underline"
            >
              {sw ? "Rudi kwenye Login" : "Back to Sign In"}
            </button>
          )}
        </div>

        <div className="mt-5 text-center">
          <Link href="/" className="text-xs font-medium text-gray-500 hover:text-[#0F766E]">
            {sw ? "Rudi GAMORA ONLINE" : "Return to GAMORA ONLINE"}
          </Link>
        </div>
      </div>
    </main>
  );
}
