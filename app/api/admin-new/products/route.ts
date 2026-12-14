
import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { translateToSwahili, translateSpecificationsToSwahili } from "@/lib/translation/translate";

async function getAdminDatabase() {
  const cookieStore = await cookies();

  const authClient = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Cookies may be managed by the proxy.
          }
        },
      },
    }
  );

  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser();

  if (
    authError ||
    user?.email?.toLowerCase() !== "officialgamoraonline@gmail.com"
  ) {
    return { error: "Unauthorized", status: 403 as const };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    return {
      error: "Server database configuration is missing.",
      status: 500 as const,
    };
  }

  return {
    database: createClient(url, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }),
  };
}



// Generate and persist missing Swahili product translations on the server.
async function addMissingProductTranslations(product: Record<string, any>) {
  const translated = { ...product };

  if (!process.env.OPENAI_API_KEY) {
    console.warn("Product saved without automatic translations: OPENAI_API_KEY is missing.");
    return translated;
  }

  async function translateField(source: string, target: string) {
    if (
      typeof translated[source] !== "string" ||
      !translated[source].trim() ||
      (typeof translated[target] === "string" && translated[target].trim())
    ) return;

    try {
      translated[target] = await translateToSwahili(translated[source]);
    } catch (error) {
      console.error(`Could not translate product field ${source}:`, error);
    }
  }

  async function translateArray(source: string, target: string) {
    if (
      !Array.isArray(translated[source]) ||
      translated[source].length === 0 ||
      (Array.isArray(translated[target]) && translated[target].length > 0)
    ) return;

    try {
      translated[target] = await Promise.all(
        translated[source].map(async (value: unknown) => {
          if (typeof value !== "string" || !value.trim()) return value;
          return translateToSwahili(value);
        })
      );
    } catch (error) {
      console.error(`Could not translate product field ${source}:`, error);
    }
  }

  await Promise.all([
    translateField("name", "name_sw"),
    translateField("category", "category_sw"),
    translateField("description", "description_sw"),
    translateArray("colors", "colors_sw"),
    translateArray("sizes", "sizes_sw"),
    (async () => {
      const source = translated.specifications;
      const target = translated.specifications_sw;

      if (
        !source ||
        typeof source !== "object" ||
        Array.isArray(source) ||
        Object.keys(source).length === 0 ||
        (target && typeof target === "object" && Object.keys(target).length > 0)
      ) return;

      try {
        translated.specifications_sw =
          await translateSpecificationsToSwahili(source);
      } catch (error) {
        console.error("Could not translate product specifications:", error);
      }
    })(),
  ]);

  return translated;
}

// ADD PRODUCT
export async function POST(request: Request) {
  try {
    const result = await getAdminDatabase();

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const body = await request.json();

    // One-time backfill for existing products, in batches of five.
    if (body.action === "translate-missing") {
      if (!process.env.OPENAI_API_KEY) {
        return NextResponse.json(
          { error: "OPENAI_API_KEY is not configured on the server." },
          { status: 500 }
        );
      }

      const afterId = Number(body.afterId ?? 0);
      const onlyId = body.productId == null ? null : Number(body.productId);

      if (
        !Number.isSafeInteger(afterId) || afterId < 0 ||
        (onlyId !== null && (!Number.isSafeInteger(onlyId) || onlyId < 1))
      ) {
        return NextResponse.json(
          { error: "Invalid product ID or pagination cursor." },
          { status: 400 }
        );
      }

      let productQuery = result.database
        .from("products")
        .select("*");

      if (onlyId !== null) {
        productQuery = productQuery.eq("id", onlyId);
      } else {
        productQuery = productQuery.gt("id", afterId);
      }

      const { data: rows, error: fetchError } = await productQuery
        .order("id", { ascending: true })
        .limit(100);

      if (fetchError) {
        return NextResponse.json(
          { error: fetchError.message },
          { status: 500 }
        );
      }

      const isMissing = (value: unknown) =>
        value === null || value === undefined ||
        value === "" ||
        (Array.isArray(value) && value.length === 0) ||
        (typeof value === "object" && !Array.isArray(value) &&
          value !== null && Object.keys(value).length === 0);

      const candidates = (rows || []).filter((row: Record<string, any>) =>
        (
          (row.name && isMissing(row.name_sw)) ||
          (row.category && isMissing(row.category_sw)) ||
          (row.description && isMissing(row.description_sw)) ||
          (Array.isArray(row.colors) && row.colors.length > 0 && isMissing(row.colors_sw)) ||
          (Array.isArray(row.sizes) && row.sizes.length > 0 && isMissing(row.sizes_sw)) ||
          (row.specifications && Object.keys(row.specifications).length > 0 &&
            isMissing(row.specifications_sw))
        )
      );

      const batch = candidates.slice(0, 5);
      const processed: number[] = [];
      const failed: { id: number; error: string }[] = [];

      for (const productRow of batch) {
        try {
          const translated = await addMissingProductTranslations(productRow);

          const translationUpdates: Record<string, any> = {};

          for (const field of [
            "name_sw",
            "category_sw",
            "description_sw",
            "colors_sw",
            "sizes_sw",
            "specifications_sw",
          ]) {
            if (!isMissing(productRow[field]) && isMissing(translated[field])) {
              continue;
            }

            if (
              translated[field] !== undefined &&
              JSON.stringify(translated[field]) !== JSON.stringify(productRow[field])
            ) {
              translationUpdates[field] = translated[field];
            }
          }

          if (Object.keys(translationUpdates).length > 0) {
            const { error: updateError } = await result.database
              .from("products")
              .update(translationUpdates)
              .eq("id", productRow.id);

            if (updateError) throw updateError;
          }

          processed.push(productRow.id);
        } catch (error) {
          console.error("Product translation backfill failed:", productRow.id, error);
          failed.push({
            id: productRow.id,
            error: error instanceof Error ? error.message : "Translation failed",
          });
        }
      }

      const nextAfterId =
        batch.length > 0
          ? batch[batch.length - 1].id
          : (rows && rows.length === 100 ? rows[rows.length - 1].id : null);

      return NextResponse.json({
        success: true,
        processed,
        failed,
        nextAfterId,
        scanned: rows?.length || 0,
        message: batch.length
          ? "Translation batch completed."
          : "No untranslated products found in this batch.",
      });
    }

    let product = body;
    product = await addMissingProductTranslations(product);

    if (
      !product.name ||
      !product.category ||
      !Number.isFinite(Number(product.price))
    ) {
      return NextResponse.json(
        { error: "Product name, category and valid price are required." },
        { status: 400 }
      );
    }

    const { data, error } = await result.database
      .from("products")
      .insert(product)
      .select("*")
      .single();

    if (error) {
      console.error("Admin product insert failed:", error);
      return NextResponse.json(
        { error: error.message },
        { status: 400 }
      );
    }

    return NextResponse.json({ data });
  } catch (error) {
    console.error("Admin product API failed:", error);
    return NextResponse.json(
      { error: "Unable to save product. Please try again." },
      { status: 500 }
    );
  }
}

// UPDATE PRODUCT AND STOCK
export async function PUT(request: Request) {
  try {
    const result = await getAdminDatabase();

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const body = await request.json();

    const productId = body.id ?? body.productId;
    const updates = body.product ?? body.updates;

    if (
      productId === undefined ||
      productId === null ||
      !/^\d+$/.test(String(productId))
    ) {
      return NextResponse.json(
        { error: "A valid product ID is required." },
        { status: 400 }
      );
    }

    if (
      !updates ||
      typeof updates !== "object" ||
      Array.isArray(updates) ||
      Object.keys(updates).length === 0
    ) {
      return NextResponse.json(
        { error: "Product update data is required." },
        { status: 400 }
      );
    }

    // Never allow the update payload to change the product ID.
    const { id, productId: ignoredId, ...rawUpdates } = updates;

    let safeUpdates = { ...rawUpdates };

    // Re-translate only English fields changed in this request.
    const translationPairs = [
      ["name", "name_sw"],
      ["category", "category_sw"],
      ["description", "description_sw"],
      ["colors", "colors_sw"],
      ["sizes", "sizes_sw"],
      ["specifications", "specifications_sw"],
    ];

    const fieldsToTranslate: Record<string, any> = {};

    for (const [source, target] of translationPairs) {
      if (
        Object.prototype.hasOwnProperty.call(safeUpdates, source) &&
        !Object.prototype.hasOwnProperty.call(safeUpdates, target)
      ) {
        fieldsToTranslate[source] = safeUpdates[source];
      }
    }

    if (Object.keys(fieldsToTranslate).length > 0) {
      const generated = await addMissingProductTranslations(fieldsToTranslate);

      for (const [, target] of translationPairs) {
        if (generated[target] !== undefined) {
          safeUpdates[target] = generated[target];
        }
      }
    }

    const { data, error } = await result.database
      .from("products")
      .update(safeUpdates)
      .eq("id", productId)
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("Admin product update failed:", error);
      return NextResponse.json(
        { error: error.message },
        { status: 400 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Product not found or no product was updated." },
        { status: 404 }
      );
    }

    return NextResponse.json({ data });
  } catch (error) {
    console.error("Admin product update API failed:", error);
    return NextResponse.json(
      { error: "Unable to update product. Please try again." },
      { status: 500 }
    );
  }
}
