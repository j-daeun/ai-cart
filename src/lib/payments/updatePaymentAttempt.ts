/**
 * updatePaymentAttempt 서비스 함수
 * payment/fail Server Component에서 HTTP fetch 없이 직접 호출한다.
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function markPaymentFailed(
  idempotencyKey: string,
  failureCode: string | null,
  failureReason: string | null
): Promise<{ orderNumber: string }> {
  const supabase = await createServerSupabaseClient();

  const { data: attempt, error: attemptError } = await supabase
    .from("payment_attempts")
    .select("id, status, orders(order_number)")
    .eq("idempotency_key", idempotencyKey)
    .single();

  if (attemptError || !attempt) {
    throw new Error("ATTEMPT_NOT_FOUND");
  }

  const orderNumber = (
    attempt.orders as unknown as { order_number: string }
  ).order_number;

  // 멱등: 이미 confirmed/failed 상태이면 재처리 없이 반환
  if (attempt.status === "failed" || attempt.status === "confirmed") {
    return { orderNumber };
  }

  await supabase
    .from("payment_attempts")
    .update({
      status: "failed",
      failure_code: failureCode,
      failure_reason:
        failureReason ?? "결제가 취소되거나 실패했습니다.",
    })
    .eq("id", attempt.id);

  return { orderNumber };
}
