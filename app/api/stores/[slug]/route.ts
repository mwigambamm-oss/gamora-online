import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      return NextResponse.json({ error: "Store service unavailable." }, { status: 500 });
    }

    const db = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    let store: {
      id: string | null;
      name: string;
      contactName: string | null;
      phone: string | null;
      verified: boolean;
      official: boolean;
    };

    let productsQuery = db
      .from("products")
      .select("id,name,price,old_price,category,image,images,stock,discount")
      .eq("approval_status", "approved")
      .order("id", { ascending: false });

    if (slug === "official") {
      store = {
        id: null,
        name: "Gamora Online",
        contactName: null,
        phone: null,
        verified: true,
        official: true,
      };
      productsQuery = productsQuery.is("vendor_id", null);
    } else {
      const { data: vendor, error: vendorError } = await db
        .from("vendors")
        .select("id,user_id,business_name,contact_name,status")
        .eq("id", slug)
        .maybeSingle();

      if (vendorError) throw vendorError;
      if (!vendor || vendor.status !== "active") {
        return NextResponse.json({ error: "Store not found." }, { status: 404 });
      }

      const { data: seller, error: sellerError } = await db
        .from("sellers")
        .select("shop_name,owner_name,phone,status")
        .eq("user_id", vendor.user_id)
        .maybeSingle();

      if (sellerError) throw sellerError;
      if (!seller || seller.status !== "approved") {
        return NextResponse.json({ error: "Store not found." }, { status: 404 });
      }

      store = {
        id: vendor.id,
        name: seller.shop_name || vendor.business_name || "Marketplace Seller",
        contactName: seller.owner_name || vendor.contact_name || null,
        phone: seller.phone || null,
        verified: true,
        official: false,
      };
      productsQuery = productsQuery.eq("vendor_id", vendor.id);
    }

    const { data: products, error: productsError } = await productsQuery;
    if (productsError) throw productsError;

    return NextResponse.json({
      store,
      products: products || [],
    });
  } catch (error) {
    console.error("Storefront API:", error);
    return NextResponse.json({ error: "Unable to load this store." }, { status: 500 });
  }
}
