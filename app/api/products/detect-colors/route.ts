import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { isVerifiedAdmin } from "@/lib/server/admin-auth";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { validatePublicImageUrl } from "@/lib/server/safe-image-url";

import {
  detectProductColors,
} from "@/lib/product-color/detector";

import {
  MAX_IMAGE_SIZE_BYTES,
} from "@/lib/product-color/thresholds";

async function prepareImage(
  image: string,
  directory: string,
  index: number
): Promise<string> {
  if (image.startsWith("/")) {
    const publicRoot = path.resolve(process.cwd(), "public");
    const localPath = path.resolve(publicRoot, image.replace(/^\/+/, ""));
    if (!localPath.startsWith(`${publicRoot}${path.sep}`)) throw new Error("Invalid local image path");

    await fs.access(localPath);

    return localPath;
  }

  if (!(await validatePublicImageUrl(image))) {
    throw new Error(
      "Invalid product image URL"
    );
  }

  const response = await fetch(image, {
    signal: AbortSignal.timeout(30_000),
    redirect: "error",
  });

  if (!response.ok) {
    throw new Error(
      `Unable to download product image (${response.status})`
    );
  }

  const contentType =
    response.headers.get("content-type") || "";

  if (!contentType.startsWith("image/")) {
    throw new Error(
      "Product image URL did not return an image"
    );
  }

  const contentLength =
    Number(
      response.headers.get("content-length") || 0
    );

  if (
    contentLength >
    MAX_IMAGE_SIZE_BYTES
  ) {
    throw new Error(
      "Product image is too large"
    );
  }

  if (!response.body) throw new Error("Image response is empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMAGE_SIZE_BYTES) { await reader.cancel(); throw new Error("Product image is too large"); }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);

  if (
    buffer.length >
    MAX_IMAGE_SIZE_BYTES
  ) {
    throw new Error(
      "Product image is too large"
    );
  }

  const extension =
    contentType.includes("png")
      ? ".png"
      : contentType.includes("webp")
      ? ".webp"
      : contentType.includes("gif")
      ? ".gif"
      : ".jpg";

  const output = path.join(
    directory,
    `product-${index}${extension}`
  );

  await fs.writeFile(
    output,
    buffer
  );

  return output;
}

export async function POST(
  request: Request
) {
  if (!(await isVerifiedAdmin())) return NextResponse.json({ success: false, error: "Admin access is required." }, { status: 403 });
  const rate = await enforceRateLimit(request, "admin-color-detection", 10, 3600);
  if (!rate.allowed) return NextResponse.json({ success: false, error: "Color detection limit reached." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "gamora-color-"));

  try {
    const body =
      await request.json();

    const images: string[] =
      Array.isArray(body?.images)
        ? [
            ...new Set<string>(
              body.images.filter(
                (
                  value: unknown
                ): value is string =>
                  typeof value === "string" &&
                  value.trim().length > 0
              )
            ),
          ]
        : [];

    if (!images.length) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Product has no images",
        },
        { status: 400 }
      );
    }

    if (images.length > 20) {
      return NextResponse.json(
        {
          success: false,
          error:
            "A maximum of 20 product images can be analysed at once",
        },
        { status: 400 }
      );
    }

    const imagePaths: string[] = [];

    for (
      let index = 0;
      index < images.length;
      index++
    ) {
      imagePaths.push(
        await prepareImage(
          images[index],
          temporaryDirectory,
          index
        )
      );
    }

    const result =
      await detectProductColors(
        imagePaths
      );

    if (
      !result.success ||
      !result.colors.length
    ) {
      return NextResponse.json(
        {
          success: false,
          threshold:
            result.threshold,
          images_analyzed:
            result.images_analyzed,
          colors: [],
          error:
            "Unable to detect product colours. Please enter the colours manually or try again.",
        },
        { status: 422 }
      );
    }

    const imageDetections =
      Array.isArray(result.image_detections)
        ? result.image_detections.map(
            (item: any, detectionIndex: number) => {
              const originalImage =
                images[detectionIndex];

              return {
                ...item,
                image:
                  typeof originalImage === "string" &&
                  originalImage.trim()
                    ? originalImage
                    : item.image,
              };
            }
          )
        : [];

    return NextResponse.json({
      success: true,
      threshold:
        result.threshold,
      images_analyzed:
        result.images_analyzed,
      colors:
        result.colors,
      image_detections:
        imageDetections,
    });
  } catch (error) {
    console.error(
      "Product colour detection failed:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        colors: [],
        error:
          "Unable to detect product colours. Please enter the colours manually or try again.",
      },
      { status: 500 }
    );
  } finally {
    await fs.rm(
      temporaryDirectory,
      {
        recursive: true,
        force: true,
      }
    );
  }
}
