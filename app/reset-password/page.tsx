"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [returnPath, setReturnPath] = useState("/account");

  useEffect(() => {
    let mounted = true;

    async function verifyRecoveryLink() {
      const url = new URL(window.location.href);
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));

      const code = url.searchParams.get("code");
      const tokenHash =
        url.searchParams.get("token_hash") ||
        hashParams.get("token_hash");

      const recoveryType =
        url.searchParams.get("type") === "recovery" ||
        hashParams.get("type") === "recovery";

      const next = url.searchParams.get("next");

      if (next && next.startsWith("/") && !next.startsWith("//")) {
        setReturnPath(next);
      }

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (
          mounted &&
          event === "PASSWORD_RECOVERY" &&
          session
        ) {
          setReady(true);
          setChecking(false);
          setError("");
        }
      });

      try {
        if (code) {
          const { data, error } =
            await supabase.auth.exchangeCodeForSession(code);

          if (error) throw error;
          if (!data.session) throw new Error("Recovery session haikupatikana.");

          if (mounted) setReady(true);
        } else if (tokenHash) {
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });

          if (error) throw error;
          if (!data.session) throw new Error("Recovery session haikupatikana.");

          if (mounted) setReady(true);
        } else if (recoveryType) {
          const { data, error } = await supabase.auth.getSession();

          if (error) throw error;
          if (!data.session) {
            throw new Error(
              "Link haijathibitishwa au imekwisha muda. Omba password reset link mpya."
            );
          }

          if (mounted) setReady(true);
        } else {
          const { data, error } = await supabase.auth.getSession();

          if (error) throw error;

          if (data.session && hashParams.get("type") === "recovery") {
            if (mounted) setReady(true);
          } else {
            throw new Error(
              "Recovery link haijatambulika. Tafadhali omba link mpya ya kurejesha password."
            );
          }
        }
      } catch (err) {
        if (mounted) {
          setError(
            err instanceof Error
              ? err.message
              : "Imeshindikana kuthibitisha reset link."
          );
        }
      } finally {
        if (mounted) setChecking(false);
      }

      return () => subscription.unsubscribe();
    }

    let unsubscribe: (() => void) | undefined;

    verifyRecoveryLink().then((cleanup) => {
      if (typeof cleanup === "function") unsubscribe = cleanup;
    });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, []);

  async function updatePassword() {
    setError("");
    setMessage("");

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSaving(true);

    const { error } = await supabase.auth.updateUser({ password });

    setSaving(false);

    if (error) {
      setError(error.message);
      return;
    }

    setMessage("Password updated successfully.");

    setTimeout(() => {
      router.replace(returnPath);
    }, 1200);
  }

  return (
    <main className="min-h-screen bg-slate-50 p-5">
      <div className="mx-auto max-w-md rounded-xl border bg-white p-6">
        <h1 className="text-lg font-medium text-slate-800">
          Reset Password
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Weka password mpya ya akaunti yako ya GAMORA ONLINE.
        </p>

        {checking ? (
          <div className="mt-6 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
            Verifying password reset link...
          </div>
        ) : ready ? (
          <>
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password"
              autoComplete="new-password"
              className="mt-5 w-full rounded-lg border px-3 py-2 text-sm"
            />

            <input
              type={showPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              autoComplete="new-password"
              className="mt-3 w-full rounded-lg border px-3 py-2 text-sm"
            />

            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="mt-2 text-xs text-sky-700"
            >
              {showPassword ? "Hide password" : "Show password"}
            </button>

            <button
              type="button"
              onClick={updatePassword}
              disabled={saving}
              className="mt-4 w-full rounded-lg bg-sky-700 py-2.5 text-sm font-medium text-white disabled:opacity-60"
            >
              {saving ? "Updating..." : "Update Password"}
            </button>
          </>
        ) : null}

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-xs text-red-700">
            {error}
          </p>
        )}

        {message && (
          <p className="mt-4 rounded-lg bg-green-50 p-3 text-xs text-green-700">
            {message}
          </p>
        )}

        <a
          href={returnPath}
          className="mt-4 block text-center text-xs text-sky-700"
        >
          Back to Login
        </a>
      </div>
    </main>
  );
}
