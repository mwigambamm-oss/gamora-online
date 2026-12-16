import { supabase } from "./supabase";

export function shuffleProducts<T>(items: T[]): T[] {
  const shuffled = [...items];

  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled;
}


function normalizeProductColors(colors: unknown): string[] {
  if (Array.isArray(colors)) {
    return colors
      .flatMap((color) =>
        String(color)
          .split(/[\/,]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
      .filter(
        (color, index, list) =>
          list.findIndex(
            (item) => item.toLowerCase() === color.toLowerCase()
          ) === index
      );
  }

  if (typeof colors === "string") {
    return colors
      .split(/[\/,]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .filter(
        (color, index, list) =>
          list.findIndex(
            (item) => item.toLowerCase() === color.toLowerCase()
          ) === index
      );
  }

  return [];
}


export type Product = {
  id: number;
  name: string;
  name_sw?: string;
  price: number;
  oldPrice?: number;
  category: string;
  category_sw?: string;
  stock: number;
  description?: string;
  description_sw?: string;
  image?: string;
  images?: string[];
  videos?: string[];
  cost_price?: number;
  colors?: string[];
  colors_sw?: string[];
  sizes?: string[];
  sizes_sw?: string[];
  sizePrices?: Record<string, number>;
  sizeQuantities?: Record<string, number>;
  storageOptions?: {
    storage: string;
    price: number;
    stock: number;
  }[];
  specifications?: Record<string, string>;
  specifications_sw?: Record<string, string>;
  discount?: number;
  orders_count?: number;
  likes?: number;
  rating?: number;
  image_color_map?: Record<
    string,
    {
      images: string[];
      confidence: number;
    }
  >;
};

function mapProduct(p: any): Product {
  return {
    id: Number(p.id),
    name: p.name || "",
    name_sw: p.name_sw || "",
    price: Number(p.price || 0),
    oldPrice:
      p.old_price !== null && p.old_price !== undefined
        ? Number(p.old_price)
        : undefined,
    category: p.category || "",
    category_sw: p.category_sw || "",
    stock: Number(p.stock || 0),
    description: p.description || "",
    description_sw: p.description_sw || "",
    image: p.image || "",
    images: Array.isArray(p.images) ? p.images : [],
    videos: Array.isArray(p.videos) ? p.videos : [],
    cost_price: Number(p.cost_price || 0),
    colors: Array.isArray(p.colors) ? p.colors : [],
    colors_sw: Array.isArray(p.colors_sw) ? p.colors_sw : [],
    sizes: Array.isArray(p.sizes) ? p.sizes : [],
    sizes_sw: Array.isArray(p.sizes_sw) ? p.sizes_sw : [],
    sizePrices:
      p.size_prices &&
      typeof p.size_prices === "object" &&
      !Array.isArray(p.size_prices)
        ? Object.fromEntries(
            Object.entries(p.size_prices).map(([size, price]) => [
              size,
              Number(price),
            ])
          )
        : {},
    storageOptions: Array.isArray(p.storage_options)
      ? p.storage_options
      : [],
    specifications:
      p.specifications &&
      typeof p.specifications === "object" &&
      !Array.isArray(p.specifications)
        ? p.specifications
        : {},
    specifications_sw:
      p.specifications_sw &&
      typeof p.specifications_sw === "object" &&
      !Array.isArray(p.specifications_sw)
        ? p.specifications_sw
        : {},
    discount: Number(p.discount || 0),
    orders_count: Number(p.orders_count || 0),
    likes: Number(p.likes || 200),
    rating: Number(p.rating || 0),
    image_color_map:
      p.image_color_map &&
      typeof p.image_color_map === "object" &&
      !Array.isArray(p.image_color_map)
        ? p.image_color_map
        : {},
  };
}

export async function getProducts(options?: {
  category?: string;
  limit?: number;
  offset?: number;
  admin?: boolean;
}): Promise<Product[]> {
  const customerFields = [
    "id",
    "name",
    "name_sw",
    "price",
    "old_price",
    "category",
    "category_sw",
    "stock",
    "image",
    "images",
    "colors",
    "colors_sw",
    "sizes",
    "sizes_sw",
    "discount",
    "orders_count",
    "likes",
    "rating",
  ].join(",");

  let query = supabase
    .from("products")
    .select(options?.admin ? "*" : options ? customerFields : "*")
    .order("id", { ascending: false });

  if (options?.category) {
    query = query.eq("category", options.category);
  }

  if (options?.limit) {
    if (options.offset !== undefined) {
      query = query.range(
        options.offset,
        options.offset + options.limit - 1
      );
    } else {
      query = query.limit(options.limit);
    }
  }

  const { data, error } = await query;

  if (error) {
    console.error("Failed to load products:", error);
    return [];
  }

  return (data || []).map(mapProduct);
}



/**
 * Lightweight product loader for homepage/catalog feeds.
 * Avoids fetching heavy image arrays and variant metadata.
 */
export async function getHomepageProducts(options?: {
  category?: string;
  limit?: number;
  offset?: number;
}): Promise<Product[]> {
  const homepageFields = [
    "id",
    "name",
    "name_sw",
    "price",
    "old_price",
    "category",
    "category_sw",
    "stock",
    "image",
    "discount",
    "orders_count",
    "likes",
    "rating",
  ].join(",");

  let query = supabase
    .from("products")
    .select(homepageFields)
    .order("id", { ascending: false });

  if (options?.category) {
    query = query.eq("category", options.category);
  }

  if (options?.limit) {
    if (options.offset !== undefined) {
      query = query.range(
        options.offset,
        options.offset + options.limit - 1
      );
    } else {
      query = query.limit(options.limit);
    }
  }

  const { data, error } = await query;

  if (error) {
    console.error("Failed to load homepage products:", {
      name: error.name,
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
      raw: JSON.stringify(error, Object.getOwnPropertyNames(error)),
    });
    return [];
  }

  return (data || []).map(mapProduct);
}


export async function searchProducts(
  searchTerm: string,
  options?: {
    category?: string;
    limit?: number;
  }
): Promise<Product[]> {
  const term = String(searchTerm || "").trim();

  if (!term) return [];

  const customerFields = [
    "id",
    "name",
    "name_sw",
    "price",
    "old_price",
    "category",
    "category_sw",
    "stock",
    "image",
    "images",
    "colors",
    "colors_sw",
    "sizes",
    "sizes_sw",
    "discount",
    "orders_count",
    "likes",
    "rating",
    "description",
    "description_sw",
    "specifications",
    "specifications_sw",
  ].join(",");

  let query = supabase
    .from("products")
    .select(customerFields)
    .or(
      `name.ilike.%${term}%,name_sw.ilike.%${term}%,category.ilike.%${term}%,category_sw.ilike.%${term}%,description.ilike.%${term}%,description_sw.ilike.%${term}%`
    )
    .order("id", { ascending: false });

  if (options?.category) {
    query = query.eq("category", options.category);
  }

  query = query.limit(options?.limit || 100);

  const { data, error } = await query;

  if (error) {
    console.error("Failed to search products:", error);
    return [];
  }

  return (data || []).map(mapProduct);
}

export async function getProductById(
  id: number
): Promise<Product | null> {
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Failed to load product:", error);
    return null;
  }

  if (!data) return null;

  return mapProduct(data);
}

export async function saveProduct(product: Omit<Product, "id">) {
  const dbProduct = {
    name: product.name,
    name_sw: product.name_sw || "",
    price: Number(product.price),
    old_price:
      product.oldPrice !== undefined
        ? Number(product.oldPrice)
        : Number(product.price),
    category: product.category,
    category_sw: product.category_sw || "",
    stock: Number(product.stock),
    cost_price: Number(product.cost_price || 0),
    description: product.description || "",
    description_sw: product.description_sw || "",
    image: product.image || "",
    images: product.images || [],
    videos: product.videos || [],
    colors: normalizeProductColors(product.colors),
    sizes: product.sizes || [],
    size_prices: product.sizePrices || {},
    size_quantities: product.sizeQuantities || {},
    image_color_map: product.image_color_map || {},
    specifications: product.specifications || {},
    specifications_sw: product.specifications_sw || {},
    discount: Number(product.discount || 0),
    likes: Math.floor(Math.random() * 1301) + 200,
    orders_count: Math.floor(Math.random() * 1701) + 300,
  };

  const response = await fetch("/api/admin-new/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(dbProduct),
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.error || "Failed to save product.");
  }

  if (!result.data) {
    throw new Error("The server did not return the saved product.");
  }

  return mapProduct(result.data);
}

export async function updateProduct(
  id: number,
  product: Partial<Product>
) {
  const dbProduct: Record<string, any> = {};

  if (product.name !== undefined) dbProduct.name = product.name;
  if (product.name_sw !== undefined) dbProduct.name_sw = product.name_sw;
  if (product.price !== undefined) dbProduct.price = Number(product.price);
  if (product.oldPrice !== undefined) dbProduct.old_price = Number(product.oldPrice);
  if (product.category !== undefined) dbProduct.category = product.category;
  if (product.category_sw !== undefined) dbProduct.category_sw = product.category_sw;
  if (product.stock !== undefined) dbProduct.stock = Number(product.stock);
  if (product.cost_price !== undefined) dbProduct.cost_price = Number(product.cost_price);
  if (product.description !== undefined) dbProduct.description = product.description;
  if (product.description_sw !== undefined) dbProduct.description_sw = product.description_sw;
  if (product.image !== undefined) dbProduct.image = product.image;
  if (product.images !== undefined) dbProduct.images = product.images;
  if (product.videos !== undefined) dbProduct.videos = product.videos;
  if (product.colors !== undefined) dbProduct.colors = normalizeProductColors(product.colors);
  if (product.colors_sw !== undefined) dbProduct.colors_sw = product.colors_sw;
  if (product.sizes !== undefined) dbProduct.sizes = product.sizes;
  if (product.sizes_sw !== undefined) dbProduct.sizes_sw = product.sizes_sw;
  if (product.sizePrices !== undefined) dbProduct.size_prices = product.sizePrices;
  if (product.sizeQuantities !== undefined) dbProduct.size_quantities = product.sizeQuantities;
  if (product.storageOptions !== undefined) dbProduct.storage_options = product.storageOptions;
  if (product.image_color_map !== undefined) dbProduct.image_color_map = product.image_color_map;
  if (product.specifications !== undefined) dbProduct.specifications = product.specifications;
  if (product.specifications_sw !== undefined) dbProduct.specifications_sw = product.specifications_sw;
  if (product.discount !== undefined) dbProduct.discount = Number(product.discount);

  if (Object.keys(dbProduct).length === 0) {
    throw new Error("No product changes were provided.");
  }

  const response = await fetch("/api/admin-new/products", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({
      id,
      product: dbProduct,
    }),
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.error("Failed to update product:", result.error);
    throw new Error(result.error || "Failed to update product.");
  }

  if (!result.data) {
    throw new Error("The server did not return the updated product.");
  }

  return mapProduct(result.data);
}

export async function deleteProduct(id: number) {
  const { error } = await supabase
    .from("products")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Failed to delete product:", error);
    throw error;
  }

  return true;
}
