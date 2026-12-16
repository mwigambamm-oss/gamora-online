import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "crypto";
import { enforceRateLimit } from "@/lib/server/rate-limit";

export async function POST(request: Request) {
  try {
    const rate = await enforceRateLimit(request, "admin-password-recovery", 3, 3600);
    if (!rate.allowed) return NextResponse.json({ error: "Too many recovery attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
    const body = await request.json();

    const username = String(body.username || "").trim();
    const recoveryCode = String(body.recoveryCode || "").trim();
    const newPassword = String(body.newPassword || "");
    const confirmPassword = String(body.confirmPassword || "");

    if (
      !username ||
      !recoveryCode ||
      !newPassword ||
      !confirmPassword
    ) {
      return NextResponse.json(
        {
          error:
            "Username, recovery code and password fields are required.",
        },
        { status: 400 }
      );
    }

    const configuredCode =
      process.env.ADMIN_RECOVERY_CODE || "";

    if (!configuredCode) {
      console.error("ADMIN_RECOVERY_CODE is missing.");

      return NextResponse.json(
        {
          error: "Admin recovery is not configured.",
        },
        { status: 500 }
      );
    }

    const expectedCode = Buffer.from(configuredCode);
    const suppliedCode = Buffer.from(recoveryCode);
    if (expectedCode.length !== suppliedCode.length || !timingSafeEqual(expectedCode, suppliedCode)) {
      return NextResponse.json(
        {
          error: "Invalid recovery code.",
        },
        { status: 401 }
      );
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        {
          error:
            "New password must be at least 8 characters.",
        },
        { status: 400 }
      );
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        {
          error: "Passwords do not match.",
        },
        { status: 400 }
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) return NextResponse.json({ error: "Admin recovery is unavailable." }, { status: 503 });
    const adminClient = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    const {
      data: admin,
      error: lookupError,
    } = await adminClient
      .from("admin_credentials")
      .select("id, username")
      .eq("username", username)
      .maybeSingle();

    if (lookupError) {
      console.error(
        "Admin recovery lookup error:",
        lookupError
      );

      return NextResponse.json(
        {
          error: "Unable to verify admin account.",
        },
        { status: 500 }
      );
    }

    if (!admin) {
      return NextResponse.json(
        {
          error: "Admin account was not found.",
        },
        { status: 404 }
      );
    }

    const { data: credential, error: credentialError } = await adminClient
      .from("admin_credentials")
      .select("id")
      .eq("id", admin.id)
      .maybeSingle();

    if (credentialError || !credential) {
      console.error(
        "Admin recovery account verification failed:",
        credentialError
      );

      return NextResponse.json(
        {
          error: "Unable to save the new password.",
        },
        { status: 500 }
      );
    }

    const authAdmin = adminClient.auth.admin;
    const { data: users, error: usersError } = await authAdmin.listUsers({ page: 1, perPage: 1000 });
    if (usersError) throw usersError;
    const target = users.users.find((user) => user.email?.toLowerCase() === "officialgamoraonline@gmail.com");
    if (!target) return NextResponse.json({ error: "Admin authentication account was not found." }, { status: 404 });
    const { error: updateError } = await authAdmin.updateUserById(target.id, { password: newPassword });
    if (updateError) {
      console.error("Admin Auth password update failed:", updateError);
      return NextResponse.json({ error: "Unable to save the new password." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message:
        "Admin password changed successfully.",
    });
  } catch (error) {
    console.error(
      "Admin recovery error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Unable to process password recovery.",
      },
      { status: 500 }
    );
  }
}
