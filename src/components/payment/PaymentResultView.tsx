"use client";

import { useState } from "react";
import type { PaymentDisplayStatus } from "@/types/payment";
import type { OrderSource } from "@/types/order";
import PaymentSuccess from "./PaymentSuccess";
import PaymentPending from "./PaymentPending";
import PaymentFailure from "./PaymentFailure";

interface PaymentResultViewProps {
  initialStatus: PaymentDisplayStatus;
  orderNumber: string;
  source?: OrderSource;
  items?: Array<{
    productName: string;
    selectedOptions: Record<string, string>;
    quantity: number;
    subtotal: number;
  }>;
  totalAmount?: number;
  cartItemIds?: string[];
  failureReason?: string | null;
}

export default function PaymentResultView({
  initialStatus,
  orderNumber,
  source,
  items = [],
  totalAmount = 0,
  cartItemIds,
  failureReason,
}: PaymentResultViewProps) {
  const [status, setStatus] = useState<PaymentDisplayStatus>(initialStatus);

  // PaymentPending이 폴링으로 confirmed/failed를 감지하면 여기서 전환
  function handleStatusChange(newStatus: PaymentDisplayStatus) {
    setStatus(newStatus);
  }

  if (status === "success") {
    return (
      <PaymentSuccess
        orderNumber={orderNumber}
        items={items}
        totalAmount={totalAmount}
        source={source}
        cartItemIds={cartItemIds}
      />
    );
  }

  if (status === "failed") {
    return (
      <PaymentFailure
        orderNumber={orderNumber}
        failureReason={failureReason ?? null}
      />
    );
  }

  // pending 또는 unknown → "확인 중" 화면
  return (
    <PaymentPending
      orderNumber={orderNumber}
      onStatusChange={handleStatusChange}
    />
  );
}
