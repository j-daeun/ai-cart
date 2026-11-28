import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { PaymentDisplayStatus } from "@/types/payment";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  const { orderNumber } = await params;
  const supabase = await createServerSupabaseClient();

  // 주문 + 주문 항목 + 최신 결제 시도 조회
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select(
      `
      id,
      order_number,
      total_amount,
      created_at,
      order_items (
        product_name,
        selected_options,
        quantity,
        subtotal
      ),
      payment_attempts (
        status,
        failure_reason,
        created_at
      )
    `
    )
    .eq("order_number", orderNumber)
    .order("created_at", { referencedTable: "payment_attempts", ascending: false })
    .limit(1, { referencedTable: "payment_attempts" })
    .single();

  if (orderError || !order) {
    return NextResponse.json(
      { error: "ORDER_NOT_FOUND", message: "주문을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  // 최신 결제 시도 상태
  const attempts = order.payment_attempts as Array<{
    status: string;
    failure_reason: string | null;
  }>;
  const latestAttempt = attempts?.[0];
  const rawStatus = latestAttempt?.status ?? "pending";
  const status = mapToDisplayStatus(rawStatus);

  const items = (
    order.order_items as Array<{
      product_name: string;
      selected_options: Record<string, string>;
      quantity: number;
      subtotal: number;
    }>
  ).map((item) => ({
    productName: item.product_name,
    selectedOptions: item.selected_options,
    quantity: item.quantity,
    subtotal: item.subtotal,
  }));

  return NextResponse.json({
    orderNumber: order.order_number,
    status,
    failureReason:
      status === "failed" ? (latestAttempt?.failure_reason ?? null) : null,
    items,
    totalAmount: order.total_amount,
    createdAt: order.created_at,
  });
}

function mapToDisplayStatus(raw: string): PaymentDisplayStatus {
  switch (raw) {
    case "confirmed":
      return "success";
    case "failed":
      return "failed";
    case "unknown":
      return "unknown";
    default:
      return "pending";
  }
}
