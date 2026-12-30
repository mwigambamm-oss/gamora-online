import https from "node:https";

export type DeliveryQuote = {
  distanceKm: number;
  distanceMeters: number | null;
  durationSeconds: number | null;
  deliveryFee: number;
  provider: string;
  pricingVersion: number;
  quoteCreatedAt: string;
};

const GAMORA_ORIGIN = {
  latitude: -6.82052,
  longitude: 39.27313,
};

const DELIVERY_RATE_PER_KM = 671;
const MIN_DELIVERY_FEE = 500;
const PRICING_VERSION = 1;

export function isInsideDarEsSalaam(
  latitude: number,
  longitude: number
): boolean {
  return (
    latitude >= -7.05 &&
    latitude <= -6.55 &&
    longitude >= 38.95 &&
    longitude <= 39.45
  );
}

export async function createDeliveryQuote(
  latitude: number,
  longitude: number
): Promise<DeliveryQuote> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Invalid delivery coordinates.");
  }

  const quoteCreatedAt = new Date().toISOString();

  if (!isInsideDarEsSalaam(latitude, longitude)) {
    return {
      distanceKm: 0,
      distanceMeters: null,
      durationSeconds: null,
      deliveryFee: 0,
      provider: "outside-dar",
      pricingVersion: PRICING_VERSION,
      quoteCreatedAt,
    };
  }

  const coordinates =
    `${GAMORA_ORIGIN.longitude},${GAMORA_ORIGIN.latitude};` +
    `${longitude},${latitude}`;

  const url =
    `https://router.project-osrm.org/route/v1/driving/${coordinates}` +
    "?overview=false";

  let data: any;

  try {
    data = await new Promise<any>((resolve, reject) => {
      const request = https.get(
        url,
        {
          family: 4,
          timeout: 10000,
          headers: {
            Accept: "application/json",
            "User-Agent": "GamoraOnline-Delivery/1.0",
          },
        },
        (response) => {
          const chunks: Buffer[] = [];

          response.on("data", (chunk: Buffer | string) => {
            chunks.push(
              Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
            );
          });

          response.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");

            if (
              !response.statusCode ||
              response.statusCode < 200 ||
              response.statusCode >= 300
            ) {
              reject(
                new Error(
                  `Routing service returned HTTP ${response.statusCode || "unknown"}.`
                )
              );
              return;
            }

            try {
              resolve(JSON.parse(body));
            } catch {
              reject(new Error("Routing service returned invalid JSON."));
            }
          });

          response.on("error", reject);
        }
      );

      request.setTimeout(10000, () => {
        request.destroy(new Error("Delivery route request timed out."));
      });

      request.on("error", reject);
    });
  } catch (error) {
    console.error("OSRM CONNECTION ERROR:", error);

    throw new Error(
      "Delivery route service is unavailable. Please try again."
    );
  }

  const route = data?.routes?.[0];

  if (
    data?.code !== "Ok" ||
    !Number.isFinite(route?.distance) ||
    !Number.isFinite(route?.duration) ||
    route.distance <= 0 ||
    route.duration <= 0
  ) {
    throw new Error(
      "A valid road route could not be found for this location."
    );
  }

  const distanceMeters = Math.round(route.distance);
  const distanceKm =
    Math.round((distanceMeters / 1000) * 10) / 10;

  const rawFee = distanceKm * DELIVERY_RATE_PER_KM;
  const roundedFee = Math.round(rawFee / 100) * 100;

  return {
    distanceKm,
    distanceMeters,
    durationSeconds: Math.ceil(route.duration),
    deliveryFee: Math.max(MIN_DELIVERY_FEE, roundedFee),
    provider: "osrm",
    pricingVersion: PRICING_VERSION,
    quoteCreatedAt,
  };
}
