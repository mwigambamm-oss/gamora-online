import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { normalizeTanzaniaPhone } from "@/lib/security/marketplace-pricing.mjs";

function normalizeBusinessName(value: unknown) {
  return String(value || "").trim().toLocaleLowerCase();
}

function getSellerVendorMismatch(
  seller: { shop_name: string; status: string },
  vendor: { business_name: string; status: string }
) {
  if (normalizeBusinessName(seller.shop_name) !== normalizeBusinessName(vendor.business_name)) {
    return "Seller and vendor business names do not match. Please contact an administrator to reconcile these records.";
  }

  const expectedVendorStatus: Record<string, string> = {
    pending: "pending",
    approved: "active",
    rejected: "rejected",
    suspended: "suspended",
  };
  const expectedStatus = expectedVendorStatus[String(seller.status).toLowerCase()];

  if (!expectedStatus || String(vendor.status).toLowerCase() !== expectedStatus) {
    return "Seller and vendor statuses do not match. Please contact an administrator to reconcile these records.";
  }

  return null;
}

function sellerVendorConflict(message: string) {
  return NextResponse.json({ error: message }, { status: 409 });
}

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const { data, error } = await supabase
      .from("sellers")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ seller: data });
  } catch {
    return NextResponse.json(
      { error: "Unable to load seller profile." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    if (!user.email) {
      return NextResponse.json(
        { error: "A valid email address is required for seller registration." },
        { status: 400 }
      );
    }
    if (user.email.trim().toLowerCase() === "officialgamoraonline@gmail.com") {
      return NextResponse.json({ error: "The administrator account cannot register as a seller." }, { status: 403 });
    }

    const body = await request.json();

    const shopName = String(body.shop_name || "").trim();
    const businessContactEmail = String(body.business_contact_email || "").trim().toLowerCase();
    const ownerName = String(body.owner_name || "").trim();
    const phoneInput = String(body.phone || "").trim();
    const phone = normalizeTanzaniaPhone(phoneInput);
    const location = String(body.location || "").trim();

    if (!shopName || shopName.length < 2) {
      return NextResponse.json(
        { error: "Please enter a valid shop name." },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(businessContactEmail) || businessContactEmail.length > 320) {
      return NextResponse.json({ error: "Enter a valid business contact email." }, { status: 400 });
    }
    if (businessContactEmail === "officialgamoraonline@gmail.com") {
      return NextResponse.json({ error: "The administrator email cannot be used as a seller contact." }, { status: 403 });
    }

    if (!phone || !location) {
      return NextResponse.json(
        { error: "Enter a valid Tanzanian phone number and location." },
        { status: 400 }
      );
    }

    const [sellerLookup, vendorLookup] = await Promise.all([
      supabase
        .from("sellers")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("vendors")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);

    if (sellerLookup.error || vendorLookup.error) {
      return NextResponse.json(
        { error: sellerLookup.error?.message || vendorLookup.error?.message },
        { status: 500 }
      );
    }

    let seller = sellerLookup.data;
    let vendor = vendorLookup.data;
    let createdRecord = false;

    if (seller && vendor) {
      const mismatch = getSellerVendorMismatch(seller, vendor);
      if (mismatch) return sellerVendorConflict(mismatch);

      return NextResponse.json({ seller, vendor });
    }

    if (!seller && !vendor) {
      const { data, error } = await supabase
        .from("sellers")
        .insert({
          user_id: user.id,
          shop_name: shopName,
          business_contact_email: businessContactEmail,
          owner_name: ownerName || null,
          phone,
          email: user.email,
          location,
          status: "pending",
        })
        .select("*")
        .single();

      if (error) {
        // A concurrent request may have created either row under the unique user_id constraints.
        const [sellerRetry, vendorRetry] = await Promise.all([
          supabase.from("sellers").select("*").eq("user_id", user.id).maybeSingle(),
          supabase.from("vendors").select("*").eq("user_id", user.id).maybeSingle(),
        ]);

        if (sellerRetry.error || vendorRetry.error) {
          return NextResponse.json(
            { error: sellerRetry.error?.message || vendorRetry.error?.message },
            { status: 500 }
          );
        }

        seller = sellerRetry.data;
        vendor = vendorRetry.data;

        if (seller && vendor) {
          const mismatch = getSellerVendorMismatch(seller, vendor);
          if (mismatch) return sellerVendorConflict(mismatch);
          return NextResponse.json({ seller, vendor });
        }

        if (!seller && !vendor) {
          if (error.code === "23505") return sellerVendorConflict("This email, phone number or business name is already registered. Please sign in to the existing account or contact an administrator.");
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
      } else {
        seller = data;
        createdRecord = true;
      }
    }

    if (!seller && vendor) {
      if (
        String(vendor.status).toLowerCase() !== "pending" ||
        normalizeBusinessName(vendor.business_name) !== normalizeBusinessName(shopName)
      ) {
        return sellerVendorConflict(
          "An existing vendor record does not match this registration. Please contact an administrator to reconcile these records."
        );
      }

      const { data, error } = await supabase
        .from("sellers")
        .insert({
          user_id: user.id,
          shop_name: vendor.business_name,
          business_contact_email: businessContactEmail,
          owner_name: ownerName || null,
          phone,
          email: user.email,
          location,
          status: "pending",
        })
        .select("*")
        .single();

      if (error) {
        const { data: existing, error: retryError } = await supabase
          .from("sellers")
          .select("*")
          .eq("user_id", user.id)
          .maybeSingle();

        if (retryError || !existing) {
          return NextResponse.json(
            { error: retryError?.message || error.message },
            { status: 400 }
          );
        }

        seller = existing;
      } else {
        seller = data;
        createdRecord = true;
      }
    }

    if (seller && !vendor) {
      if (
        String(seller.status).toLowerCase() !== "pending" ||
        normalizeBusinessName(seller.shop_name) !== normalizeBusinessName(shopName)
      ) {
        return sellerVendorConflict(
          "An existing seller record does not match this registration. Please contact an administrator to reconcile these records."
        );
      }

      const { data, error } = await supabase
        .from("vendors")
        .insert({
          user_id: user.id,
          business_name: seller.shop_name,
          contact_name: seller.owner_name || ownerName || null,
          email: seller.business_contact_email || businessContactEmail || seller.email || user.email,
          phone: seller.phone || phone,
          status: "pending",
        })
        .select("*")
        .single();

      if (error) {
        // A retry can complete the missing counterpart without rewriting an existing vendor.
        const { data: existing, error: retryError } = await supabase
          .from("vendors")
          .select("*")
          .eq("user_id", user.id)
          .maybeSingle();

        if (retryError || !existing) {
          console.error("Seller vendor creation failed:", error);
          return NextResponse.json(
            {
              error: "Seller registration could not be completed. Please retry; existing records were not changed.",
            },
            { status: 500 }
          );
        }

        vendor = existing;
      } else {
        vendor = data;
        createdRecord = true;
      }
    }

    if (!seller || !vendor) {
      return NextResponse.json(
        { error: "Seller registration could not be completed. Please contact an administrator." },
        { status: 500 }
      );
    }

    const mismatch = getSellerVendorMismatch(seller, vendor);
    if (mismatch) return sellerVendorConflict(mismatch);

    return NextResponse.json(
      { seller, vendor },
      { status: createdRecord ? 201 : 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to register seller profile." },
      { status: 500 }
    );
  }
}
