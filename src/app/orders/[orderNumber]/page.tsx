/**
 * 게스트 주문 확인 페이지 (T038)
 *
 * Server Component — 매 방문마다 DB 재조회 (캐시 없음).
 * payment_attempts.status가 'unknown'이면 getPaymentStatus로 최신 상태 조회.
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getPaymentStatus } from "@/lib/payments/toss";
import PaymentResultView from "@/components/payment/PaymentResultView";
import type { PaymentDisplayStatus } from "@/types/payment";

// 캐시 없음 — 매 방문마다 최신 상태 조회
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ orderNumber: string }>;
}

export default async function OrderPage({ params }: Props) {
  const { orderNumber } = await params;
  const supabase = await createServerSupabaseClient();

  // 주문 + 항목 + 최신 결제 시도 조회
  const { data: order, error } = await supabase
    .from("orders")
    .select(
      `
      id,
      order_number,
      total_amount,
      created_at,
      order_items (
        product_name,
        selected_options,
        quantity,
        subtotal
      ),
      payment_attempts (
        id,
        idempotency_key,
        payment_key,
        status,
        failure_reason,
        created_at
      )
    `
    )
    .eq("order_number", orderNumber)
    .order("created_at", {
      referencedTable: "payment_attempts",
      ascending: false,
    })
    .limit(1, { referencedTable: "payment_attempts" })
    .single();

  if (error || !order) {
    return (
      <div className="p-4">
        <h1 className="text-xl font-bold mb-2">주문을 찾을 수 없습니다</h1>
        <p className="text-gray-500">주문 번호: {orderNumber}</p>
      </div>
    );
  }

  const attempts = order.payment_attempts as Array<{
    id: string;
    idempotency_key: string;
    payment_key: string | null;
    status: string;
    failure_reason: string | null;
  }>;
  const latestAttempt = attempts?.[0];
  let rawStatus = latestAttempt?.status ?? "pending";

  // unknown 상태이면 Toss API 직접 조회 → DB 업데이트
  if (rawStatus === "unknown" && latestAttempt?.payment_key) {
    try {
      const tossResult = await getPaymentStatus(latestAttempt.payment_key);
      if (tossResult.status === "DONE") {
        await supabase
          .from("payment_attempts")
          .update({ status: "confirmed" })
          .eq("id", latestAttempt.id);
        rawStatus = "confirmed";
      } else if (
        tossResult.status === "CANCELED" ||
        tossResult.status === "ABORTED" ||
        tossResult.status === "EXPIRED"
      ) {
        await supabase
          .from("payment_attempts")
          .update({ status: "failed" })
          .eq("id", latestAttempt.id);
        rawStatus = "failed";
      }
    } catch {
      // Toss API 조회 실패 → unknown 유지
    }
  }

  const statusMap: Record<string, PaymentDisplayStatus> = {
    confirmed: "success",
    failed: "failed",
    unknown: "unknown",
    pending: "pending",
  };
  const displayStatus: PaymentDisplayStatus = statusMap[rawStatus] ?? "unknown";

  const items = (
    order.order_items as Array<{
      product_name: string;
      selected_options: Record<string, string>;
      quantity: number;
      subtotal: number;
    }>
  ).map((item) => ({
    productName: item.product_name,
    selectedOptions: item.selected_options,
    quantity: item.quantity,
    subtotal: item.subtotal,
  }));

  return (
    <PaymentResultView
      initialStatus={displayStatus}
      orderNumber={orderNumber}
      items={items}
      totalAmount={order.total_amount}
      failureReason={latestAttempt?.failure_reason ?? null}
    />
  );
}
