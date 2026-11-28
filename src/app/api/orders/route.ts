import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createPaymentAttempt } from "@/lib/payments/attempt";
import type { CheckoutItemInput, ShippingInfo, OrderSource } from "@/types/order";

interface CreateOrderBody {
  items: CheckoutItemInput[];
  shipping: ShippingInfo;
  source: OrderSource;
  totalAmount: number;
}

export async function POST(request: NextRequest) {
  let body: CreateOrderBody;
  try {
    body = (await request.json()) as CreateOrderBody;
  } catch {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "요청 형식이 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const { items, shipping, source, totalAmount } = body;

  // 필수 필드 검증
  if (
    !items?.length ||
    !shipping?.name ||
    !shipping?.phone ||
    !shipping?.address ||
    !source ||
    totalAmount == null
  ) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "필수 항목이 누락되었습니다." },
      { status: 400 }
    );
  }

  if (!["cart", "direct"].includes(source)) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "source 값이 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();

  // 금액 서버 측 재계산
  const serverTotal = items.reduce(
    (sum, item) => sum + item.productPrice * item.quantity,
    0
  );
  if (serverTotal !== totalAmount) {
    return NextResponse.json(
      {
        error: "AMOUNT_MISMATCH",
        message: "금액이 일치하지 않습니다. 페이지를 새로고침 후 다시 시도해 주세요.",
      },
      { status: 400 }
    );
  }

  // 재고 확인 (product_id + selected_options 기준)
  for (const item of items) {
    const { data: stocks, error: stockError } = await supabase
      .from("stocks")
      .select("quantity")
      .eq("product_id", item.productId)
      .eq("selected_options", item.selectedOptions)
      .maybeSingle();

    if (stockError) continue; // DB 오류 시 통과 (재고 없는 경우 아님)

    // stocks가 null이면 옵션 없는 상품 — product 자체 재고 확인
    if (stocks === null) {
      const { data: product } = await supabase
        .from("products")
        .select("is_sold_out")
        .eq("id", item.productId)
        .single();
      if (product?.is_sold_out) {
        return NextResponse.json(
          {
            error: "OUT_OF_STOCK",
            message: `'${item.productName}'은(는) 현재 품절된 상품입니다.`,
          },
          { status: 409 }
        );
      }
    } else if (stocks.quantity === 0) {
      return NextResponse.json(
        {
          error: "OUT_OF_STOCK",
          message: `'${item.productName}'은(는) 현재 품절된 상품입니다.`,
        },
        { status: 409 }
      );
    }
  }

  // 주문 생성
  const orderNumber = await generateOrderNumber(supabase);

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      order_number: orderNumber,
      guest_name: shipping.name,   // 로그 기록 금지 (개인정보)
      guest_phone: shipping.phone, // 로그 기록 금지 (개인정보)
      guest_address: shipping.address,
      total_amount: serverTotal,
      source,
    })
    .select("id")
    .single();

  if (orderError || !order) {
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "주문 생성에 실패했습니다." },
      { status: 500 }
    );
  }

  // 주문 항목 삽입
  const { error: itemsError } = await supabase.from("order_items").insert(
    items.map((item) => ({
      order_id: order.id,
      product_id: item.productId,
      product_name: item.productName,
      product_price: item.productPrice,
      selected_options: item.selectedOptions,
      quantity: item.quantity,
      subtotal: item.productPrice * item.quantity,
    }))
  );

  if (itemsError) {
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "주문 항목 저장에 실패했습니다." },
      { status: 500 }
    );
  }

  // 첫 결제 시도 생성
  const attemptResult = await createPaymentAttempt(order.id, serverTotal);

  if ("error" in attemptResult) {
    return NextResponse.json(
      { error: "ATTEMPT_IN_PROGRESS", message: "이미 진행 중인 결제가 있습니다." },
      { status: 409 }
    );
  }

  return NextResponse.json(
    {
      orderNumber,
      idempotencyKey: attemptResult.idempotencyKey,
      amount: attemptResult.amount,
    },
    { status: 201 }
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function generateOrderNumber(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any
): Promise<string> {
  // generate_order_number() PostgreSQL 함수 호출
  const { data, error } = await supabase.rpc("generate_order_number");
  if (error || !data) {
    // 폴백: 직접 생성 (RPC 실패 시)
    const date = new Date()
      .toLocaleDateString("ko-KR", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        timeZone: "Asia/Seoul",
      })
      .replace(/\./g, "")
      .replace(/\s/g, "");
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `ORD-${date}-${suffix}`;
  }
  return data as string;
}
