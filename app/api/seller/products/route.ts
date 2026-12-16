import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import {
  translateToSwahili,
  translateSpecificationsToSwahili,
} from "@/lib/translation/translate";

async function addTranslations(product: Record<string, any>) {
  const translated = { ...product };

  if (!process.env.OPENAI_API_KEY) return translated;

  const tasks = [
    ["name", "name_sw"],
    ["category", "category_sw"],
    ["description", "description_sw"],
  ];

  await Promise.all(
    tasks.map(async ([source, target]) => {
      if (!translated[source]?.trim()) return;

      try {
        translated[target] = await translateToSwahili(translated[source]);
      } catch (error) {
        console.error(`Translation failed for ${source}:`, error);
      }
    })
  );

  await Promise.all(
    ["colors", "sizes"].map(async (field) => {
      if (!translated[field]?.length) return;

      try {
        translated[`${field}_sw`] = await Promise.all(
          translated[field].map((value: string) =>
            translateToSwahili(value)
          )
        );
      } catch (error) {
        console.error(`Translation failed for ${field}:`, error);
      }
    })
  );

  if (Object.keys(translated.specifications).length > 0) {
    try {
      translated.specifications_sw =
        await translateSpecificationsToSwahili(
          translated.specifications
        );
    } catch (error) {
      console.error("Specifications translation failed:", error);
    }
  }

  return translated;
}

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();

    const { data: { user }, error: authError } =
      await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Please log in." }, { status: 401 });
    }

    const { data: seller, error: sellerError } = await supabase
      .from("sellers")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (sellerError) {
      return NextResponse.json({ error: sellerError.message }, { status: 500 });
    }

    if (!seller) {
      return NextResponse.json(
        { error: "Seller profile not found." },
        { status: 404 }
      );
    }

    if (seller.status !== "approved") {
      return NextResponse.json(
        { error: "Your seller account must be approved to access seller products." },
        { status: 403 }
      );
    }

    const { data: vendor, error: vendorError } = await supabase
      .from("vendors")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (vendorError) {
      return NextResponse.json({ error: vendorError.message }, { status: 500 });
    }

    if (!vendor) {
      return NextResponse.json(
        { error: "Vendor profile not found. Please contact support." },
        { status: 404 }
      );
    }

    if (vendor.status !== "active") {
      return NextResponse.json(
        { error: "Your vendor account is not active. Please contact support." },
        { status: 403 }
      );
    }

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("vendor_id", vendor.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ products: data || [], seller });
  } catch {
    return NextResponse.json(
      { error: "Unable to load seller products." },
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

    const { data: seller, error: sellerError } = await supabase
      .from("sellers")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (sellerError) {
      return NextResponse.json({ error: sellerError.message }, { status: 500 });
    }

    if (!seller || seller.status !== "approved") {
      return NextResponse.json(
        { error: "Your seller account must be approved before adding products." },
        { status: 403 }
      );
    }

    const { data: vendor, error: vendorError } = await supabase
      .from("vendors")
      .select("id, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (vendorError) {
      return NextResponse.json({ error: vendorError.message }, { status: 500 });
    }

    if (!vendor || vendor.status !== "active") {
      return NextResponse.json(
        { error: "Your vendor account is not active. Please contact support." },
        { status: 403 }
      );
    }

    const body = await request.json();

    const name = String(body.name || "").trim();
    const category = String(body.category || "").trim();
    const price = Number(body.price);
    const stock = Number(body.stock ?? 0);

    if (!name || !category || !Number.isFinite(price) || price <= 0) {
      return NextResponse.json(
        { error: "Product name, category and a valid price are required." },
        { status: 400 }
      );
    }

    if (!Number.isInteger(stock) || stock < 0) {
      return NextResponse.json(
        { error: "Stock must be a whole number greater than or equal to zero." },
        { status: 400 }
      );
    }

    const stringArray = (value: unknown): string[] =>
      Array.isArray(value)
        ? value.map((item) => String(item).trim()).filter(Boolean)
        : [];

    const images = stringArray(body.images);
    const videos = stringArray(body.videos);
    const colors = stringArray(body.colors);
    const sizes = stringArray(body.sizes);
    const features = stringArray(body.key_features);

    const specifications: Record<string, string> =
      body.specifications &&
      typeof body.specifications === "object" &&
      !Array.isArray(body.specifications)
        ? Object.fromEntries(
            Object.entries(body.specifications).map(([key, value]) => [
              String(key).trim(),
              String(value ?? "").trim(),
            ]).filter(([key, value]) => key && value)
          )
        : {};

    if (features.length) {
      specifications["Key Features"] = features.join("; ");
    }

    if (!images.length) {
      return NextResponse.json(
        { error: "Please upload at least one product image." },
        { status: 400 }
      );
    }

    const product: Record<string, any> = {
      name,
      category,
      price,
      old_price: Number(body.old_price) > 0 ? Number(body.old_price) : null,
      stock,
      description: String(body.description || "").trim(),
      image: images[0],
      images,
      videos,
      colors,
      sizes,
      specifications,
      weight_kg: Number(body.weight_kg) > 0 ? Number(body.weight_kg) : null,
      vendor_id: vendor.id,
      approval_status: "pending",
    };

    const translatedProduct = await addTranslations(product);

    const { data, error } = await supabase
      .from("products")
      .insert(translatedProduct)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ product: data }, { status: 201 });
  } catch (error) {
    console.error("Seller product submission error:", error);

    return NextResponse.json(
      { error: "Unable to submit product. Please try again." },
      { status: 500 }
    );
  }
}
