import { notFound } from "next/navigation";
import { supabase } from "@/lib/supabase";
import OrderReceiptClient from "./OrderReceiptClient";

type OrderItem = {
  id?: number;
  name?: string;
  price?: number;
  quantity?: number;
  image?: string;
  selectedColor?: string;
  selectedSize?: string;
};

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "order_number,customer_name,customer_phone,customer_address,delivery_method,items,subtotal,discount_total,delivery_fee,total,status,created_at"
    )
    .eq("order_number", id)
    .maybeSingle();

  if (error || !order) {
    notFound();
  }

  const items = Array.isArray(order.items)
    ? (order.items as OrderItem[])
    : [];

  return (
    <OrderReceiptClient
      order={order}
      items={items}
      date={new Date(order.created_at).toLocaleDateString("en-GB")}
    />
  );
}
