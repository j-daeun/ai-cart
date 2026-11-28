/**
 * 결제 실패 복귀 처리 페이지 (T033)
 *
 * Server Component — HTTP fetch 금지.
 * markPaymentFailed 서비스 함수를 직접 호출한다 (H1 fix).
 */

import { markPaymentFailed } from "@/lib/payments/updatePaymentAttempt";
import PaymentFailure from "@/components/payment/PaymentFailure";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getStr(v: string | string[] | undefined): string {
  if (!v) return "";
  return Array.isArray(v) ? (v[0] ?? "") : v;
}

export default async function PaymentFailPage({ searchParams }: Props) {
  const params = await searchParams;
  const orderId = getStr(params["orderId"]); // = idempotencyKey
  const code = getStr(params["code"]);
  const message = decodeURIComponent(getStr(params["message"]));

  if (!orderId) {
    return (
      <div className="p-4">
        <p className="text-red-500">잘못된 접근입니다.</p>
      </div>
    );
  }

  // markPaymentFailed 직접 호출 (HTTP fetch 없음)
  let orderNumber = orderId;
  try {
    const result = await markPaymentFailed(orderId, code, message);
    orderNumber = result.orderNumber;
  } catch {
    // ATTEMPT_NOT_FOUND: orderId를 fallback으로 사용
  }

  return (
    <PaymentFailure
      orderNumber={orderNumber}
      failureReason={message || "결제에 실패했습니다."}
    />
  );
}
