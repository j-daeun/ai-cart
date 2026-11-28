/**
 * Toss Payments 서버 측 API 호출 모듈
 * 클라이언트 번들에 포함되지 않도록 서버 전용으로 사용
 */

const TOSS_API_BASE = "https://api.tosspayments.com/v1";

/** Toss API 기본 인증 헤더 생성 */
function tossAuthHeader(): string {
  const secretKey = process.env.TOSS_SECRET_KEY;
  if (!secretKey) {
    throw new Error("TOSS_SECRET_KEY is not set");
  }
  // Toss Basic 인증: Base64("secretKey:")
  const encoded = Buffer.from(`${secretKey}:`).toString("base64");
  return `Basic ${encoded}`;
}

export interface TossConfirmResult {
  success: true;
  paymentKey: string;
  pgResponse: Record<string, unknown>;
}

export interface TossConfirmFailure {
  success: false;
  failureCode: string;
  failureReason: string;
}

export type TossConfirmOutcome = TossConfirmResult | TossConfirmFailure;

/**
 * Toss POST /v1/payments/confirm 호출
 * 성공: { success: true, paymentKey, pgResponse }
 * 실패/취소: { success: false, failureCode, failureReason }
 * 오류 시 예외 throw (호출자에서 unknown 처리)
 */
export async function callTossConfirm(
  paymentKey: string,
  orderId: string,
  amount: number
): Promise<TossConfirmOutcome> {
  const response = await fetch(`${TOSS_API_BASE}/payments/confirm`, {
    method: "POST",
    headers: {
      Authorization: tossAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ paymentKey, orderId, amount }),
  });

  const data = (await response.json()) as Record<string, unknown>;

  if (response.ok) {
    return {
      success: true,
      paymentKey: data.paymentKey as string,
      pgResponse: data,
    };
  }

  // Toss 오류 응답 형식: { code, message }
  return {
    success: false,
    failureCode: (data.code as string) ?? "UNKNOWN",
    failureReason: (data.message as string) ?? "결제에 실패했습니다.",
  };
}

export interface TossPaymentStatus {
  status: string; // DONE, CANCELED, PARTIAL_CANCELED, etc.
  paymentKey: string;
  orderId: string;
  amount: number;
}

/**
 * Toss GET /v1/payments/{paymentKey} 호출
 * 주문 확인 페이지에서 unknown 상태 재조회 시 사용
 */
export async function getPaymentStatus(
  paymentKey: string
): Promise<TossPaymentStatus> {
  const response = await fetch(`${TOSS_API_BASE}/payments/${paymentKey}`, {
    headers: {
      Authorization: tossAuthHeader(),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Toss getPaymentStatus failed: ${response.status}`);
  }

  const data = (await response.json()) as TossPaymentStatus;
  return data;
}
