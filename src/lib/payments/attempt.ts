/**
 * createPaymentAttempt 서비스 함수
 *
 * create_payment_attempt PostgreSQL RPC를 호출한다.
 * RPC는 SELECT FOR UPDATE로 orders 행을 잠근 뒤:
 *   - 활성 시도(pending/unknown/confirmed) 없음 → INSERT → 'OK' 반환
 *   - 활성 시도 있음 → 'ATTEMPT_IN_PROGRESS' 반환
 *
 * 호출처: POST /api/orders (T026), POST /api/orders/[orderNumber]/payment-attempt (T028)
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";

export type CreatePaymentAttemptResult =
  | { idempotencyKey: string; amount: number }
  | { error: "ATTEMPT_IN_PROGRESS" };

export async function createPaymentAttempt(
  orderId: string,
  amount: number
): Promise<CreatePaymentAttemptResult> {
  const supabase = await createServerSupabaseClient();

  // idempotency_key: UUID (Toss SDK orderId로 사용)
  const idempotencyKey = crypto.randomUUID();

  const { data, error } = await supabase.rpc("create_payment_attempt", {
    p_order_id: orderId,
    p_idempotency_key: idempotencyKey,
    p_amount: amount,
  });

  if (error) throw new Error(error.message);

  if (data === "ATTEMPT_IN_PROGRESS") {
    return { error: "ATTEMPT_IN_PROGRESS" };
  }

  return { idempotencyKey, amount };
}
