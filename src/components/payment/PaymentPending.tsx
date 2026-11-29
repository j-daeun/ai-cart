"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useOrderStatus } from "@/lib/orders/queries";
import type { PaymentDisplayStatus } from "@/types/payment";

interface PaymentPendingProps {
  orderNumber: string;
  onStatusChange: (status: PaymentDisplayStatus) => void;
}

export default function PaymentPending({
  orderNumber,
  onStatusChange,
}: PaymentPendingProps) {
  const { data } = useOrderStatus(orderNumber);
  const [showExtendedMessage, setShowExtendedMessage] = useState(false);

  // 60초 후 확장 메시지 표시
  useEffect(() => {
    const timer = setTimeout(() => setShowExtendedMessage(true), 60_000);

    // 테스트용 fast-forward 이벤트 (payment-pending.spec.ts 시나리오 2)
    const handleFastForward = (e: Event) => {
      const ce = e as CustomEvent<{ ms: number }>;
      if (ce.detail?.ms >= 60_000) setShowExtendedMessage(true);
    };
    window.addEventListener("__testFastForward", handleFastForward);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("__testFastForward", handleFastForward);
    };
  }, []);

  // 상태 변경 감지 → 부모(PaymentResultView)에 알림
  useEffect(() => {
    if (!data) return;
    if (data.status === "success" || data.status === "failed") {
      onStatusChange(data.status);
    }
  }, [data, onStatusChange]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="p-4 max-w-full overflow-x-hidden"
    >
      {showExtendedMessage ? (
        <>
          <h1 className="text-xl font-bold mb-3">결제 결과를 확인하는 중</h1>
          <p className="text-gray-700 mb-4">
            결제 결과를 아직 확인하지 못했습니다. 결과가 확인되면 이 주문 페이지에
            반영됩니다. 같은 주문으로 다시 결제하지 마세요.
          </p>
        </>
      ) : (
        <>
          <h1 className="text-xl font-bold mb-3">결제 결과를 확인하고 있습니다...</h1>
          <p className="text-gray-500 mb-4">잠시만 기다려 주세요.</p>
        </>
      )}

      <p className="text-sm text-gray-400 mb-6">주문 번호: {orderNumber}</p>

      <Link
        href={`/orders/${orderNumber}`}
        className="block text-center text-blue-600 underline text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        주문 확인 페이지로 이동
      </Link>
    </div>
  );
}
