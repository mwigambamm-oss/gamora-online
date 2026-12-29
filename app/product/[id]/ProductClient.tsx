"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getProductById, getProducts, shuffleProducts } from "@/lib/products";
import { supabase } from "@/lib/supabase";
import RelatedProducts from "@/components/product/RelatedProducts";
import { formatCurrency as baseFormatCurrency, type Currency } from "@/lib/currency";
import { useCurrencyRate } from "@/lib/hooks/useCurrencyRate";
import { normalizeProductDescription } from "@/lib/specifications";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { translateProductNameLocal, translateCategoryLocal } from "@/lib/translation/gamoraTranslator";

type Product = {
  id: number;
  name: string;
  name_sw?: string;
  price: number;
  oldPrice?: number;
  category?: string;
  category_sw?: string;
  stock: number;
  description?: string;
  description_sw?: string;
  image?: string;
  images?: string[];
  videos?: string[];
  image_color_map?: Record<
    string,
    {
      images: string[];
      confidence: number;
    }
  >;
  colors?: string[];
  sizes?: string[];
  sizePrices?: Record<string, number>;
  sizeQuantities?: Record<string, number>;
  specifications?: Record<string, string>;
  specifications_sw?: Record<string, string>;
  orders_count?: number;
  likes?: number;
};

import VerifiedBadge from "@/components/VerifiedBadge";
import InlineProductChat from "@/components/chat/InlineProductChat";

type SellerStore = {
  storeName: string;
  contactName: string | null;
  isOfficial: boolean;
  verified: boolean;
  phone: string | null;
  storeSlug?: string;
  vendorId?: string | null;
};

type Review = {
  id: number;
  product_id: number;
  user_id: string | null;
  rating: number;
  comment: string;
  reviewer_name?: string | null;
  image_urls?: string[];
  review_edit_count?: number;
  created_at: string;
};

type StarterReview = {
  id: number;
  product_id: number;
  author_name: string;
  rating: number;
  comment: string;
  created_at: string;
};

export default function ProductPage({
  params,
  initialProduct,
}: {
  params: Promise<{ id: string }>;
  initialProduct: Product;
}) {
  const router = useRouter();
  const { language } = useLanguage();

  const t = (en: string, sw: string) => (language === "sw" ? sw : en);

  const [product, setProduct] = useState<Product | null>(initialProduct);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  const displayName = product
    ? language === "sw"
      ? product.name_sw || translateProductNameLocal(product.name)
      : product.name
    : "";

  const displayCategory = product
    ? language === "sw"
      ? product.category_sw || translateCategoryLocal(product.category || "")
      : product.category
    : "";

  const activeDescription =
    language === "sw"
      ? product?.description_sw || product?.description || ""
      : product?.description || "";

  const parsedProduct = product
    ? normalizeProductDescription(activeDescription)
    : {
        description: "",
        key_features: [],
        specifications: {},
      };

  const displayDescription = parsedProduct.description;

  const displayKeyFeatures = parsedProduct.key_features;

  const storedSpecifications =
    language === "sw"
      ? product?.specifications_sw || {}
      : product?.specifications || {};

  /*
   * Always prefer specifications parsed from the active description.
   * This prevents old/corrupted stored specification records from
   * mixing Key Features into the Specifications section.
   */
  const displaySpecifications =
    Object.keys(parsedProduct.specifications).length > 0
      ? parsedProduct.specifications
      : storedSpecifications;

  const [related, setRelated] = useState<Product[]>([]);
  const [sellerStore, setSellerStore] = useState<SellerStore | null>(null);
  const [sellerInfoOpen, setSellerInfoOpen] = useState(false);
  const [sellerChatOpen, setSellerChatOpen] = useState(false);

  useEffect(() => {
    if (!product?.id) return;
    const saved = localStorage.getItem(`gamora-chat-open-${product.id}`);
    setSellerChatOpen(saved === "true");
  }, [product?.id]);

  useEffect(() => {
    if (!product?.id) return;
    localStorage.setItem(`gamora-chat-open-${product.id}`, String(sellerChatOpen));
  }, [sellerChatOpen, product?.id]);

  const [activeImage, setActiveImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
const [cartCount, setCartCount] = useState(0);
  const [currency, setCurrency] = useState<Currency>("TZS");
  const usdToTzsRate = useCurrencyRate();
  const formatCurrency = (amountTZS: number, selectedCurrency: Currency) =>
    baseFormatCurrency(amountTZS, selectedCurrency, usdToTzsRate);

  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);

  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewLoading, setReviewLoading] = useState(false);
  const [myReviewId, setMyReviewId] = useState<number | null>(null);
  const [reviewEditCount, setReviewEditCount] = useState(0);
  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [starterReviews, setStarterReviews] = useState<StarterReview[]>([]);
  const [reviewImageFiles, setReviewImageFiles] = useState<File[]>([]);
  const [existingReviewImageUrls, setExistingReviewImageUrls] = useState<string[]>([]);

  

const [selectedColor, setSelectedColor] = useState<string[]>([]);
const [selectedSizesByColor, setSelectedSizesByColor] =
  useState<Record<string, string[]>>({});
const [sizeQuantitiesSelected, setSizeQuantitiesSelected] =
  useState<Record<string, number>>({});

const [selectedModel, setSelectedModel] = useState("");

const selectedSize = selectedColor.flatMap(
  (color) => selectedSizesByColor[color] ?? []
);

  const [activeTab, setActiveTab] = useState("description");
  const [likes, setLikes] = useState(200);
  const [orders, setOrders] = useState(300);
  const [liked, setLiked] = useState(false);
  const [likeLoading, setLikeLoading] = useState(false);

  useEffect(() => {
    const savedCurrency = localStorage.getItem("gamora_currency");

    if (savedCurrency === "TZS" || savedCurrency === "USD") {
      setCurrency(savedCurrency);
    }
  }, []);

  /*
   * LOAD PRODUCT + REVIEWS
   */
  useEffect(() => {
    async function load() {
      const { id } = await params;
      const productId = Number(id);

      const item = await getProductById(productId);

console.log("GAMORA PRODUCT DATA:", item);

if (!item) {
  setProduct(null);
  return;
}

setProduct(item);
setSellerStore(null);
fetch(`/api/products/${productId}/seller`, { cache: "no-store" })
  .then(async (response) => response.ok ? response.json() : null)
  .then((result) => setSellerStore(result?.seller || null))
  .catch((error) => {
    console.error("Failed to load seller store:", error);
    setSellerStore(null);
  });

      // LOAD GAMORA GLOBAL LIKES + ORDERS
      setOrders(
        Math.max(300, Number(item.orders_count || 300))
      );

      try {
        const response = await fetch(
          `/api/products/${productId}/like`,
          { cache: "no-store" }
        );

        const likeState = await response.json();

        if (!response.ok) {
          throw new Error(likeState.error || "Failed to load Likes.");
        }

        setLikes(Number(likeState.likes || item.likes || 200));
        setLiked(false);
      } catch (error) {
        console.error("Failed to load global product Likes:", error);
      }

      setSelectedColor([]);

      setSelectedSizesByColor({});
      setSizeQuantitiesSelected({});
      setSelectedModel("");

      const all = await getProducts();

      setRelated(
        shuffleProducts(
          all.filter(
            (p) =>
              p.id !== productId &&
              p.category === item.category
          )
        )
      );

      /*
       * LOAD REAL REVIEWS FROM SUPABASE
       */
      const { data: reviewData, error: reviewError } =
        await supabase
          .from("product_reviews")
          .select("*")
          .eq("product_id", productId)
          .order("created_at", {
            ascending: false,
          });

      setReviews(reviewData || []);

      const { data: starterData, error: starterError } = await supabase
        .from("product_review_starters")
        .select("id,product_id,author_name,rating,comment,created_at")
        .eq("product_id", productId)
        .eq("is_active", true)
        .order("created_at", { ascending: false });

      if (starterError) {
        console.error("Failed to load Gamora Team reviews:", starterError);
      }
      setStarterReviews((starterData || []) as StarterReview[]);

      const { data: authData } = await supabase.auth.getUser();
      const currentUser = authData.user;

      const ownReview = currentUser
        ? (reviewData || []).find(
            (review: Review) => review.user_id === currentUser.id
          )
        : null;

      setMyReviewId(ownReview?.id ?? null);
      setReviewEditCount(Number(ownReview?.review_edit_count || 0));
      setReviewFormOpen(false);
      setReviewRating(5);
      setReviewComment("");
      setReviewImageFiles([]);
      setExistingReviewImageUrls([]);
    }

    load();
  }, [params]);

  useEffect(() => {
  function updateCartCount() {
    try {
      const existing = localStorage.getItem("gamora_cart");
      const cart = existing ? JSON.parse(existing) : [];

      // Cart badge counts products/line items, not quantities.
      // Example: quantity 10 of one product = badge 1.
      setCartCount(Array.isArray(cart) ? cart.length : 0);
    } catch (error) {
      console.error("Cart count error:", error);
      setCartCount(0);
    }
  }

  updateCartCount();

  window.addEventListener("cartUpdated", updateCartCount);

  return () => {
    window.removeEventListener("cartUpdated", updateCartCount);
  };
}, []);

  /*
   * PRODUCT VARIANT / COLOR / SIZE LOGIC
   */

  function getColorImages(color: string): string[] {
    const map = product?.image_color_map || {};

    const matchedKey = Object.keys(map).find(
      (key) =>
        key.trim().toLowerCase() ===
        color.trim().toLowerCase()
    );

    return matchedKey
      ? map[matchedKey]?.images || []
      : [];
  }

  function getColorHasStock(_color: string): boolean {
    return Number(product?.stock) > 0;
  }

  function getColorStatus(
    color: string
  ): "available" | "no-image" | "out-of-stock" {
    const hasImages = getColorImages(color).length > 0;

    if (!hasImages) {
      return "no-image";
    }

    if (!getColorHasStock(color)) {
      return "out-of-stock";
    }

    return "available";
  }

  const colorOutOfStock =
    selectedColor.length > 0 &&
    selectedColor.every(
      (color) =>
        getColorStatus(color) === "out-of-stock"
    );

  /*
   * BULK UNIT PRICE
   * 1-9   = base price
   * 10-49 = 2% discount
   * 50-99 = 5% discount
   * 100+  = 10% discount
   */
  const getBulkUnitPrice = (price: number, qty: number) => {
    if (qty >= 100) return Math.round(price * 0.90);
    if (qty >= 50) return Math.round(price * 0.95);
    if (qty >= 10) return Math.round(price * 0.98);
    return price;
  };

  /*
   * COLOR + SIZE + QUANTITY CALCULATION
   * Uses product colors, sizes, size prices and size quantities.
   * No product variants are used.
   */

  const selectedColorImages =
    selectedColor.length > 0 && product?.image_color_map
      ? selectedColor.flatMap((color) => getColorImages(color))
      : [];

const selectedColorSizeLines = selectedColor.flatMap((color) =>
  (selectedSizesByColor[color] ?? []).map((size) => {
      const sizePrice =
        product?.sizePrices?.[size] !== undefined
          ? Number(product.sizePrices[size])
          : Number(product?.price) || 0;

      const sizeStock =
        product?.sizeQuantities?.[size] !== undefined
          ? Number(product.sizeQuantities[size])
          : Number(product?.stock) || 0;

      const quantityKey = `${color}::${size}`;
      const rawQuantity =
        Number(sizeQuantitiesSelected[quantityKey]) || 1;

      const itemQuantity =
        sizeStock > 0
          ? Math.min(
              Math.max(Math.floor(rawQuantity), 1),
              sizeStock
            )
          : Math.max(Math.floor(rawQuantity), 1);

      const colorImages = getColorImages(color);
      const unitPrice = getBulkUnitPrice(
        sizePrice,
        itemQuantity
      );

      return {
        color,
        size,
        price: unitPrice,
        basePrice: sizePrice,
        stock: sizeStock,
        quantityKey,
        quantity: itemQuantity,
        subtotal: unitPrice * itemQuantity,
        oldPrice: Number(product?.oldPrice) || 0,
        images: colorImages,
      };
    })
  );

  const selectedSizesTotal = selectedColorSizeLines.reduce(
    (sum, item) => sum + item.subtotal,
    0
  );

  const selectedSingleColor =
    selectedColor.length > 0 ? selectedColor[0] : "";

  const selectedSingleSize =
    selectedSize.length > 0 ? selectedSize[0] : "";

  const selectedSingleSizePrice =
    selectedSingleSize &&
    product?.sizePrices?.[selectedSingleSize] !== undefined
      ? Number(product.sizePrices[selectedSingleSize])
      : Number(product?.price) || 0;

  const selectedSingleSizeStock =
    selectedSingleSize &&
    product?.sizeQuantities?.[selectedSingleSize] !== undefined
      ? Number(product.sizeQuantities[selectedSingleSize])
      : Number(product?.stock) || 0;

  const displayPrice =
    selectedSingleSizePrice;

  const displayOldPrice =
    Number(product?.oldPrice) || 0;

  const displayStock =
    selectedSingleSizeStock;

  /*
   * COLOR + SIZE + QUANTITY CALCULATION
   * Uses product colors, sizes, size prices and size quantities.
   * No product variants are used.
   */

  const variantImages =
    selectedColorImages.length > 0
      ? [...new Set(selectedColorImages)]
      : product?.images &&
          product.images.length > 0
        ? product.images
        : product?.image
          ? [product.image]
          : [];

  const images = variantImages;
  const productVideos = (product?.videos || []).slice(0, 2);
  const galleryItems = [
    ...(productVideos.length ? [{ type: "video" as const, url: productVideos[0] }] : []),
    ...images.map((url) => ({ type: "image" as const, url })),
    ...(productVideos.length > 1 ? [{ type: "video" as const, url: productVideos[1] }] : []),
  ];

  /*
   * AUTOMATIC GALLERY:
   * Videos play first/last; images advance automatically.
   */
  useEffect(() => {
    if (galleryItems.length <= 1) return;

    const currentItem = galleryItems[activeImage];
    if (currentItem?.type === "video") return;

    const timer = window.setTimeout(() => {
      setActiveImage((current) =>
        current >= galleryItems.length - 1 ? 0 : current + 1
      );
    }, 4000);

    return () => window.clearTimeout(timer);
  }, [product?.id, galleryItems.length, activeImage, selectedColor.join("|")]);

  /*
   * RESET IMAGE WHEN PRODUCT CHANGES
   */
  useEffect(() => {
    setActiveImage(0);
  }, [
    product?.id,
    selectedColor.join("|"),
    JSON.stringify(selectedSizesByColor),
    selectedModel,
  ]);

  /*
   * NEXT IMAGE
   */
  function nextImage() {
    if (images.length <= 1) return;

    setActiveImage((current) =>
      current >= images.length - 1 ? 0 : current + 1
    );
  }

  /*
   * PREVIOUS IMAGE
   */
  function previousImage() {
    if (images.length <= 1) return;

    setActiveImage((current) =>
      current <= 0 ? images.length - 1 : current - 1
    );
  }

  /*
   * TOUCH / SWIPE
   */
  function handleTouchStart(
    e: React.TouchEvent<HTMLDivElement>
  ) {
    setTouchStart(e.touches[0].clientX);
    setTouchEnd(null);
  }

  function handleTouchMove(
    e: React.TouchEvent<HTMLDivElement>
  ) {
    setTouchEnd(e.touches[0].clientX);
  }

  function handleTouchEnd() {
    if (touchStart === null || touchEnd === null) return;

    const distance = touchStart - touchEnd;

    if (Math.abs(distance) > 50) {
      if (distance > 0) {
        nextImage();
      } else {
        previousImage();
      }
    }

    setTouchStart(null);
    setTouchEnd(null);
  }

  /*
   * SUBMIT REAL REVIEW
   */
  async function submitReview() {
    if (!product) return;

    const comment = reviewComment.trim();

    if (!comment) {
      alert("Please write your comment.");
      return;
    }

    setReviewLoading(true);

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      setReviewLoading(false);

      const returnTo =
        window.location.pathname +
        window.location.search +
        "#reviews";

      router.push(`/login?redirect=${encodeURIComponent(returnTo)}`);
      return;
    }

    const user = authData.user;

    const uploadedImageUrls: string[] = [];

    for (const file of reviewImageFiles) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setReviewLoading(false);
        alert("Please upload JPG, PNG or WebP images only.");
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        setReviewLoading(false);
        alert("Each image must be 5MB or smaller.");
        return;
      }

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      const imagePath = `${user.id}/${product.id}/${crypto.randomUUID()}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("product-review-images")
        .upload(imagePath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        setReviewLoading(false);
        console.error("Review image upload failed:", uploadError);
        alert(`Image upload failed: ${uploadError.message}`);
        return;
      }

      const { data: publicUrl } = supabase.storage
        .from("product-review-images")
        .getPublicUrl(imagePath);

      uploadedImageUrls.push(publicUrl.publicUrl);
    }

    const metadata = user.user_metadata || {};

    const firstName =
      typeof metadata.first_name === "string"
        ? metadata.first_name.trim()
        : typeof metadata.firstName === "string"
        ? metadata.firstName.trim()
        : "";

    const lastName =
      typeof metadata.last_name === "string"
        ? metadata.last_name.trim()
        : typeof metadata.lastName === "string"
        ? metadata.lastName.trim()
        : "";

    const fullName =
      (typeof metadata.full_name === "string" ? metadata.full_name.trim() : "") ||
      (typeof metadata.name === "string" ? metadata.name.trim() : "");

    const accountName =
      [firstName, lastName].filter(Boolean).join(" ") ||
      fullName ||
      "Verified Customer";

    const existingReviewerName = myReviewId
      ? reviews.find((review) => review.id === myReviewId)?.reviewer_name
      : null;

    const reviewPayload = {
      product_id: product.id,
      user_id: user.id,
      reviewer_name: existingReviewerName || accountName,
      rating: reviewRating,
      comment,
      image_urls: [...existingReviewImageUrls, ...uploadedImageUrls],
      updated_at: new Date().toISOString(),
      ...(myReviewId ? { review_edit_count: reviewEditCount + 1 } : {}),
    };

    const query = myReviewId
      ? supabase
          .from("product_reviews")
          .update(reviewPayload)
          .eq("id", myReviewId)
          .eq("user_id", user.id)
      : supabase
          .from("product_reviews")
          .insert(reviewPayload);

    const { data, error } = await query.select().single();

    setReviewLoading(false);

    if (error) {
      console.error("Review submit error details:", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
        error: JSON.stringify(error, Object.getOwnPropertyNames(error)),
      });

      alert(
        error.code === "23505"
          ? "You have already reviewed this product. Refresh and edit your review."
          : `Review failed: ${error.message || "Unknown database error"}`
      );
      return;
    }

    if (data) {
      const savedReview = data as Review;
      setReviews((current) => [
        savedReview,
        ...current.filter((review) => review.id !== savedReview.id),
      ]);
      setMyReviewId(savedReview.id);
      setReviewEditCount(Number(savedReview.review_edit_count || 0));
      setReviewComment("");
      setReviewRating(5);
      setExistingReviewImageUrls([]);
      setReviewImageFiles([]);
      setReviewFormOpen(false);

      const fileInput = document.getElementById("review-photo-input") as HTMLInputElement | null;
      if (fileInput) fileInput.value = "";

      alert(myReviewId ? "Your review has been updated." : "Your review has been submitted.");
    }
  }

  /* ADD TO CART */
  function addToCart() {
    if (!product) return;

    if (colorOutOfStock) {
      alert("This color is currently unavailable.");
      return;
    }

    const cartImage =
      images[0] ||
      product.image ||
      "";

    try {
      const existing =
        localStorage.getItem("gamora_cart");

      const cart =
        existing ? JSON.parse(existing) : [];

      // MULTIPLE COLOR + SIZE COMBINATIONS
      if (selectedColorSizeLines.length > 0) {
        selectedColorSizeLines.forEach((item) => {
          const cartItem = {
            id: product.id,
            name: product.name,
            price: item.price,
            basePrice: item.basePrice,
            oldPrice:
              item.oldPrice ||
              displayOldPrice ||
              undefined,
            stock: item.stock,
            image:
              item.images?.[0] ||
              cartImage,
            quantity: item.quantity,
            selectedColor: item.color,
            selectedSize: item.size,
            selectedModel: selectedModel,
          };

          const existingIndex =
            cart.findIndex(
              (item: {
                id: number;
                selectedColor?: string;
                selectedSize?: string;
                selectedModel?: string;
              }) =>
                item.id === product.id &&
                item.selectedColor ===
                  cartItem.selectedColor &&
                item.selectedSize ===
                  cartItem.selectedSize &&
                item.selectedModel ===
                  cartItem.selectedModel
            );

          if (existingIndex >= 0) {
            cart[existingIndex].quantity +=
              cartItem.quantity;
          } else {
            cart.push(cartItem);
          }
        });
      } else {
        // NORMAL SINGLE SELECTION
        const cartItem = {
          id: product.id,
          name: product.name,
          price: displayPrice,
          oldPrice:
            displayOldPrice || undefined,
          stock: displayStock,
          image: cartImage,
          quantity: quantity,
          selectedColor:
            selectedSingleColor,
          selectedSize:
            selectedSingleSize,
          selectedModel:
            selectedModel,
        };

        const existingIndex =
          cart.findIndex(
            (item: {
              id: number;
              selectedColor?: string;
              selectedSize?: string;
              selectedModel?: string;
            }) =>
              item.id === product.id &&
              item.selectedColor ===
                cartItem.selectedColor &&
              item.selectedSize ===
                cartItem.selectedSize &&
              item.selectedModel ===
                cartItem.selectedModel
          );

        if (existingIndex >= 0) {
          cart[existingIndex].quantity +=
            cartItem.quantity;
        } else {
          cart.push(cartItem);
        }
      }

      localStorage.setItem(
        "gamora_cart",
        JSON.stringify(cart)
      );

      window.dispatchEvent(
        new Event("cartUpdated")
      );

      alert("Product added to cart.");
    } catch (error) {
      console.error("Cart error:", error);
    }
  }

  function buyNow() {
    if (!product) return;

    if (colorOutOfStock) {
      alert("This color is currently unavailable.");
      return;
    }

    const cartImage =
      images[0] ||
      product.image ||
      "";

    try {
      let items;

      if (selectedColorSizeLines.length > 0) {
        items =
          selectedColorSizeLines.map((item) => ({
            id: product.id,
            name: product.name,
            price: item.price,
            basePrice: item.basePrice,
            oldPrice:
              item.oldPrice ||
              displayOldPrice ||
              undefined,
            stock: item.stock,
            image:
              item.images?.[0] ||
              cartImage,
            quantity: item.quantity,
            selectedColor: item.color,
            selectedSize: item.size,
            selectedModel: selectedModel,
          }));
      } else {
        items = [
          {
            id: product.id,
            name: product.name,
            price: displayPrice,
            oldPrice:
              displayOldPrice || undefined,
            stock: displayStock,
            image: cartImage,
            quantity: quantity,
            selectedColor:
              selectedSingleColor,
            selectedSize:
              selectedSingleSize,
            selectedModel:
              selectedModel,
          },
        ];
      }

      localStorage.setItem(
        "gamora_cart",
        JSON.stringify(items)
      );

      window.dispatchEvent(
        new Event("cartUpdated")
      );

      router.push("/checkout");
    } catch (error) {
      console.error("Buy now error:", error);
    }
  }


  /*
   * LOADING
   */
  if (!product) {
    return (
      <main className="min-h-screen bg-white p-5 text-center">
        <p className="text-sm font-normal text-slate-500">
          Loading...
        </p>
      </main>
    );
  }

  /*
   * SHOW ALL GALLERY THUMBNAILS
   */
  const visibleThumbnails = galleryItems;

  /*
   * DISCOUNT
   */
  const discount =
    displayOldPrice && displayOldPrice > displayPrice
      ? Math.round(
          ((displayOldPrice - displayPrice) /
            displayOldPrice) *
            100
        )
      : 0;

  /*
   * AUTOMATIC BULK PRICING
   * Based on the product's selling price.
   */
  const basePrice = Number(displayPrice) || 0;

  const bulkPrices = {
    ten: Math.round(basePrice * 0.98),
    fifty: Math.round(basePrice * 0.95),
    hundred: Math.round(basePrice * 0.90),
  };

  /*
   * REAL REVIEW SUMMARY
   */
  const reviewCount = reviews.length;

  const averageRating =
    reviewCount > 0
      ? (
          reviews.reduce(
            (sum, review) => sum + review.rating,
            0
          ) / reviewCount
        ).toFixed(1)
      : "0.0";

  async function toggleLike() {
    if (!product || likeLoading) return;

    const previousLikes = likes;

    // Update the interface immediately.
    setLikeLoading(true);
    setLikes((current) => current + 1);

    try {
      const response = await fetch(
        `/api/products/${product.id}/like`,
        {
          method: "POST",
          cache: "no-store",
        }
      );

      const likeState = await response.json();

      if (!response.ok) {
        throw new Error(likeState.error || "Failed to update Likes.");
      }

      // Synchronize with the authoritative global Supabase count.
      const confirmedLikes = Number(likeState.likes);

      if (!Number.isFinite(confirmedLikes)) {
        throw new Error("Invalid Likes count received from server.");
      }

      setLikes(confirmedLikes);
      setLiked(false);
    } catch (error) {
      // Roll back the optimistic update if the server request fails.
      setLikes(previousLikes);
      console.error("Global Like error:", error);
    } finally {
      setLikeLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-white px-3 pb-24 pt-4 sm:px-5 md:px-8 md:pb-10 md:pt-6">

      {/* ================= PRODUCT HERO ================= */}

      <section className="mx-auto w-full max-w-7xl">

        {/* BREADCRUMB */}

        <div className="mb-4 overflow-hidden whitespace-nowrap text-[11px] text-slate-400 sm:mb-5 sm:text-xs">
          <a
            href="/"
            className="transition-colors hover:text-[#D00000]"
          >
            {t("Home", "Nyumbani")}
          </a>

          <span className="mx-2">›</span>

          {displayCategory ? (
            <a
              href={`/category/${encodeURIComponent(displayCategory)}`}
              className="transition-colors hover:text-[#D00000]"
            >
              {displayCategory}
            </a>
          ) : (
            <span>{t("Products", "Bidhaa")}</span>
          )}

          <span className="mx-2">›</span>

          <span className="text-slate-600">
            {displayName}
          </span>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)] lg:gap-3">

          {/* ================= IMAGE AREA ================= */}

          <div className="min-w-0 w-full self-stretch">

            {/* MAIN IMAGE */}

            <div
              className="relative flex h-[300px] w-full items-center justify-center overflow-hidden bg-white sm:h-[390px] md:h-[500px] lg:h-[560px]"
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
            >

              {colorOutOfStock ? (
                <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
                  <div className="mb-3 text-4xl">×</div>
                  <p className="text-base font-semibold text-slate-800 sm:text-lg">
                    {selectedColor.join(", ")}
                  </p>
                  <p className="mt-1 text-sm font-medium text-[#E30613]">
                    {t("This color is out of stock", "Rangi hii imekwisha")}
                  </p>
                </div>
              ) : (
              <div
                className="flex h-full transition-transform duration-500 ease-out"
                style={{
                  transform: `translateX(-${
                    activeImage * 100
                  }%)`,
                }}
              >

                {galleryItems.map((item, index) => (
                  <div
                    key={`${item.url}-${index}`}
                    className="flex h-full w-full min-w-full flex-shrink-0 items-center justify-center bg-white"
                  >
                    {item.type === "video" ? (
                      <video
                        key={`${item.url}-${index}-${activeImage}`}
                        src={item.url}
                        controls
                        autoPlay
                        muted
                        playsInline
                        preload="auto"
                        onEnded={() => setActiveImage((current) =>
                          current >= galleryItems.length - 1 ? 0 : current + 1
                        )}
                        className="h-full w-full bg-black object-contain"
                        aria-label={`${displayName || "Product"} video ${index + 1}`}
                      />
                    ) : (
                      <img src={item.url} alt={`${displayName || ""} ${index + 1}`}
                        className="h-full w-full object-contain object-center bg-white transition-transform duration-300 group-hover:scale-[1.02]" />
                    )}
                  </div>
                ))}

              </div>
              )}

              {/* PREVIOUS */}

              {galleryItems.length > 1 && (
                <button
                  type="button"
                  onClick={previousImage}
                  aria-label="Previous image"
                  className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-lg text-slate-700 shadow-sm transition hover:bg-slate-50 sm:left-3 sm:h-9 sm:w-9"
                >
                  ‹
                </button>
              )}

              {/* NEXT */}

              {galleryItems.length > 1 && (
                <button
                  type="button"
                  onClick={nextImage}
                  aria-label="Next image"
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-lg text-slate-700 shadow-sm transition hover:bg-slate-50 sm:right-3 sm:h-9 sm:w-9"
                >
                  ›
                </button>
              )}

              {/* DOTS */}

              {galleryItems.length > 1 && (
                <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5">
                  {galleryItems.map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() =>
                        setActiveImage(index)
                      }
                      aria-label={`Image ${index + 1}`}
                      className={`h-1.5 rounded-full transition-all ${
                        activeImage === index
                          ? "w-5 bg-sky-700"
                          : "w-1.5 bg-slate-300"
                      }`}
                    />
                  ))}
                </div>
              )}

            </div>

            {/* THUMBNAILS — MAX 6 */}

            {visibleThumbnails.length > 0 && (
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1 sm:gap-3">
                {visibleThumbnails.map(
                  (item, index) => (
                    <button
                      key={`${item.url}-thumb-${index}`}
                      type="button"
                      onClick={() =>
                        setActiveImage(index)
                      }
                      className={`h-[54px] w-[54px] flex-shrink-0 overflow-hidden rounded-lg bg-white sm:h-[64px] sm:w-[64px] ${
                        activeImage === index
                          ? "border-2 border-sky-700"
                          : "border border-slate-200"
                      }`}
                    >
                      {item.type === "video" ? (
                        <span className="flex h-full w-full items-center justify-center bg-slate-900 text-xl text-white" aria-label="Video thumbnail">▶</span>
                      ) : (
                        <img src={item.url}
                          alt={`${displayName || ""} thumbnail ${index + 1}`}
                          className="h-full w-full object-contain p-1" />
                      )}
                    </button>
                  )
                )}
              </div>
            )}

          </div>

          {/* ================= DETAILS ================= */}

          <div className="relative z-20 min-w-0 w-full overflow-visible bg-white text-left">

            <div>
              <h1 className="text-base font-semibold leading-6 text-slate-900 sm:text-xl md:text-2xl">
                {displayName}
              </h1>

              <div className="mt-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold text-[#E30613] sm:text-xl">
                    {formatCurrency(displayPrice, currency)}
                  </span>

                  <span className="text-[10px] font-semibold text-slate-500">
                    / pc
                  </span>

                  {product.oldPrice && (
                    <span className="text-xs text-[#E30613] line-through">
                      {formatCurrency(Number(product.oldPrice), currency)}
                    </span>
                  )}

                  {discount > 0 && (
                    <span className="rounded bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-[#E30613]">
                      -{discount}%
                    </span>
                  )}
                </div>

                <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#D97706]">
                    {t("Bulk Pricing", "Bei ya Jumla")}
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-lg bg-white px-2.5 py-2 ring-1 ring-slate-100">
                      <div className="text-[9px] font-semibold text-[#E30613]">
                        1 pc
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold text-slate-900">
                        {formatCurrency(displayPrice, currency)}
                      </div>
                    </div>

                    <div className="rounded-lg bg-white px-2.5 py-2 ring-1 ring-slate-100">
                      <div className="text-[9px] font-semibold text-[#E30613]">
                        10+ pcs
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold text-slate-900">
                        ≈ {formatCurrency(bulkPrices.ten, currency)}
                      </div>
                    </div>

                    <div className="rounded-lg bg-white px-2.5 py-2 ring-1 ring-slate-100">
                      <div className="text-[9px] font-semibold text-[#E30613]">
                        50+ pcs
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold text-slate-900">
                        ≈ {formatCurrency(bulkPrices.fifty, currency)}
                      </div>
                    </div>

                    <div className="rounded-lg bg-white px-2.5 py-2 ring-1 ring-slate-100">
                      <div className="text-[9px] font-semibold text-[#E30613]">
                        100+ pcs
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold text-slate-900">
                        ≈ {formatCurrency(bulkPrices.hundred, currency)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleLike}
                aria-label={t("Like this product", "Like bidhaa hii")}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-[11px] font-medium text-[#E30613] transition hover:bg-red-50 disabled:opacity-60"
                disabled={likeLoading}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z"
                  />
                </svg>
                <span>{likes}+ {t("Likes", "Likes")}</span>
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-[11px] font-medium text-[#E30613]">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <circle cx="9" cy="20" r="1" />
                  <circle cx="19" cy="20" r="1" />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.6L21 8H6"
                  />
                </svg>
                <span>{orders}+ {t("Orders", "Orders")}</span>
              </div>
            </div>

            <div className="mt-4 text-xs font-medium text-green-600 sm:text-sm">
              ✓ {t("In Stock", "Zinapatikana")} ({displayStock})
            </div>

            <div className="mt-3 flex flex-wrap items-end gap-4">

              {product.colors &&
                product.colors.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-slate-600">
                      {t("Color", "Rangi")}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {product.colors.map((color) => {
                        const status =
                          getColorStatus(color);

                        const isSelected =
                          selectedColor.some(
                            (item) =>
                              item.trim().toLowerCase() ===
                              color.trim().toLowerCase()
                          );

                        const disabled =
                          status === "out-of-stock" ||
                          status === "no-image";

                        return (
                          <button
                            key={color}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              if (disabled) return;

                              const alreadySelected = selectedColor.some(
                                (item) =>
                                  item.trim().toLowerCase() ===
                                  color.trim().toLowerCase()
                              );

                              if (alreadySelected) {
                                setSelectedColor((prev) =>
                                  prev.filter(
                                    (item) =>
                                      item.trim().toLowerCase() !==
                                      color.trim().toLowerCase()
                                  )
                                );

                                setSelectedSizesByColor((current) => {
                                  const next = { ...current };
                                  delete next[color];
                                  return next;
                                });

                                setSizeQuantitiesSelected((current) => {
                                  const next = { ...current };
                                  Object.keys(next)
                                    .filter((key) => key.startsWith(`${color}::`))
                                    .forEach((key) => delete next[key]);
                                  return next;
                                });
                              } else {
                                setSelectedColor((prev) => [...prev, color]);
                                setSelectedSizesByColor((current) => ({
                                  ...current,
                                  [color]: current[color] ?? [],
                                }));
                              }
                            }}
                            className={`rounded-md px-3 py-1.5 text-xs transition ${
                              isSelected
                                ? "border border-[#E30613] bg-red-50 text-[#E30613]"
                                : disabled
                                  ? "cursor-not-allowed border border-slate-100 bg-slate-50 text-slate-300"
                                  : "border border-slate-200 bg-white text-slate-600 hover:border-red-200"
                            }`}
                          >
                            {color}
                            {status === "out-of-stock" &&
                              " (Out)"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {selectedColor.length > 0 && (product.sizes?.length ?? 0) > 0 && (
                <div className="w-full">
                  <p className="mb-2 text-xs font-medium text-slate-600">
                    {t("Choose sizes for each color below", "Chagua size kwa kila rangi hapa chini")}
                  </p>
                  <p className="text-xs text-slate-500">
                    {t("Select a color first, then choose sizes separately for each color.", "Chagua rangi kwanza, kisha chagua size zake tofauti kwa kila rangi.")}
                  </p>
                </div>
              )}

              {selectedColor.length > 0 &&
                (product.sizes?.length ?? 0) > 0 && (
                  <div className="w-full min-w-0">
                    <p className="mb-2 text-xs font-medium text-slate-600">
                      {t(
                        "Selected Combinations",
                        "Mchanganyiko Uliyochagua"
                      )}
                    </p>

                    <div className="w-full min-w-0 overflow-x-auto pb-2">
                      <div className="grid w-full min-w-[340px] grid-cols-2 items-start gap-2 sm:min-w-0 sm:gap-3 lg:grid-cols-2">
                        {selectedColor.map((color) => {
                          const colorLines =
                            selectedColorSizeLines.filter(
                              (item) => item.color === color
                            );

                          return (
                            <div
                              key={color}
                              className="w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white"
                            >
                              <div className="border-b border-slate-200 bg-slate-50 px-3 py-3">
                                <p className="text-sm font-bold text-slate-800">
                                  {color}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {colorLines.length}{" "}
                                  {t("size combinations", "mchanganyiko ya size")}
                                </p>
                              </div>

                              <div className="border-b border-slate-100 p-2">
                                <p className="mb-1.5 text-[11px] font-medium text-slate-600">
                                  {t("Choose sizes", "Chagua size")}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {(product.sizes ?? []).map((size) => {
                                    const sizesForColor =
                                      selectedSizesByColor[color] ?? [];
                                    const isSizeSelected = sizesForColor.some(
                                      (item) =>
                                        item.trim().toLowerCase() ===
                                        size.trim().toLowerCase()
                                    );

                                    return (
                                      <button
                                        key={`${color}-${size}`}
                                        type="button"
                                        onClick={() => {
                                          if (isSizeSelected) {
                                            setSelectedSizesByColor((current) => ({
                                              ...current,
                                              [color]: (current[color] ?? []).filter(
                                                (item) =>
                                                  item.trim().toLowerCase() !==
                                                  size.trim().toLowerCase()
                                              ),
                                            }));

                                            setSizeQuantitiesSelected((current) => {
                                              const next = { ...current };
                                              delete next[`${color}::${size}`];
                                              return next;
                                            });
                                          } else {
                                            setSelectedSizesByColor((current) => ({
                                              ...current,
                                              [color]: [...(current[color] ?? []), size],
                                            }));

                                            setSizeQuantitiesSelected((current) => ({
                                              ...current,
                                              [`${color}::${size}`]:
                                                current[`${color}::${size}`] || 1,
                                            }));
                                          }
                                        }}
                                        className={`rounded-md px-2.5 py-1.5 text-xs transition ${
                                          isSizeSelected
                                            ? "border border-[#E30613] bg-red-50 text-[#E30613]"
                                            : "border border-slate-200 bg-white text-slate-600 hover:border-red-200"
                                        }`}
                                      >
                                        {size}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="space-y-2 p-2">
                                {colorLines.length === 0 ? (
                                  <p className="px-1 py-3 text-xs text-slate-400">
                                    {t("Choose one or more sizes above.", "Chagua size moja au zaidi hapo juu.")}
                                  </p>
                                ) : colorLines.map((item) => (
                                  <div
                                    key={item.quantityKey}
                                    className="rounded-md border border-slate-100 bg-slate-50/60 p-2.5"
                                  >
                                    <div className="mb-2 flex items-start justify-between gap-2">
                                      <span className="rounded bg-white px-2 py-1 text-xs font-semibold text-slate-700">
                                        {item.size}
                                      </span>

                                      <span className="text-right text-xs font-semibold text-slate-800">
                                        {formatCurrency(
                                          item.price,
                                          currency
                                        )}
                                        <span className="block text-[10px] font-normal text-slate-500">
                                          {t("per unit", "kwa kipande")}
                                        </span>
                                      </span>
                                    </div>

                                    <div className="mb-2 flex items-center justify-between gap-2">
                                      <span className="text-[11px] text-slate-500">
                                        {t("Quantity", "Idadi")}
                                      </span>

                                      <div className="flex items-center overflow-hidden rounded-md border border-slate-200 bg-white">
                                        <button
                                          type="button"
                                          aria-label={`Decrease ${item.color} ${item.size} quantity`}
                                          onClick={() =>
                                            setSizeQuantitiesSelected(
                                              (current) => ({
                                                ...current,
                                                [item.quantityKey]: Math.max(
                                                  1,
                                                  item.quantity - 1
                                                ),
                                              })
                                            )
                                          }
                                          className="h-8 w-8 text-sm text-slate-600 hover:bg-slate-100"
                                        >
                                          −
                                        </button>

                                        <input
                                          type="number"
                                          min={1}
                                          max={
                                            item.stock > 0
                                              ? item.stock
                                              : undefined
                                          }
                                          value={item.quantity}
                                          onChange={(e) => {
                                            const raw = Number(
                                              e.target.value
                                            );

                                            const safe = Math.max(
                                              1,
                                              Number.isFinite(raw)
                                                ? Math.floor(raw)
                                                : 1
                                            );

                                            const finalQuantity =
                                              item.stock > 0
                                                ? Math.min(
                                                    safe,
                                                    item.stock
                                                  )
                                                : safe;

                                            setSizeQuantitiesSelected(
                                              (current) => ({
                                                ...current,
                                                [item.quantityKey]:
                                                  finalQuantity,
                                              })
                                            );
                                          }}
                                          className="h-8 w-12 border-x border-slate-200 bg-white text-center text-xs outline-none focus:bg-red-50"
                                          aria-label={`${item.color} ${item.size} quantity`}
                                        />

                                        <button
                                          type="button"
                                          aria-label={`Increase ${item.color} ${item.size} quantity`}
                                          disabled={
                                            item.stock > 0 &&
                                            item.quantity >= item.stock
                                          }
                                          onClick={() =>
                                            setSizeQuantitiesSelected(
                                              (current) => ({
                                                ...current,
                                                [item.quantityKey]:
                                                  item.stock > 0
                                                    ? Math.min(
                                                        item.quantity + 1,
                                                        item.stock
                                                      )
                                                    : item.quantity + 1,
                                              })
                                            )
                                          }
                                          className="h-8 w-8 text-sm text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300"
                                        >
                                          +
                                        </button>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
                                      <span className="text-[11px] text-slate-500">
                                        {t("Subtotal", "Jumla ndogo")}
                                      </span>

                                      <span className="text-xs font-bold text-[#E30613]">
                                        {formatCurrency(
                                          item.subtotal,
                                          currency
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <div className="border-t border-slate-200 bg-slate-50 px-3 py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-700">
                                    {t("Color Total", "Jumla ya Rangi")}
                                  </span>

                                  <span className="text-sm font-bold text-[#E30613]">
                                    {formatCurrency(
                                      colorLines.reduce(
                                        (sum, item) => sum + item.subtotal,
                                        0
                                      ),
                                      currency
                                    )}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-red-50 px-3 py-3">
                      <span className="text-xs font-semibold text-slate-700">
                        {t(
                          "Selected Total",
                          "Jumla ya Chaguo"
                        )}
                      </span>

                      <span className="text-sm font-bold text-[#E30613]">
                        {formatCurrency(
                          selectedSizesTotal,
                          currency
                        )}
                      </span>
                    </div>
                  </div>
                )}

              {selectedColorSizeLines.length === 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-slate-600">
                    {t("Quantity", "Idadi")}
                  </p>

                  <div className="flex w-fit items-center overflow-hidden rounded-md border border-slate-200">
                    <button
                      type="button"
                      onClick={() =>
                        setQuantity(
                          (q) => Math.max(1, q - 1)
                        )
                      }
                      className="h-8 w-8 text-sm text-slate-600 hover:bg-slate-50"
                    >
                      −
                    </button>

                    <input
                      type="number"
                      min={1}
                      max={
                        displayStock > 0
                          ? displayStock
                          : undefined
                      }
                      value={quantity}
                      onChange={(e) => {
                        const value =
                          Number(e.target.value);

                        if (!e.target.value) {
                          setQuantity(1);
                          return;
                        }

                        const safe =
                          Math.max(
                            1,
                            Math.floor(
                              Number.isFinite(value)
                                ? value
                                : 1
                            )
                          );

                        setQuantity(
                          displayStock > 0
                            ? Math.min(
                                safe,
                                displayStock
                              )
                            : safe
                        );
                      }}
                      className="h-8 w-12 border-x border-slate-200 bg-white text-center text-xs outline-none focus:bg-red-50"
                      aria-label={t(
                        "Quantity",
                        "Idadi"
                      )}
                    />

                    <button
                      type="button"
                      disabled={
                        displayStock > 0 &&
                        quantity >= displayStock
                      }
                      onClick={() =>
                        setQuantity((q) =>
                          displayStock > 0
                            ? Math.min(
                                q + 1,
                                displayStock
                              )
                            : q + 1
                        )
                      }
                      className="h-8 w-8 text-sm text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
            </div>

            {displayDescription && (
              <div className="mt-4">
                <h3 className="text-sm font-bold text-slate-900 sm:text-base">
                  {t("Description", "Maelezo")}
                </h3>

                <p
                  className={`mt-1.5 max-w-3xl whitespace-pre-line text-xs leading-5 text-slate-600 sm:text-sm sm:leading-6 ${
                    descriptionExpanded ? "" : "line-clamp-2"
                  }`}
                >
                  {displayDescription}
                </p>

                {displayDescription.split("\\n").join(" ").trim().length > 0 &&
                  displayDescription.trim().length > 100 && (
                    <button
                      type="button"
                      onClick={() => setDescriptionExpanded((expanded) => !expanded)}
                      className="mt-1 text-xs font-semibold text-[#E30613] hover:underline sm:text-sm"
                      aria-expanded={descriptionExpanded}
                    >
                      {descriptionExpanded
                        ? t("See less", "Onyesha machache")
                        : t("See more", "Soma zaidi")}
                    </button>
                  )}
              </div>
            )}

            {(displayKeyFeatures.length > 0 ||
              Object.keys(displaySpecifications).length > 0) && (
              <div className="mt-5 border-t border-slate-100 pt-4">

                {displayKeyFeatures.length > 0 && (
                  <section className="min-w-0">
                    <h3 className="flex items-center text-sm font-bold text-slate-900 sm:text-base">
                      <span className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-50 text-sm font-bold text-[#E30613]">
                        ✓
                      </span>
                      {t("Key Features", "Vipengele Muhimu")}
                    </h3>

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {displayKeyFeatures.map((feature, index) => (
                        <div
                          key={`${feature}-${index}`}
                          className="flex min-w-0 items-start gap-2 rounded-lg border border-red-100/70 bg-red-50/25 px-3 py-2.5 text-xs leading-5 text-slate-600 sm:text-sm"
                        >
                          <span className="mt-1.5 flex h-1.5 w-1.5 shrink-0 rounded-full bg-[#E30613]" />
                          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                            {feature}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {Object.keys(displaySpecifications).length > 0 && (
                  <section
                    className={
                      displayKeyFeatures.length > 0
                        ? "mt-5 min-w-0"
                        : "min-w-0"
                    }
                  >
                    <h3 className="flex items-center text-sm font-bold text-slate-900 sm:text-base">
                      <span className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-50 text-xs text-[#E30613]">
                        ⚙
                      </span>
                      {t("Specifications", "Specifications")}
                    </h3>

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {Object.entries(displaySpecifications).map(
                        ([key, value], index) => {
                          const isSameValue =
                            String(key).trim().toLowerCase() ===
                            String(value).trim().toLowerCase();

                          return (
                            <div
                              key={`${key}-${index}`}
                              className="flex min-w-0 flex-col justify-center rounded-lg border border-red-100/70 bg-red-50/25 px-3 py-2.5"
                            >
                              {isSameValue ? (
                                <span className="flex min-w-0 items-start gap-1.5 text-sm text-slate-600">
                                  <span className="mt-0.5 shrink-0 font-bold text-[#E30613]">✓</span>
                                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                                    {String(value)}
                                  </span>
                                </span>
                              ) : (
                                <>
                                  <span className="break-words text-xs font-semibold text-slate-700 [overflow-wrap:anywhere]">
                                    {key}
                                  </span>
                                  <span className="mt-1 break-words text-sm text-slate-600 [overflow-wrap:anywhere]">
                                    {String(value)}
                                  </span>
                                </>
                              )}
                            </div>
                          );
                        }
                      )}
                    </div>
                  </section>
                )}

              </div>
            )}

            {sellerStore && (
              <section className="mt-6 overflow-hidden rounded-2xl border border-[#DDEBE2] bg-white shadow-[0_10px_30px_rgba(20,75,48,0.07)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAF1EC] bg-gradient-to-r from-[#F2F8F4] to-white px-4 py-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#668273]">
                      {t("Seller Store", "Duka la Muuzaji")}
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#173D2B]">
                      {t("Shop directly from this seller", "Nunua moja kwa moja kwa muuzaji huyu")}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4E9DA] bg-[#F0F8F2] px-2.5 py-1 text-[10px] font-semibold text-[#247347]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#29965B]" />
                    {sellerStore.isOfficial
                      ? t("Official Store", "Duka Rasmi")
                      : t("Verified Seller", "Muuzaji Aliyethibitishwa")}
                  </span>
                </div>

                <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E8F3EC] text-[#17633F]">
                      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
                        <path d="M3 10.5 4.5 4h15L21 10.5M5 10.5V20h14v-9.5M9 20v-6h6v6M3 10.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </div>
                    <div className="min-w-0">
                      <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <span className="truncate">{sellerStore.storeName}</span>
                        {sellerStore.verified && (
                          <button
                            type="button"
                            onClick={() => setSellerInfoOpen((open) => !open)}
                            aria-label={t("View verified seller details", "Angalia taarifa za muuzaji aliyethibitishwa")}
                            aria-expanded={sellerInfoOpen}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-400"
                            title={t("Verified store details", "Taarifa za duka lililothibitishwa")}
                          >
                            <VerifiedBadge className="h-[15px] w-[15px]" />
                          </button>
                        )}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {sellerStore.contactName
                          ? `${t("Managed by", "Msimamizi")}: ${sellerStore.contactName}`
                          : t("Gamora Online Marketplace Seller", "Muuzaji wa Gamora Online")}
                      </p>
                    </div>
                  </div>

                  <span className="text-[11px] font-medium text-slate-500">
                    {t("Tap the blue badge for store details", "Bonyeza alama ya bluu kuona taarifa za duka")}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 border-t border-[#EAF1EC] bg-white px-3 py-3">
                  <button
                    type="button"
                    onClick={() => setSellerChatOpen(true)}
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#17633F] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#104D30] sm:flex-none"
                  >
                    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                      <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.8-3.2A7.5 7.5 0 1 1 20 11.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      <path d="M8.5 11.5h7M8.5 14.5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                    </svg>
                    {t("Chat with Seller", "Chat na Muuzaji")}
                  </button>
                  <a
                    href={sellerStore.isOfficial ? "/store/official" : `/store/${sellerStore.storeSlug || ""}`}
                    className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl border border-[#D6E7DC] bg-[#F5FAF6] px-4 py-2.5 text-xs font-bold text-[#176344] transition hover:bg-[#E8F4EC] sm:flex-none"
                  >
                    {t("View Store", "Tazama Duka")}
                  </a>
                </div>

                {sellerInfoOpen && (
                  <div className="border-t border-[#EAF1EC] bg-[#F8FBF9] px-3 py-3 sm:px-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          {sellerStore.isOfficial
                            ? t("Official Gamora Online Store", "Duka Rasmi la Gamora Online")
                            : t("Verified by Gamora Online", "Imethibitishwa na Gamora Online")}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {t("This store has passed marketplace verification.", "Duka hili limepitia uthibitisho wa marketplace.")}
                        </p>
                      </div>
                      {sellerStore.phone && (
                        <a
                          href={`tel:${sellerStore.phone.replace(/[^+\d]/g, "")}`}
                          className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#D7E5DC] bg-white px-3 py-2 text-xs font-semibold text-[#17633F] hover:bg-[#F0F7F2]"
                        >
                          <span aria-hidden="true">☎</span>
                          {sellerStore.phone}
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {sellerChatOpen && product && sellerStore && (
              <InlineProductChat
                productId={product.id}
                sellerName={sellerStore.storeName}
                onClose={() => {
                  setSellerChatOpen(false);
                  localStorage.setItem(`gamora-chat-open-${product.id}`, "false");
                }}
              />
            )}

            <div className="mt-4 flex w-full flex-wrap gap-2 sm:w-auto">
              <button
                type="button"
                onClick={addToCart}
                className="rounded-xl bg-[#E30613] px-5 py-3 text-xs font-semibold text-white shadow-sm transition hover:bg-red-700"
              >
                {t("Add to Cart", "Ongeza Kikapuni")}
              </button>
              <button
                type="button"
                onClick={buyNow}
                className="rounded-xl border border-[#E30613] px-5 py-3 text-xs font-semibold text-[#E30613] transition hover:bg-red-50"
              >
                {t("Buy Now", "Nunua Sasa")}
              </button>
            </div>

          </div>

        </div>

      </section>

      {/* ================= RELATED PRODUCTS ================= */}

      <RelatedProducts
        products={related}
        language={language}
      />

      {/* ================= REVIEWS ================= */}

      <section
        id="reviews"
        className="mx-auto max-w-6xl border-t border-slate-200 py-4"
      >

        <h2 className="text-sm font-medium text-slate-900">
          {t("Customer Reviews", "Maoni ya Wateja")}
        </h2>

        {/* REAL REVIEW SUMMARY */}

        <div className="mt-3 flex items-center gap-3">

          <span className="text-[26px] font-extrabold text-amber-500">
            {averageRating}
          </span>

          <div>

            <div className="text-sm text-amber-500">
              {"★".repeat(
                Math.round(
                  Number(averageRating) || 0
                )
              )}
              <span className="text-slate-300">
                {"★".repeat(
                  Math.max(
                    0,
                    5 -
                      Math.round(
                        Number(averageRating) || 0
                      )
                  )
                )}
              </span>
            </div>

            <p className="text-xs text-slate-400">
              {reviewCount}{" "}
              {reviewCount === 1
                ? "review"
                : "reviews"}
            </p>

          </div>

        </div>

        {/* GAMORA TEAM STARTER REVIEWS */}
        {starterReviews.length > 0 && (
          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-800">
                {t("Gamora Team Notes", "Maoni ya Timu ya Gamora")}
              </h3>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-semibold text-sky-700">
                Gamora Team
              </span>
            </div>

            <div className="space-y-3">
              {starterReviews.map((review) => (
                <article key={review.id} className="rounded-lg border border-sky-100 bg-sky-50/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      {review.author_name || "Gamora Team"}
                    </span>
                    <span className="text-sm text-amber-500">
                      {"★".repeat(review.rating)}
                      <span className="text-slate-300">
                        {"★".repeat(Math.max(0, 5 - review.rating))}
                      </span>
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-5 text-slate-600">
                    {review.comment}
                  </p>
                  <p className="mt-2 text-[10px] text-slate-400">
                    {t("Initial product note by Gamora", "Maoni ya awali ya bidhaa kutoka Gamora")}
                  </p>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* WRITE REVIEW */}

        {myReviewId && !reviewFormOpen ? (
          <div className="mt-6">
            {reviewEditCount < 1 ? (
              <button
                type="button"
                onClick={() => {
                  const ownReview = reviews.find((review) => review.id === myReviewId);
                  if (!ownReview) return;
                  setReviewRating(ownReview.rating);
                  setReviewComment(ownReview.comment);
                  setExistingReviewImageUrls(ownReview.image_urls || []);
                  setReviewImageFiles([]);
                  setReviewFormOpen(true);
                }}
                className="rounded-lg border border-sky-700 px-4 py-2 text-sm font-medium text-sky-700 hover:bg-sky-50"
              >
                Edit Review
              </button>
            ) : (
              <p className="text-xs text-slate-500">
                You have used your one allowed review edit.
              </p>
            )}
          </div>
        ) : !myReviewId || reviewFormOpen ? (
        <div className="mt-6 rounded-lg border border-slate-200 p-3">

          <h3 className="text-[14px] font-normal text-slate-800">
            {myReviewId ? "Edit Your Review" : t("Leave a Review", "Acha Maoni")}
          </h3>

          {/* STAR SELECTOR */}

          <div className="mt-2 flex gap-1">

            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() =>
                  setReviewRating(star)
                }
                aria-label={`Rate ${star} stars`}
                className={`text-lg transition ${
                  star <= reviewRating
                    ? "text-amber-400"
                    : "text-slate-300"
                }`}
              >
                ★
              </button>
            ))}

          </div>

          {/* COMMENT */}

          <textarea
            value={reviewComment}
            onChange={(e) =>
              setReviewComment(e.target.value)
            }
            placeholder="Write your comment..."
            className="mt-4 min-h-[110px] w-full resize-y rounded-xl border border-slate-200 p-3 text-[13px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-sky-700"
          />

          {/* OPTIONAL REVIEW PHOTOS */}
          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-700">
              {t("Add photos (optional)", "Ongeza picha (si lazima)")}
            </label>

            <input
              id="review-photo-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(event) => {
                const files = Array.from(event.target.files || []);

                if (files.length + existingReviewImageUrls.length > 5) {
                  alert("You can attach up to 5 images to a review.");
                  event.target.value = "";
                  return;
                }

                setReviewImageFiles(files);
              }}
              className="mt-2 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-medium"
            />

            <p className="mt-1 text-[11px] text-slate-400">
              JPG, PNG or WebP. Maximum 5MB each, up to 5 photos.
            </p>

            {existingReviewImageUrls.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {existingReviewImageUrls.map((url, index) => (
                  <img
                    key={index}
                    src={url}
                    alt="Review attachment"
                    className="h-16 w-16 rounded-lg border border-slate-200 object-cover"
                  />
                ))}
              </div>
            )}
          </div>

          {/* SUBMIT */}

          <button
            type="button"
            onClick={submitReview}
            disabled={reviewLoading}
            className="mt-3 rounded-xl bg-sky-700 px-5 py-3 text-[13px] font-normal text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {reviewLoading
              ? "Submitting..."
              : myReviewId
              ? "Update Review"
              : "Submit Review"}
          </button>

        </div>
        ) : null}

        {/* EXISTING REVIEWS */}

        <div className="mt-6 space-y-4">

          {reviews.length > 0 ? (
            reviews.map((review) => (
              <div
                key={review.id}
                className="rounded-lg border border-slate-200 p-3"
              >

                <p className="mb-1 text-sm font-semibold text-slate-800">
                  {review.reviewer_name || (review.user_id ? "Verified Customer" : "Customer")}
                </p>

                <div className="text-[15px] text-amber-400">
                  {"★".repeat(review.rating)}
                  <span className="text-slate-300">
                    {"★".repeat(
                      Math.max(
                        0,
                        5 - review.rating
                      )
                    )}
                  </span>
                </div>

                <p className="mt-2 text-[13px] leading-5 text-slate-600">
                  {review.comment}
                </p>

                {review.image_urls && review.image_urls.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {review.image_urls.map((url, index) => (
                      <a key={index} href={url} target="_blank" rel="noreferrer">
                        <img
                          src={url}
                          alt="Customer review"
                          className="h-20 w-20 rounded-lg border border-slate-200 object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}

                <p className="mt-2 text-[11px] text-slate-400">
                  {new Date(
                    review.created_at
                  ).toLocaleDateString()}
                </p>

              </div>
            ))
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center">

              <div className="text-lg text-slate-300">
                ★★★★★
              </div>

              <p className="mt-2 text-[13px] font-normal text-slate-400">
                No reviews yet.
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Be the first to review this product.
              </p>

            </div>
          )}

        </div>

      </section>

      {/* ================= MOBILE STICKY BAR ================= */}

      <div className="fixed bottom-4 right-4 z-50">
  <button
    type="button"
    onClick={() => router.push("/cart")}
    className="rounded-full bg-slate-900 px-5 py-3 text-xs font-medium text-white shadow-lg hover:bg-slate-800"
  >
    🛒 Cart ({cartCount})
  </button>
</div>

    </main>
  );
}
