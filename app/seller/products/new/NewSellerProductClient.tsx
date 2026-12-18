"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function NewSellerProductClient() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [oldPrice, setOldPrice] = useState("");
  const [stock, setStock] = useState("1");
  const [description, setDescription] = useState("");
  const [colors, setColors] = useState("");
  const [sizes, setSizes] = useState("");
  const [features, setFeatures] = useState("");
  const [specifications, setSpecifications] = useState("");
  const [videos, setVideos] = useState("");
  const [weight, setWeight] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [upgradeRequired, setUpgradeRequired] = useState(false);

  function splitLines(value: string) {
    return value.split("\n").map((item) => item.trim()).filter(Boolean);
  }

  function handleFiles(selected: FileList | null) {
    if (!selected) return;

    const nextFiles = Array.from(selected).filter((file) => {
      const valid = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024;
      if (!valid) setMessage("Images must be JPG, PNG, WebP or GIF and no larger than 5 MB each.");
      return valid;
    });

    if (files.length + nextFiles.length > 10) {
      setMessage("You can upload up to 10 product images.");
      return;
    }

    setFiles((current) => [...current, ...nextFiles]);

    setPreviews((current) => [
      ...current,
      ...nextFiles.map((file) => URL.createObjectURL(file)),
    ]);
  }

  function removeImage(index: number) {
    URL.revokeObjectURL(previews[index]);

    setFiles((current) => current.filter((_, i) => i !== index));
    setPreviews((current) => current.filter((_, i) => i !== index));
  }

  async function submitProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (!files.length) {
      setMessage("Please upload at least one product image.");
      return;
    }

    setLoading(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.push("/account?next=/seller/products/new");
        return;
      }

      const eligibility = await fetch("/api/seller/products", { cache: "no-store" });
      if (!eligibility.ok) {
        const result = await eligibility.json().catch(() => ({}));
        throw new Error(result.error || "An approved seller account is required before uploading product images.");
      }

      const imageUrls: string[] = [];

      for (const file of files) {
        const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const path = `${user.id}/${crypto.randomUUID()}.${extension}`;

        const { error: uploadError } = await supabase.storage
          .from("product-images")
          .upload(path, file, {
            cacheControl: "3600",
            upsert: false,
            contentType: file.type,
          });

        if (uploadError) {
          throw new Error(`Image upload failed: ${uploadError.message}`);
        }

        const { data } = supabase.storage
          .from("product-images")
          .getPublicUrl(path);

        imageUrls.push(data.publicUrl);
      }

      const parsedSpecifications: Record<string, string> = {};

      for (const line of splitLines(specifications)) {
        const separator = line.indexOf(":");

        if (separator > 0) {
          const key = line.slice(0, separator).trim();
          const value = line.slice(separator + 1).trim();

          if (key && value) parsedSpecifications[key] = value;
        }
      }

      const response = await fetch("/api/seller/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          category,
          price,
          old_price: oldPrice || null,
          stock,
          description,
          images: imageUrls,
          colors: splitLines(colors),
          sizes: splitLines(sizes),
          key_features: splitLines(features),
          specifications: parsedSpecifications,
          videos: splitLines(videos),
          weight_kg: weight || null,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        if (
          result.code === "SUBSCRIPTION_REQUIRED" ||
          result.code === "PRODUCT_LIMIT_REACHED"
        ) {
          setUpgradeRequired(true);
        }
        throw new Error(result.error || "Product submission failed.");
      }

      setMessage("Product submitted successfully. It is waiting for admin approval.");
      router.push("/seller");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700";

  const labelClass = "block text-sm font-semibold text-gray-700";

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-green-700">GAMORA ONLINE</p>
            <h1 className="mt-1 text-2xl font-bold text-gray-900">
              Add New Product
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              Submit your product for review before it appears in the marketplace.
            </p>
          </div>

          <Link
            href="/seller"
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700"
          >
            Back to Dashboard
          </Link>
        </div>

        <form
          onSubmit={submitProduct}
          className="space-y-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm md:p-7"
        >
          <section className="grid gap-5 md:grid-cols-2">
            <label className={labelClass}>
              Product Name *
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={180}
                placeholder="e.g. Classic Canvas Sneakers"
              />
            </label>

            <label className={labelClass}>
              Category *
              <input
                className={inputClass}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
                placeholder="e.g. Shoes"
              />
            </label>

            <label className={labelClass}>
              Selling Price (TZS) *
              <input
                className={inputClass}
                type="number"
                min="1"
                step="1"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
            </label>

            <label className={labelClass}>
              Previous Price (TZS)
              <input
                className={inputClass}
                type="number"
                min="0"
                step="1"
                value={oldPrice}
                onChange={(e) => setOldPrice(e.target.value)}
              />
            </label>

            <label className={labelClass}>
              Available Stock *
              <input
                className={inputClass}
                type="number"
                min="0"
                step="1"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                required
              />
            </label>

            <label className={labelClass}>
              Weight (kg)
              <input
                className={inputClass}
                type="number"
                min="0"
                step="0.01"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="Optional"
              />
            </label>
          </section>

          <section>
            <label className={labelClass}>
              Product Description
              <textarea
                className={inputClass}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the product clearly in English..."
              />
            </label>
          </section>

          <section className="grid gap-5 md:grid-cols-2">
            <label className={labelClass}>
              Colours
              <textarea
                className={inputClass}
                rows={3}
                value={colors}
                onChange={(e) => setColors(e.target.value)}
                placeholder={"Black\nWhite\nBlue"}
              />
              <span className="mt-1 block text-xs font-normal text-gray-500">
                Enter one colour per line.
              </span>
            </label>

            <label className={labelClass}>
              Sizes
              <textarea
                className={inputClass}
                rows={3}
                value={sizes}
                onChange={(e) => setSizes(e.target.value)}
                placeholder={"S\nM\nL\nXL"}
              />
              <span className="mt-1 block text-xs font-normal text-gray-500">
                Enter one size per line.
              </span>
            </label>

            <label className={labelClass}>
              Key Features
              <textarea
                className={inputClass}
                rows={4}
                value={features}
                onChange={(e) => setFeatures(e.target.value)}
                placeholder={"Durable material\nComfortable design\nEasy to clean"}
              />
              <span className="mt-1 block text-xs font-normal text-gray-500">
                Enter one feature per line.
              </span>
            </label>

            <label className={labelClass}>
              Specifications
              <textarea
                className={inputClass}
                rows={4}
                value={specifications}
                onChange={(e) => setSpecifications(e.target.value)}
                placeholder={"Material: Canvas\nSole: Rubber\nGender: Unisex"}
              />
              <span className="mt-1 block text-xs font-normal text-gray-500">
                Use one specification per line in Name: Value format.
              </span>
            </label>
          </section>

          <section>
            <label className={labelClass}>
              Product Images *
              <input
                className={inputClass}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                onChange={(e) => handleFiles(e.target.files)}
              />
              <span className="mt-1 block text-xs font-normal text-gray-500">
                Upload multiple clear product images. The first image becomes the main image.
              </span>
            </label>

            {previews.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {previews.map((src, index) => (
                  <div
                    key={`${src}-${index}`}
                    className="relative overflow-hidden rounded-lg border border-gray-200"
                  >
                    <img
                      src={src}
                      alt={`Product image ${index + 1}`}
                      className="h-32 w-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(index)}
                      className="absolute right-1 top-1 rounded-md bg-white px-2 py-1 text-xs font-bold text-red-600 shadow"
                    >
                      Remove
                    </button>
                    {index === 0 && (
                      <span className="block bg-green-50 py-1 text-center text-xs font-semibold text-green-800">
                        Main Image
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <label className={labelClass}>
              Product Video URLs
              <textarea
                className={inputClass}
                rows={2}
                value={videos}
                onChange={(e) => setVideos(e.target.value)}
                placeholder="Paste one video URL per line (optional)"
              />
            </label>
          </section>

          {message && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p>{message}</p>
              {upgradeRequired && (
                <Link
                  href="/seller#upgrade-plan"
                  className="mt-3 inline-flex rounded-lg bg-green-700 px-4 py-2 font-semibold text-white transition hover:bg-green-800"
                >
                  Upgrade Plan
                </Link>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-green-700 px-5 py-3 font-bold text-white transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Uploading and submitting..." : "Submit Product for Approval"}
          </button>
        </form>
      </div>
    </main>
  );
}
