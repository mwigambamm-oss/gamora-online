"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrency as baseFormatCurrency, type Currency } from "@/lib/currency";
import { useCurrencyRate } from "@/lib/hooks/useCurrencyRate";
import { useLanguage } from "@/components/providers/LanguageProvider";

type CartItem = {
  id: number;
  name: string;
  name_sw?: string;
  price: number;
  basePrice?: number;
  oldPrice?: number;
  quantity: number;
  stock?: number;
  image?: string;
  selectedColor?: string;
  selectedSize?: string;
};

type Coordinates = {
  latitude: number;
  longitude: number;
};

type GeocodeResult = {
  lat: string;
  lon: string;
  display_name: string;
};

const DELIVERY_RATE_PER_KM = 671;
const MIN_DELIVERY_FEE = 500;

/*
 * Kama una coordinates halisi za Gamora unaweza kuziweka hapa.
 * Mfano:
 *
 * const GAMORA_LOCATION = {
 *   latitude: -6.7924,
 *   longitude: 39.2083,
 * };
 *
 * Kwa sasa mfumo utajaribu kutafuta Gamora automatically.
 */
const GAMORA_LOCATION: Coordinates = {
  latitude: -6.82669,
  longitude: 39.27426,
};

export default function CheckoutPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const t = (en: string, sw: string) => (language === "sw" ? sw : en);


  const [cart, setCart] = useState<CartItem[]>([]);
  const [currency, setCurrency] = useState<Currency>("TZS");
  const usdToTzsRate = useCurrencyRate();
  const formatCurrency = (amountTZS: number, selectedCurrency: Currency) =>
    baseFormatCurrency(amountTZS, selectedCurrency, usdToTzsRate);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [landmark, setLandmark] = useState("");

  const [paymentMethod, setPaymentMethod] = useState("");

  const [deliveryMethod, setDeliveryMethod] =
    useState<"delivery" | "pickup">("delivery");

  const [distanceKm, setDistanceKm] = useState(0);
  const [deliveryFee, setDeliveryFee] = useState(0);

  const [customerLocation, setCustomerLocation] =
    useState<Coordinates | null>(null);

  const [searchedLocationName, setSearchedLocationName] =
    useState("");

  const [locationLoading, setLocationLoading] =
    useState(false);

  const [locationMessage, setLocationMessage] =
    useState("");

  const [orderNumber, setOrderNumber] = useState("");
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const savedCurrency = localStorage.getItem("gamora_currency");

    if (savedCurrency === "TZS" || savedCurrency === "USD") {
      setCurrency(savedCurrency);
    }

    const saved = localStorage.getItem("gamora_cart");

    if (!saved) {
      return;
    }

    try {
      const parsed = JSON.parse(saved);

      if (Array.isArray(parsed)) {
        setCart(parsed);
      }
    } catch {
      setCart([]);
    }
  }, []);

  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      return (
        sum +
        Number(item.price) * Number(item.quantity)
      );
    }, 0);
  }, [cart]);

  const total =
    subtotal + deliveryFee;

  function resetCalculatedLocation() {
    setCustomerLocation(null);
    setSearchedLocationName("");
    setDistanceKm(0);
    setDeliveryFee(0);
    setLocationMessage("");
  }

  function calculateDeliveryFee(distance: number) {
    if (
      !Number.isFinite(distance) ||
      distance <= 0
    ) {
      setDistanceKm(0);
      setDeliveryFee(0);
      return;
    }

    const roundedDistance =
      Math.round(distance * 10) / 10;

    const rawFee =
      roundedDistance * DELIVERY_RATE_PER_KM;

    const roundedFee =
      Math.round(rawFee / 100) * 100;

    setDistanceKm(roundedDistance);

    setDeliveryFee(
      Math.max(
        MIN_DELIVERY_FEE,
        roundedFee
      )
    );
  }

  /*
   * Dar es Salaam delivery zone.
   * Locations outside this box are treated as outside Dar
   * and checkout delivery fee becomes TSh 0.
   */
  function isInsideDarEsSalaam(
    coordinates: Coordinates
  ): boolean {
    const { latitude, longitude } = coordinates;

    return (
      latitude >= -7.05 &&
      latitude <= -6.55 &&
      longitude >= 38.95 &&
      longitude <= 39.45
    );
  }

  function setLocationForCheckout(
    coordinates: Coordinates,
    locationName: string
  ) {
    setCustomerLocation(coordinates);
    setSearchedLocationName(locationName);

    if (!isInsideDarEsSalaam(coordinates)) {
      setDistanceKm(0);
      setDeliveryFee(0);

      setLocationMessage(
        `Location imepatikana • ${locationName} • Nje ya Dar es Salaam — delivery fee TSh 0`
      );

      return;
    }

    setLocationMessage(
      `Location imepatikana • ${locationName} • sasa tafuta umbali wa delivery`
    );
  }

  async function getGamoraLocation(): Promise<Coordinates | null> {
    if (GAMORA_LOCATION) {
      return GAMORA_LOCATION;
    }

    try {
      const query =
        "Gamora, Kariakoo, Dar es Salaam, Tanzania";

      const url =
        "https://nominatim.openstreetmap.org/search" +
        "?format=json" +
        "&limit=1" +
        "&q=" +
        encodeURIComponent(query);

      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
        },
      });

      if (!response.ok) {
        return null;
      }

      const results =
        (await response.json()) as GeocodeResult[];

      if (!results.length) {
        return null;
      }

      const latitude =
        Number(results[0].lat);

      const longitude =
        Number(results[0].lon);

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
      ) {
        return null;
      }

      return {
        latitude,
        longitude,
      };
    } catch (error) {
      console.error(
        "Gamora geocoding error:",
        error
      );

      return null;
    }
  }

  async function findLocation(
    searchText: string
  ): Promise<{
    coordinates: Coordinates;
    name: string;
  } | null> {
    try {
      /*
       * IMPORTANT:
       * Do not append Dar/Tanzania here.
       * The customer can search any place in the world.
       */
      const query = searchText.trim();

      const url =
        "https://nominatim.openstreetmap.org/search" +
        "?format=json" +
        "&limit=5" +
        "&addressdetails=1" +
        "&q=" +
        encodeURIComponent(query);

      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
        },
      });

      if (!response.ok) {
        return null;
      }

      const results =
        (await response.json()) as GeocodeResult[];

      if (!results.length) {
        return null;
      }

      const firstValid = results.find((item) => {
        return (
          Number.isFinite(Number(item.lat)) &&
          Number.isFinite(Number(item.lon))
        );
      });

      if (!firstValid) {
        return null;
      }

      return {
        coordinates: {
          latitude: Number(firstValid.lat),
          longitude: Number(firstValid.lon),
        },
        name: firstValid.display_name,
      };
    } catch (error) {
      console.error(
        "Location search error:",
        error
      );

      return null;
    }
  }

  async function calculateRoadDistance(
    origin: Coordinates,
    destination: Coordinates
  ): Promise<number | null> {
    try {
      const coordinates =
        `${origin.longitude},${origin.latitude};` +
        `${destination.longitude},${destination.latitude}`;

      const url =
        `https://router.project-osrm.org/route/v1/driving/${coordinates}` +
        "?overview=false";

      const response = await fetch(url);

      if (!response.ok) {
        return null;
      }

      const data = await response.json();

      const distanceMeters =
        data?.routes?.[0]?.distance;

      if (
        typeof distanceMeters !== "number" ||
        !Number.isFinite(distanceMeters)
      ) {
        return null;
      }

      return distanceMeters / 1000;
    } catch (error) {
      console.error(
        "Road distance error:",
        error
      );

      return null;
    }
  }

  async function searchLocationAndCalculate() {
    const query = address.trim();

    if (!query) {
      alert(
        "Andika location yako kwanza. Mfano: Sinza Madukani au Nairobi, Kenya"
      );
      return;
    }

    setLocationLoading(true);
    setLocationMessage(
      "Inatafuta location duniani..."
    );

    try {
      const result =
        await findLocation(query);

      if (!result) {
        setLocationMessage("");

        alert(
          `Location "${query}" haijapatikana. Jaribu kuandika jina la eneo, mji, nchi au address kamili.`
        );

        return;
      }

      setCustomerLocation(
        result.coordinates
      );

      setSearchedLocationName(
        result.name
      );

      setAddress(
        result.name
      );

      /*
       * Outside Dar:
       * allow checkout immediately with TSh 0 delivery fee.
       */
      if (!isInsideDarEsSalaam(result.coordinates)) {
        setDistanceKm(0);
        setDeliveryFee(0);

        setLocationMessage(
          `Location imepatikana • ${result.name} • Nje ya Dar es Salaam — delivery fee TSh 0`
        );

        return;
      }

      /*
       * Inside Dar:
       * calculate actual road distance and delivery fee.
       */
      const gamora =
        await getGamoraLocation();

      if (!gamora) {
        setLocationMessage("");

        alert(
          "Location ya Gamora haijapatikana kwenye ramani."
        );

        return;
      }

      const distance =
        await calculateRoadDistance(
          gamora,
          result.coordinates
        );

      if (distance === null) {
        setLocationMessage("");

        alert(
          "Location imepatikana lakini mfumo umeshindwa kupata umbali wa barabara. Jaribu tena."
        );

        return;
      }

      calculateDeliveryFee(distance);

      setLocationMessage(
        `Location imepatikana • ${(Math.round(distance * 10) / 10).toFixed(1)} KM kutoka Gamora`
      );
    } catch (error) {
      console.error(
        "Location calculation error:",
        error
      );

      setLocationMessage("");

      alert(
        "Kuna tatizo wakati wa kutafuta location."
      );
    } finally {
      setLocationLoading(false);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      alert(
        "Browser yako haisapoti location."
      );
      return;
    }

    setLocationLoading(true);
    setLocationMessage(
      "Inatafuta location yako duniani..."
    );

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const coordinates: Coordinates = {
          latitude:
            position.coords.latitude,
          longitude:
            position.coords.longitude,
        };

        try {
          /*
           * Reverse geocode GPS coordinates so the
           * customer gets a real readable address.
           */
          const reverseUrl =
            "https://nominatim.openstreetmap.org/reverse" +
            "?format=json" +
            "&addressdetails=1" +
            "&lat=" +
            encodeURIComponent(String(coordinates.latitude)) +
            "&lon=" +
            encodeURIComponent(String(coordinates.longitude));

          const reverseResponse =
            await fetch(reverseUrl, {
              headers: {
                Accept: "application/json",
              },
            });

          let locationName =
            `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`;

          if (reverseResponse.ok) {
            const reverseData =
              await reverseResponse.json();

            if (
              typeof reverseData?.display_name ===
              "string" &&
              reverseData.display_name.trim()
            ) {
              locationName =
                reverseData.display_name;
            }
          }

          setCustomerLocation(
            coordinates
          );

          setSearchedLocationName(
            locationName
          );

          setAddress(
            locationName
          );

          /*
           * Outside Dar:
           * no road-distance calculation.
           * Customer can continue checkout with TSh 0 delivery.
           */
          if (!isInsideDarEsSalaam(coordinates)) {
            setDistanceKm(0);
            setDeliveryFee(0);

            setLocationMessage(
              `Location yako imepatikana • ${locationName} • Nje ya Dar es Salaam — delivery fee TSh 0`
            );

            return;
          }

          /*
           * Inside Dar:
           * calculate actual road distance from Gamora.
           */
          const gamora =
            await getGamoraLocation();

          if (!gamora) {
            setLocationMessage("");

            alert(
              "Location ya Gamora haijapatikana kwenye ramani."
            );

            return;
          }

          const distance =
            await calculateRoadDistance(
              gamora,
              coordinates
            );

          if (distance === null) {
            setLocationMessage("");

            alert(
              "Location yako imepatikana lakini mfumo umeshindwa kupata umbali wa barabara. Jaribu tena."
            );

            return;
          }

          setSearchedLocationName(
            locationName
          );

          calculateDeliveryFee(distance);

          setLocationMessage(
            `Location yako imepatikana • ${(Math.round(distance * 10) / 10).toFixed(1)} KM kutoka Gamora`
          );
        } catch (error) {
          console.error(
            "GPS location error:",
            error
          );

          setLocationMessage("");

          alert(
            "Location imepatikana lakini imeshindikana kuikamilisha. Jaribu tena."
          );
        } finally {
          setLocationLoading(false);
        }
      },
      () => {
        setLocationLoading(false);
        setLocationMessage("");

        alert(
          "Imeshindikana kupata location. Ruhusu Location kwenye browser kisha jaribu tena."
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000,
      }
    );
  }

  function buildFullAddress() {
    return [
      address.trim(),
      area.trim(),
      landmark.trim(),
    ]
      .filter(Boolean)
      .join(", ");
  }

  async function placeOrder(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (!name.trim()) {
      alert("Weka jina lako.");
      return;
    }

    if (!phone.trim()) {
      alert("Weka namba ya simu.");
      return;
    }

    if (!cart.length) {
      alert("Cart yako haina bidhaa.");
      router.push("/cart");
      return;
    }

    if (
      deliveryMethod === "delivery"
    ) {
      if (!address.trim()) {
        alert(
          "Andika shipping address yako."
        );
        return;
      }

      if (!area.trim()) {
        alert(
          "Andika eneo/mtaa wako."
        );
        return;
      }

      if (!customerLocation) {
        alert(
          "Tafuta location kwanza ili mfumo uthibitishe eneo lako."
        );
        return;
      }

      if (
        isInsideDarEsSalaam(customerLocation) &&
        distanceKm <= 0
      ) {
        alert(
          "Tafuta location tena ili mfumo upate umbali na delivery fee."
        );
        return;
      }
    }

    if (!paymentMethod) {
      alert(
        t("Choose payment method.", "Chagua njia ya malipo.")
      );
      return;
    }

    setLoading(true);

    const newOrderNumber =
      "GAM-" +
      Date.now()
        .toString()
        .slice(-8);

    const fullAddress =
      deliveryMethod === "pickup"
        ? "Pickup"
        : buildFullAddress();

    const paymentAmount =
      deliveryMethod === "pickup"
        ? subtotal
        : total;

    console.log("CHECKOUT CART:", cart);

    const order = {
      id: newOrderNumber,

      customer: {
        name: name.trim(),
        phone: phone.trim(),
        address: fullAddress,
        notes: landmark.trim(),
      },

      location:
        deliveryMethod === "pickup"
          ? null
          : customerLocation,

      distanceKm:
        deliveryMethod === "pickup"
          ? 0
          : distanceKm,

      deliveryFee:
        deliveryMethod === "pickup"
          ? 0
          : deliveryFee,

      deliveryMethod,

      items: cart.map((item) => ({
        ...item,
        image: item.image || "",
      })),

      subtotal,


      total: paymentAmount,

      paymentMethod,

      status: "Pending",

      createdAt:
        new Date().toISOString(),
    };

    try {
      const response = await fetch(
        "/api/orders",
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify(order),
        }
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result?.error ||
            "Failed to save order"
        );
      }

      let paymentIssue = "";
      if (
        paymentMethod === "M-Pesa" ||
        paymentMethod === "Mix by Yas"
      ) {
        const network =
          paymentMethod === "M-Pesa"
            ? "mpesa"
            : "mixx";

        const paymentResponse =
          await fetch(
            "/api/payments/stakaba",
            {
              method: "POST",

              headers: {
                "Content-Type":
                  "application/json",
              },

              body: JSON.stringify({
                amount:
                  Number(result.total),
                mobileNumber:
                  phone,
                network,
                orderId:
                  newOrderNumber,
              }),
            }
          );

        if (!paymentResponse.ok) {
          const paymentResult = await paymentResponse.json().catch(() => ({}));
          paymentIssue = paymentResult?.error || "The order was saved, but the payment request could not be started. Please contact support with your order number.";
        }
      }

      localStorage.removeItem(
        "gamora_cart"
      );

      setOrderNumber(
        newOrderNumber
      );

      setOrderPlaced(true);
      if (paymentIssue) alert(paymentIssue);
    } catch (error) {
      console.error(
        "Order error:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Order imeshindikana."
      );
    } finally {
      setLoading(false);
    }
  }

  if (orderPlaced) {
    const receiptAddress =
      deliveryMethod === "pickup"
        ? "Pickup"
        : [address.trim(), area.trim(), landmark.trim()]
            .filter(Boolean)
            .join(", ");

    const receiptDate = new Date();

    async function downloadReceipt() {
      const { jsPDF } = await import("jspdf");
      const QRCodeModule = await import("qrcode");
      const QRCode = QRCodeModule.default ?? QRCodeModule;

      const receiptUrl =
        `${window.location.origin}/order/${encodeURIComponent(orderNumber)}`;

      const qrDataUrl = await QRCode.toDataURL(receiptUrl, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: "M",
      });

      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();

      const burgundy = "#800020";
      const red = "#E30613";
      const dark = "#191919";
      const gray = "#696969";
      const light = "#F7F7F7";

      const money = (value: number) =>
        formatCurrency(Number(value || 0), currency);

      // Page background
      doc.setFillColor(burgundy);
      doc.rect(0, 0, pageWidth, pageHeight, "F");

      // Main white receipt card
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(12, 10, pageWidth - 24, pageHeight - 20, 5, 5, "F");

      let y = 22;

      // Logo
      try {
        const logoResponse = await fetch(
          `${window.location.origin}/gamora-logo.png`
        );
        const logoBlob = await logoResponse.blob();

        const logoDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(logoBlob);
        });

        doc.addImage(logoDataUrl, "PNG", pageWidth / 2 - 13, y, 26, 26);
        y += 31;
      } catch {
        y += 5;
      }

      // Brand
      doc.setTextColor(dark);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("GAMORA ONLINE", pageWidth / 2, y, {
        align: "center",
      });

      y += 6;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(gray);
      doc.text("Your Online Marketplace", pageWidth / 2, y, {
        align: "center",
      });

      y += 4;

      doc.text("gamoraonline.co.tz", pageWidth / 2, y, {
        align: "center",
      });

      y += 10;

      // Receipt title
      doc.setTextColor(red);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.text("RECEIPT", pageWidth / 2, y, {
        align: "center",
      });

      y += 9;

      // Information box
      doc.setFillColor(light);
      doc.roundedRect(19, y, pageWidth - 38, 54, 3, 3, "F");

      const infoX = 24;
      const valueX = pageWidth - 24;

      const infoRow = (
        label: string,
        value: string,
        offset: number
      ) => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(gray);
        doc.text(label, infoX, y + offset);

        doc.setFont("helvetica", "bold");
        doc.setTextColor(dark);

        const maxWidth = pageWidth - 70;
        const lines = doc.splitTextToSize(value || "-", maxWidth);

        doc.text(lines, valueX, y + offset, {
          align: "right",
        });
      };

      infoRow("Order Number", orderNumber, 9);
      infoRow(
        "Date",
        receiptDate.toLocaleDateString("en-GB"),
        17
      );
      infoRow("Customer", name.trim(), 25);
      infoRow("Phone", phone.trim(), 33);
      infoRow("Payment", paymentMethod, 41);

      const deliveryText =
        receiptAddress.length > 75
          ? `${receiptAddress.slice(0, 72)}...`
          : receiptAddress;

      infoRow("Delivery", deliveryText, 49);

      y += 62;

      // Status
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(red);
      doc.text("PAYMENT STATUS: PENDING", 24, y);

      doc.text("ORDER STATUS: PENDING", pageWidth - 24, y, {
        align: "right",
      });

      y += 8;

      // Divider
      doc.setDrawColor(220, 220, 220);
      doc.line(20, y, pageWidth - 20, y);

      y += 8;

      // Items
      doc.setTextColor(dark);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("ORDER ITEMS", 24, y);

      y += 7;

      cart.forEach((item) => {
        const quantity = Number(item.quantity || 0);
        const itemPrice = Number(item.price || 0);
        const itemTotal = itemPrice * quantity;

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(dark);

        const itemName = doc.splitTextToSize(
          String(item.name || "Product"),
          115
        );

        doc.text(itemName, 24, y);

        const nameHeight = itemName.length * 4;

        doc.setFont("helvetica", "normal");
        doc.setTextColor(gray);
        doc.setFontSize(7);

        doc.text(
          `Qty: ${quantity} × ${money(itemPrice)}`,
          24,
          y + nameHeight + 2
        );

        doc.setFont("helvetica", "bold");
        doc.setTextColor(dark);
        doc.setFontSize(8);

        doc.text(
          money(itemTotal),
          pageWidth - 24,
          y,
          { align: "right" }
        );

        y += Math.max(13, nameHeight + 8);
      });

      doc.setDrawColor(220, 220, 220);
      doc.line(20, y, pageWidth - 20, y);

      y += 8;

      // Totals
      const totalRow = (
        label: string,
        value: string,
        bold = false
      ) => {
        doc.setFont("helvetica", bold ? "bold" : "normal");
        doc.setFontSize(bold ? 11 : 8);
        doc.setTextColor(bold ? dark : gray);

        doc.text(label, 24, y);
        doc.text(value, pageWidth - 24, y, {
          align: "right",
        });

        y += bold ? 7 : 6;
      };

      totalRow("Subtotal", money(subtotal));

      if (Number(deliveryFee) > 0) {
        totalRow("Delivery Fee", money(deliveryFee));
      }

      if (distanceKm > 0) {
        totalRow("Distance", `${distanceKm.toFixed(1)} KM`);
      }

      y += 2;

      // Total box
      doc.setFillColor(red);
      doc.roundedRect(
        20,
        y,
        pageWidth - 40,
        22,
        3,
        3,
        "F"
      );

      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("TOTAL", 27, y + 9);

      doc.setFontSize(15);
      doc.text(
        money(total),
        pageWidth - 27,
        y + 10,
        { align: "right" }
      );

      y += 31;

      // QR section
      doc.setTextColor(dark);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text(
        "SCAN TO VERIFY ORDER",
        pageWidth / 2,
        y,
        { align: "center" }
      );

      y += 4;

      doc.addImage(
        qrDataUrl,
        "PNG",
        pageWidth / 2 - 22,
        y,
        44,
        44
      );

      y += 48;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(gray);

      doc.text(
        receiptUrl,
        pageWidth / 2,
        y,
        { align: "center" }
      );

      y += 9;

      doc.setFontSize(7);
      doc.text(
        "Thank you for shopping with GAMORA ONLINE!",
        pageWidth / 2,
        y,
        { align: "center" }
      );

      // Download
      doc.save(`Gamora-Receipt-${orderNumber}.pdf`);
    }


    return (
      <main className="min-h-screen bg-[#800020] p-5">
        <div className="mx-auto max-w-xl overflow-hidden rounded-3xl bg-[#800020] text-white shadow-2xl">
          <div className="px-5 pb-4 pt-8 text-center">
            <img
              src="/gamora-logo.png"
              alt="Gamora Online"
              className="mx-auto h-20 w-20 object-contain"
            />

            <h1 className="mt-3 text-2xl font-black tracking-wide">
              GAMORA ONLINE
            </h1>

            <p className="mt-1 text-sm text-pink-100">
              {t("Order received", "Order imepokelewa")}
            </p>

            <p className="mt-3 text-xs text-pink-100">
              {t(
                "Your order has been submitted successfully.",
                "Order yako imewasilishwa kikamilifu."
              )}
            </p>
          </div>

          <div className="mx-3 rounded-3xl bg-white p-5 text-slate-900">
            <div className="text-center">
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                Receipt
              </p>

              <p className="mt-1 text-lg font-black text-[#800020]">
                {orderNumber}
              </p>
            </div>

            <div className="mt-5 space-y-2 rounded-xl bg-slate-50 p-4 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Customer</span>
                <strong>{name.trim()}</strong>
              </div>

              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Phone</span>
                <strong>{phone.trim()}</strong>
              </div>

              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Delivery</span>
                <strong className="max-w-[65%] text-right">
                  {receiptAddress}
                </strong>
              </div>

              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Payment</span>
                <strong>{paymentMethod}</strong>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {cart.map((item, index) => (
                <div
                  key={`${item.id}-${index}`}
                  className="flex items-center justify-between gap-3 border-b pb-2 text-xs"
                >
                  <div>
                    <div className="font-bold">
                      {item.name}
                    </div>
                    <div className="text-slate-500">
                      Qty: {Number(item.quantity)}
                    </div>
                  </div>

                  <strong>
                    {formatCurrency(
                      Number(item.price) *
                        Number(item.quantity),
                      currency
                    )}
                  </strong>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-2 text-xs">


              <div className="flex justify-between">
                <span>Subtotal</span>
                <strong>
                  {formatCurrency(subtotal, currency)}
                </strong>
              </div>

              <div className="flex justify-between">
                <span>Delivery</span>
                <strong>
                  {formatCurrency(deliveryFee, currency)}
                </strong>
              </div>

              {distanceKm > 0 && (
                <div className="flex justify-between">
                  <span>Distance</span>
                  <strong>
                    {distanceKm.toFixed(1)} KM
                  </strong>
                </div>
              )}
            </div>

            <div className="mt-4 rounded-2xl bg-[#E30613] p-4 text-white">
              <div className="text-xs font-bold uppercase tracking-wider">
                Total
              </div>
              <div className="mt-1 text-2xl font-black">
                {formatCurrency(total, currency)}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={downloadReceipt}
                className="rounded-xl bg-[#800020] px-4 py-3 text-sm font-black text-white shadow-md transition hover:bg-[#650018]"
              >
                Download Receipt
              </button>

              <a
                href="/"
                className="rounded-xl border border-[#800020] px-4 py-3 text-center text-sm font-black text-[#800020] transition hover:bg-pink-50"
              >
                {t("Back Home", "Rudi Home")}
              </a>
            </div>
          </div>

          <p className="px-5 py-5 text-center text-xs text-pink-100">
            GAMORA ONLINE · gamoraonline.co.tz
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-5 pb-10">
      <div className="mx-auto max-w-2xl rounded-3xl bg-white p-5 shadow md:p-4">
        <h1 className="text-lg font-medium text-slate-900">
          {t("GAMORA ONLINE Checkout", "GAMORA ONLINE Malipo")}
        </h1>

        <p className="mt-2 text-xs text-slate-500">
          {t("Enter your details so we can deliver your products.", "Weka taarifa zako ili tukuletee bidhaa.")}
        </p>
<div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
  <h2 className="mb-3 text-xs font-black text-slate-800">
    🛒 {t("Your Products", "Bidhaa zako")}
  </h2>

  <div className="space-y-3">
    {cart.map((item) => (
      <div
        key={item.id}
        className="flex items-center justify-between gap-3 rounded-lg bg-white p-3"
      >
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => router.push(`/product/${item.id}`)}
            aria-label={t("View product details", "Angalia maelezo ya bidhaa")}
            className="shrink-0 cursor-pointer"
          >
            {item.image ? (
              <img
                src={item.image}
                alt={language === "sw" ? (item.name_sw || item.name) : item.name}
                className="h-16 w-16 rounded-lg object-contain"
              />
            ) : (
              <span className="flex h-16 w-16 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400">
                {t("Image", "Picha")}
              </span>
            )}
          </button>

          <div className="min-w-0">
            <button
              type="button"
              onClick={() => router.push(`/product/${item.id}`)}
              className="cursor-pointer text-left text-xs font-bold text-slate-800 hover:text-red-600"
            >
              {language === "sw" ? (item.name_sw || item.name) : item.name}
            </button>

            <p className="text-xs text-slate-500">
              {t("Qty:", "Idadi:")} {item.quantity}
            </p>

            <button
              type="button"
              onClick={() => router.push(`/product/${item.id}`)}
              className="mt-1 cursor-pointer text-xs font-semibold text-red-600 hover:underline"
            >
              {t("View details / Add more", "Angalia maelezo / Ongeza bidhaa")}
            </button>
          </div>
        </div>

        <p className="shrink-0 text-xs font-bold text-sky-700">
          {formatCurrency(
            Number(item.price) * Number(item.quantity),
            currency
          )}
        </p>
      </div>
    ))}
  </div>
</div>

        <div className="mt-6">
          <label className="mb-2 block text-xs font-bold text-slate-700">
            {t("Delivery Method", "Njia ya kupokea bidhaa")}
          </label>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setDeliveryMethod(
                  "delivery"
                );
              }}
              className={`rounded-lg border-2 p-3 text-xs font-bold transition ${
                deliveryMethod ===
                "delivery"
                  ? "border-sky-700 bg-sky-50 text-sky-700"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              🚚 {t("Delivery", "Usafirishaji")}
            </button>

            <button
              type="button"
              onClick={() => {
                setDeliveryMethod(
                  "pickup"
                );
                setDistanceKm(0);
                setDeliveryFee(0);
                setCustomerLocation(
                  null
                );
              }}
              className={`rounded-lg border-2 p-3 text-xs font-bold transition ${
                deliveryMethod ===
                "pickup"
                  ? "border-sky-700 bg-sky-50 text-sky-700"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              🏪 {t("Pickup", "Kuchukua Dukani")}
            </button>
          </div>
        </div>

        <form
          onSubmit={placeOrder}
          className="mt-4 space-y-4"
        >
          <input
            required
            className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none transition focus:border-sky-700"
            placeholder={t("Full Name", "Jina kamili")}
            value={name}
            onChange={(e) =>
              setName(e.target.value)
            }
          />

          <input
            required
            type="tel"
            className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none transition focus:border-sky-700"
            placeholder={t("Phone Number", "Namba ya simu")}
            value={phone}
            onChange={(e) =>
              setPhone(e.target.value)
            }
          />

          {deliveryMethod ===
            "delivery" && (
            <>
              <div>
                <label className="mb-2 block text-xs font-bold text-slate-700">
                  {t("Shipping Address", "Anwani ya Usafirishaji")}
                </label>

                <textarea
                  required
                  rows={3}
                  className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none transition focus:border-sky-700"
                  placeholder={t("Enter your location, e.g. Sinza Madukani", "Andika location yako, mfano: Sinza Madukani")}
                  value={address}
                  onChange={(e) => {
                    setAddress(
                      e.target.value
                    );
                    resetCalculatedLocation();
                  }}
                />

                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={
                      searchLocationAndCalculate
                    }
                    disabled={
                      locationLoading
                    }
                    className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {locationLoading
                      ? "⏳ Inatafuta..."
                      : t("🔎 Find Location & Calculate KM", "🔎 Tafuta Location & Hesabu KM")}
                  </button>

                  <button
                    type="button"
                    onClick={
                      useMyLocation
                    }
                    disabled={
                      locationLoading
                    }
                    className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700 transition hover:bg-sky-100 disabled:opacity-60"
                  >
                    📍 {t("Use My Location", "Tumia Location Yangu")}
                  </button>
                </div>

                {locationMessage && (
                  <div className="mt-3 rounded-lg bg-green-50 p-3">
                    <p className="text-xs font-bold text-green-700">
                      ✅ {locationMessage}
                    </p>
                  </div>
                )}

                {searchedLocationName && (
                  <div className="mt-2 rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-bold text-slate-400">
                      {t("LOCATION FOUND", "LOCATION ILIYOPATIKANA")}
                    </p>

                    <p className="mt-1 text-xs text-slate-600">
                      {searchedLocationName}
                    </p>
                  </div>
                )}

                <p className="mt-2 text-xs text-slate-400">
                  {t(
                    "Example: Sinza Madukani, Mwenge, Kariakoo, Mbezi Beach.",
                    "Mfano: Sinza Madukani, Mwenge, Kariakoo, Mbezi Beach."
                  )}
                </p>
              </div>

              <input
                required
                className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none transition focus:border-sky-700"
                placeholder={t("Street / Area / Ward", "Mtaa / Eneo / Kata")}
                value={area}
                onChange={(e) =>
                  setArea(e.target.value)
                }
              />

              <input
                className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none transition focus:border-sky-700"
                placeholder={t("Landmark (e.g. near...)", "Landmark (mfano: karibu na...)")}
                value={landmark}
                onChange={(e) =>
                  setLandmark(
                    e.target.value
                  )
                }
              />

              <div className="rounded-2xl border border-sky-100 bg-sky-50 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-sky-800">
                      📍 {t("Delivery Estimate", "Makadirio ya Usafirishaji")}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      {t(
                      "The system automatically estimates the road distance.",
                      "Mfumo unakadiria umbali wa barabara automatically."
                    )}
                    </p>
                  </div>

                  <div className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-700">
                    {formatCurrency(671, currency)}/KM
                  </div>
                </div>

                {distanceKm > 0 ? (
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-white p-4">
                      <p className="text-xs font-bold text-slate-400">
                        {t("DISTANCE", "UMBALI")}
                      </p>

                      <p className="mt-1 text-base font-bold text-sky-700">
                        {distanceKm.toFixed(
                          1
                        )}
                        <span className="ml-1 text-xs">
                          KM
                        </span>
                      </p>
                    </div>

                    <div className="rounded-lg bg-white p-4">
                      <p className="text-xs font-bold text-slate-400">
                        DELIVERY
                      </p>

                      <p className="mt-1 text-base font-bold text-sky-700">
                        {formatCurrency(deliveryFee, currency)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg bg-white p-4 text-center">
                    <p className="text-xs font-bold text-slate-500">
                      {t("Enter your location above", "Andika location hapo juu")}
                    </p>

                    <p className="mt-1 text-xs text-slate-400">
                      {t("then click", "kisha bonyeza")}
                      <strong>
                        {" "}
                        {t(
                          "Find Location & Calculate KM",
                          "Tafuta Location & Hesabu KM"
                        )}
                      </strong>
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          <select
            required
            className="w-full rounded-lg border border-slate-200 p-3 text-xs outline-none transition focus:border-sky-700"
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(
                e.target.value
              )
            }
          >
            <option value="">
              {t("Choose payment method", "Chagua njia ya malipo")}
            </option>

            <option value="M-Pesa">
              M-Pesa
            </option>

            <option value="Mix by Yas">
              Mix by Yas
            </option>

            <option value="NMB Bank">
              NMB Bank
            </option>

            <option value="CRDB Bank">
              CRDB Bank
            </option>

            <option value="Cash">
              Cash
            </option>
          </select>

          {paymentMethod === "M-Pesa" && (
            <div className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3">
              <p className="text-xs font-semibold text-green-800">
                {t("M-Pesa Payment", "Malipo ya M-Pesa")}
              </p>

              <p className="mt-1 text-sm font-bold tracking-wide text-slate-900">
                0798555221
              </p>

              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                {t(
                  "Payment is currently under the name Sokoro Mwigamba while Gamora accounts are being prepared. Make sure the payer's name matches the name entered on your order.",
                  "Malipo kwa sasa yapo kwa jina la Sokoro Mwigamba wakati akaunti za Gamora zinaandaliwa. Hakikisha jina la anayefanya malipo linafanana na jina uliloandika kwenye order."
                )}
              </p>
            </div>
          )}

          {paymentMethod === "Mix by Yas" && (
            <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3">
              <p className="text-xs font-semibold text-sky-800">
                {t("Mix by Yas Payment", "Malipo ya Mix by Yas")}
              </p>

              <p className="mt-1 text-[10px] text-slate-500">
                {t("Lipa number", "Namba ya Lipa")}
              </p>
              <p className="text-sm font-bold tracking-wide text-slate-900">
                433064356
              </p>

              <p className="mt-2 text-[10px] text-slate-500">
                {t("Phone number", "Namba ya simu")}
              </p>
              <p className="text-sm font-bold tracking-wide text-slate-900">
                0676285283
              </p>

              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                {t(
                  "Payment is currently under the name Sokoro Mwigamba while Gamora accounts are being prepared. Make sure the payer's name matches the name entered on your order.",
                  "Malipo kwa sasa yapo kwa jina la Sokoro Mwigamba wakati akaunti za Gamora zinaandaliwa. Hakikisha jina la anayefanya malipo linafanana na jina uliloandika kwenye order."
                )}
              </p>
            </div>
          )}

          {paymentMethod === "NMB Bank" && (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-xs font-semibold text-emerald-800">
                {t("NMB Bank", "Benki ya NMB")}
              </p>

              <p className="mt-1 text-sm font-bold tracking-wide text-slate-900">
                20510105556
              </p>

              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                {t(
                  "Payment is currently under the name Sokoro Mwigamba while Gamora accounts are being prepared. Make sure the payer's name matches the name entered on your order.",
                  "Malipo kwa sasa yapo kwa jina la Sokoro Mwigamba wakati akaunti za Gamora zinaandaliwa. Hakikisha jina la anayefanya malipo linafanana na jina uliloandika kwenye order."
                )}
              </p>
            </div>
          )}

          {paymentMethod === "CRDB Bank" && (
            <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
              <p className="text-xs font-semibold text-orange-800">
                {t("CRDB Bank", "Benki ya CRDB")}
              </p>

              <p className="mt-1 text-sm font-bold tracking-wide text-slate-900">
                01520013RMG00
              </p>

              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                {t(
                  "Payment is currently under the name Sokoro Mwigamba while Gamora accounts are being prepared. Make sure the payer's name matches the name entered on your order.",
                  "Malipo kwa sasa yapo kwa jina la Sokoro Mwigamba wakati akaunti za Gamora zinaandaliwa. Hakikisha jina la anayefanya malipo linafanana na jina uliloandika kwenye order."
                )}
              </p>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex justify-between text-xs">
              <span className="text-slate-500">
                {t("Product", "Bidhaa")}
              </span>

              <span className="font-bold text-slate-800">
                {formatCurrency(subtotal, currency)}
              </span>
            </div>

            <div className="mt-2 flex justify-between text-xs">
              <span className="text-slate-500">
                {t("Delivery", "Usafirishaji")}
              </span>

              <span className="font-bold text-slate-800">
                {formatCurrency(deliveryFee, currency)}
              </span>
            </div>

            {customerLocation && !isInsideDarEsSalaam(customerLocation) && (
              <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-3">
                <p className="text-xs font-semibold text-sky-800">
                  {t(
                    "Shipping cost will be calculated separately.",
                    "Gharama ya usafirishaji itahesabiwa tofauti."
                  )}
                </p>
                <p className="mt-1 text-[11px] leading-4 text-sky-700">
                  {t(
                    "Please place your order and request the shipping cost. Our team will contact you with the available shipping options and cost.",
                    "Weka order yako kisha request gharama ya usafirishaji. Timu yetu itawasiliana nawe kuhusu njia za usafirishaji zinazopatikana na gharama yake."
                  )}
                </p>
              </div>
            )}

            <div className="mt-3 flex justify-between border-t border-slate-200 pt-3 text-xs font-normal">
              <span>{t("Total", "Jumla")}</span>

              <span className="text-sky-700">
                {formatCurrency(total, currency)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-sky-700 px-3 py-2 text-xs font-normal text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading
              ? t("Placing Order...", "Inaweka Order...")
              : t("Place Order", "Weka Order")}
          </button>
        </form>
      </div>
    </main>
  );
}
