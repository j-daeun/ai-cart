/**
 * 가짜 PG 서버 측 처리 모듈 (E2E 테스트 전용)
 * NEXT_PUBLIC_PAYMENT_PROVIDER=fake 일 때만 사용
 */

import type { TossConfirmOutcome } from "./toss";

/**
 * confirmFakePayment
 * paymentKey가 "fake_pk_loss_" 접두사를 포함하면 오류 반환 (loss 시나리오 주입).
 * 그 외 모든 경우는 성공 반환.
 */
export async function confirmFakePayment(
  idempotencyKey: string,
  paymentKey?: string
): Promise<TossConfirmOutcome> {
  // loss 시나리오: fake-pg가 fake_pk_loss_ 접두사 paymentKey를 넘겼을 때 오류 주입
  if (
    idempotencyKey.includes("loss_") ||
    paymentKey?.includes("fake_pk_loss_")
  ) {
    throw new Error("FAKE_PG_LOSS_SCENARIO");
  }

  return {
    success: true,
    paymentKey: `fake_pk_${idempotencyKey}`,
    pgResponse: {
      paymentKey: `fake_pk_${idempotencyKey}`,
      orderId: idempotencyKey,
      status: "DONE",
      method: "FAKE",
      totalAmount: 0, // 가짜 PG에서는 금액 불확인
    },
  };
}
