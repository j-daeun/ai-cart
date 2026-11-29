/**
 * 결제 성공 복귀 처리 페이지 (T032)
 *
 * Server Component — HTTP fetch 금지.
 * confirmPaymentAndUpdate 서비스 함수를 직접 호출한다 (H1 fix).
 */

import { confirmPaymentAndUpdate } from "@/lib/payments/confirmPayment";
import PaymentResultView from "@/components/payment/PaymentResultView";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { PaymentDisplayStatus } from "@/types/payment";
import type { OrderSource } from "@/types/order";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getStr(v: string | string[] | undefined): string {
  if (!v) return "";
  return Array.isArray(v) ? (v[0] ?? "") : v;
}

export default async function PaymentSuccessPage({ searchParams }: Props) {
  const params = await searchParams;
  const paymentKey = getStr(params["paymentKey"]);
  const orderId = getStr(params["orderId"]); // = idempotencyKey
  const amount = Number(getStr(params["amount"])) || 0;

  if (!orderId || !amount) {
    return (
      <div className="p-4">
        <p className="text-red-500">잘못된 접근입니다.</p>
      </div>
    );
  }

  // confirmPaymentAndUpdate 직접 호출 (HTTP fetch 없음)
  const result = await confirmPaymentAndUpdate(orderId, paymentKey, amount);

  const statusMap: Record<string, PaymentDisplayStatus> = {
    confirmed: "success",
    failed: "failed",
    unknown: "unknown",
  };
  const displayStatus: PaymentDisplayStatus =
    statusMap[result.status] ?? "unknown";

  // 주문 항목·source 조회 (성공 화면용)
  let orderItems: Array<{
    productName: string;
    selectedOptions: Record<string, string>;
    quantity: number;
    subtotal: number;
  }> = [];
  let totalAmount = amount;
  let orderSource: OrderSource | undefined;

  if (displayStatus === "success") {
    const supabase = await createServerSupabaseClient();
    const { data: order } = await supabase
      .from("orders")
      .select(
        `
        total_amount,
        source,
        order_items (
          product_name,
          selected_options,
          quantity,
          subtotal
        )
      `
      )
      .eq("order_number", result.orderNumber)
      .single();

    if (order) {
      totalAmount = order.total_amount;
      orderSource = order.source as OrderSource;
      orderItems = (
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
    }
  }

  return (
    <PaymentResultView
      initialStatus={displayStatus}
      orderNumber={result.orderNumber}
      items={orderItems}
      totalAmount={totalAmount}
      source={orderSource}
      failureReason={result.failureReason}
    />
  );
}
