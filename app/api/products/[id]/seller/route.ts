import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const productId = Number(id);

    if (!Number.isSafeInteger(productId) || productId <= 0) {
      return NextResponse.json({ error: "Invalid product." }, { status: 400 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !serviceKey) {
      return NextResponse.json(
        { error: "Seller information is unavailable." },
        { status: 500 }
      );
    }

    const supabase = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: product, error: productError } = await supabase
      .from("products")
      .select("vendor_id,approval_status")
      .eq("id", productId)
      .maybeSingle();

    if (productError) throw productError;

    if (!product || product.approval_status !== "approved") {
      return NextResponse.json({ seller: null }, { status: 404 });
    }

    // Products managed directly by Gamora administration belong to
    // the official Gamora Online store.
    if (!product.vendor_id) {
      return NextResponse.json({
        seller: {
          storeName: "Gamora Online",
          contactName: null,
          isOfficial: true,
          verified: true,
          phone: null,
          storeSlug: "official",
          vendorId: null,
        },
      });
    }

    const { data: vendor, error: vendorError } = await supabase
      .from("vendors")
      .select("id,user_id,business_name,contact_name,status")
      .eq("id", product.vendor_id)
      .maybeSingle();

    if (vendorError) throw vendorError;

    if (!vendor || vendor.status !== "active") {
      return NextResponse.json({ seller: null }, { status: 404 });
    }

    const { data: seller, error: sellerError } = await supabase
      .from("sellers")
      .select("shop_name,owner_name,phone,status")
      .eq("user_id", vendor.user_id)
      .maybeSingle();

    if (sellerError) throw sellerError;

    if (!seller || seller.status !== "approved") {
      return NextResponse.json({ seller: null }, { status: 404 });
    }

    return NextResponse.json({
      seller: {
        storeName: seller.shop_name || vendor.business_name || "Marketplace Seller",
        contactName: seller.owner_name || vendor.contact_name || null,
        isOfficial: false,
        verified: true,
        phone: seller.phone || null,
        storeSlug: vendor.id,
        vendorId: vendor.id,
      },
    });
  } catch (error) {
    console.error("Product seller API:", error);
    return NextResponse.json(
      { error: "Unable to load seller information." },
      { status: 500 }
    );
  }
}
