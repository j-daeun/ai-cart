/** S3: 결제 관련 타입 */

export type PaymentAttemptStatus =
  | "pending"
  | "confirmed"
  | "failed"
  | "unknown";

export interface PaymentAttempt {
  id: string;
  orderId: string;
  idempotencyKey: string;
  paymentKey: string | null;
  status: PaymentAttemptStatus;
  failureCode: string | null;
  failureReason: string | null;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

/** 사용자에게 표시하는 결제 상태 */
export type PaymentDisplayStatus = "success" | "pending" | "failed" | "unknown";
