import { NextRequest, NextResponse } from "next/server";
import { confirmPaymentAndUpdate } from "@/lib/payments/confirmPayment";

interface ConfirmBody {
  paymentKey: string;
  orderId: string; // = idempotencyKey
  amount: number;
}

export async function POST(request: NextRequest) {
  let body: ConfirmBody;
  try {
    body = (await request.json()) as ConfirmBody;
  } catch {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "요청 형식이 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const { paymentKey, orderId, amount } = body;

  if (!paymentKey || !orderId || !amount) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "필수 파라미터가 누락되었습니다." },
      { status: 400 }
    );
  }

  // confirmPaymentAndUpdate: 멱등 처리 포함
  // - 이미 confirmed/failed → Toss 재호출 없이 저장된 결과 반환
  // - pending/unknown → Toss/가짜 PG 호출 → DB 업데이트
  const result = await confirmPaymentAndUpdate(orderId, paymentKey, amount);

  if (result.status === "confirmed") {
    return NextResponse.json({
      orderNumber: result.orderNumber,
      status: "confirmed",
      failureReason: null,
    });
  }

  if (result.status === "failed") {
    return NextResponse.json({
      orderNumber: result.orderNumber,
      status: "failed",
      failureReason: result.failureReason,
    });
  }

  // unknown
  return NextResponse.json({
    orderNumber: result.orderNumber,
    status: "unknown",
    failureReason: null,
  });
}
