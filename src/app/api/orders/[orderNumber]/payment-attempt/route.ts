import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createPaymentAttempt } from "@/lib/payments/attempt";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  const { orderNumber } = await params;
  const supabase = await createServerSupabaseClient();

  // 주문 조회
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id, total_amount")
    .eq("order_number", orderNumber)
    .single();

  if (orderError || !order) {
    return NextResponse.json(
      { error: "ORDER_NOT_FOUND", message: "주문을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  // 새 결제 시도 생성 (create_payment_attempt RPC — 멱등 보장)
  const result = await createPaymentAttempt(order.id, order.total_amount);

  if ("error" in result) {
    return NextResponse.json(
      {
        error: "ATTEMPT_IN_PROGRESS",
        message:
          "이미 진행 중인 결제 시도가 있습니다. 잠시 후 다시 시도해 주세요.",
      },
      { status: 409 }
    );
  }

  return NextResponse.json(
    { idempotencyKey: result.idempotencyKey, amount: result.amount },
    { status: 201 }
  );
}
