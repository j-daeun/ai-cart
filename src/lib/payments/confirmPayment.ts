/**
 * confirmPaymentAndUpdate 서비스 함수
 *
 * Server Component(payment/success/page.tsx)와 API route(confirm/route.ts)
 * 양쪽에서 HTTP fetch 없이 직접 호출한다.
 *
 * 멱등 처리: 이미 confirmed/failed 상태이면 Toss API 재호출 없이 저장된 결과 반환.
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { callTossConfirm } from "./toss";
import { confirmFakePayment } from "./fake";
import type { PaymentConfirmResponse } from "@/types/order";

export async function confirmPaymentAndUpdate(
  idempotencyKey: string, // payment_attempts.idempotency_key (= Toss orderId)
  paymentKey: string,
  amount: number
): Promise<PaymentConfirmResponse & { orderNumber: string }> {
  const supabase = await createServerSupabaseClient();

  // payment_attempts + orders 조인 조회
  const { data: attempt, error: attemptError } = await supabase
    .from("payment_attempts")
    .select("id, order_id, status, amount, failure_reason, orders(order_number)")
    .eq("idempotency_key", idempotencyKey)
    .single();

  if (attemptError || !attempt) {
    throw new Error("ATTEMPT_NOT_FOUND");
  }

  const orderNumber = (
    attempt.orders as unknown as { order_number: string }
  ).order_number;

  // 멱등 처리: 이미 확정 상태이면 재처리 없이 저장된 결과 반환
  if (attempt.status === "confirmed") {
    return { orderNumber, status: "confirmed", failureReason: null };
  }
  if (attempt.status === "failed") {
    return {
      orderNumber,
      status: "failed",
      failureReason: attempt.failure_reason ?? "결제에 실패했습니다.",
    };
  }

  // 금액 검증
  if (attempt.amount !== amount) {
    throw new Error("AMOUNT_MISMATCH");
  }

  const isFake =
    process.env.NEXT_PUBLIC_PAYMENT_PROVIDER === "fake" ||
    paymentKey.startsWith("fake_");

  try {
    const outcome = isFake
      ? await confirmFakePayment(idempotencyKey, paymentKey)
      : await callTossConfirm(paymentKey, idempotencyKey, amount);

    if (outcome.success) {
      await supabase
        .from("payment_attempts")
        .update({
          status: "confirmed",
          payment_key: paymentKey,
          pg_response: outcome.pgResponse,
        })
        .eq("id", attempt.id);

      return { orderNumber, status: "confirmed", failureReason: null };
    } else {
      await supabase
        .from("payment_attempts")
        .update({
          status: "failed",
          failure_code: outcome.failureCode,
          failure_reason: outcome.failureReason,
        })
        .eq("id", attempt.id);

      return {
        orderNumber,
        status: "failed",
        failureReason: outcome.failureReason,
      };
    }
  } catch {
    // 타임아웃·서버 오류 → unknown 상태로 보존
    await supabase
      .from("payment_attempts")
      .update({ status: "unknown" })
      .eq("id", attempt.id);

    return { orderNumber, status: "unknown", failureReason: null };
  }
}
