"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { NewPaymentAttemptResponse } from "@/types/order";

interface PaymentFailureProps {
  orderNumber: string;
  failureReason: string | null;
}

export default function PaymentFailure({
  orderNumber,
  failureReason,
}: PaymentFailureProps) {
  const router = useRouter();
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  async function handleRetry() {
    setIsRetrying(true);
    setRetryError(null);

    try {
      const res = await fetch(`/api/orders/${orderNumber}/payment-attempt`, {
        method: "POST",
      });

      if (!res.ok) {
        const err = (await res.json()) as { message?: string };
        setRetryError(err.message ?? "재시도에 실패했습니다.");
        return;
      }

      const { idempotencyKey, amount } =
        (await res.json()) as NewPaymentAttemptResponse;

      const isFake = process.env.NEXT_PUBLIC_PAYMENT_PROVIDER === "fake";

      if (isFake) {
        const scenario = process.env.NEXT_PUBLIC_FAKE_PG_SCENARIO ?? "success";
        const origin = window.location.origin;
        const params = new URLSearchParams({
          orderId: idempotencyKey,
          amount: String(amount),
          successUrl: `${origin}/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`,
          failUrl: `${origin}/payment/fail?orderId=${idempotencyKey}&code=REJECT&message=테스트+실패`,
          scenario,
        });
        router.push(`/fake-pg?${params.toString()}`);
      } else {
        const { loadTossPayments } = await import("@tosspayments/tosspayments-sdk");
        const toss = await loadTossPayments(
          process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY ?? ""
        );
        const payment = toss.payment({ customerKey: "GUEST_" + idempotencyKey });
        await payment.requestPayment({
          method: "CARD",
          amount: { currency: "KRW", value: amount },
          orderId: idempotencyKey,
          orderName: orderNumber,
          successUrl: `${window.location.origin}/payment/success`,
          failUrl: `${window.location.origin}/payment/fail`,
        });
      }
    } catch {
      setRetryError("결제 처리 중 오류가 발생했습니다.");
    } finally {
      setIsRetrying(false);
    }
  }

  return (
    <div className="p-4 max-w-full overflow-x-hidden">
      {/* 실패 이유 — role="status" aria-live="polite" */}
      <div role="status" aria-live="polite" className="mb-6">
        <h1 className="text-xl font-bold mb-2">결제에 실패했습니다</h1>
        {failureReason && (
          <p className="text-red-600">{failureReason}</p>
        )}
        <p className="text-gray-500 text-sm mt-1">주문 번호: {orderNumber}</p>
      </div>

      {retryError && (
        <p role="alert" className="text-red-500 mb-4 text-sm">
          {retryError}
        </p>
      )}

      <button
        type="button"
        disabled={isRetrying}
        onClick={handleRetry}
        className={[
          "w-full py-4 rounded font-semibold text-lg mb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1",
          isRetrying
            ? "bg-gray-200 text-gray-400"
            : "bg-blue-600 text-white",
        ].join(" ")}
      >
        {isRetrying ? "처리 중..." : "다시 결제하기"}
      </button>

      <Link
        href="/cart"
        className="block w-full text-center text-gray-500 py-3 text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        장바구니로 돌아가기
      </Link>
    </div>
  );
}
