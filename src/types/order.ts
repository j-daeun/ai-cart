/** S3: 주문 관련 타입 */
import type { PaymentDisplayStatus } from "./payment";

export type OrderSource = "cart" | "direct";

export interface Order {
  id: string; // UUID
  orderNumber: string; // ORD-YYYYMMDD-XXXX
  guestName: string;
  guestPhone: string;
  guestAddress: string;
  totalAmount: number; // KRW
  source: OrderSource;
  createdAt: string; // ISO 8601
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  productPrice: number;
  selectedOptions: Record<string, string>;
  quantity: number;
  subtotal: number;
}

export interface ShippingInfo {
  name: string; // 수령인 이름 (필수)
  phone: string; // 연락처 (필수, 형식: 010-XXXX-XXXX)
  address: string; // 배송지 (필수)
}

export interface CheckoutItemInput {
  productId: string;
  productName: string;
  productPrice: number;
  selectedOptions: Record<string, string>;
  quantity: number;
}

export interface CheckoutFormData {
  items: CheckoutItemInput[];
  shipping: ShippingInfo;
  source: OrderSource;
  totalAmount: number;
}

/** POST /api/orders 응답 */
export interface CreateOrderResponse {
  orderNumber: string;
  idempotencyKey: string; // Toss SDK orderId로 사용
  amount: number;
}

export interface OrderItemSummary {
  productName: string;
  selectedOptions: Record<string, string>;
  quantity: number;
  subtotal: number;
}

/** GET /api/orders/[orderNumber] 응답 */
export interface OrderStatusResponse {
  orderNumber: string;
  status: PaymentDisplayStatus;
  failureReason: string | null;
  items: OrderItemSummary[];
  totalAmount: number;
  createdAt: string;
}

/** POST /api/orders/[orderNumber]/payment-attempt 응답 */
export interface NewPaymentAttemptResponse {
  idempotencyKey: string;
  amount: number;
}

/** POST /api/payments/confirm 응답 */
export interface PaymentConfirmResponse {
  orderNumber: string;
  status: "confirmed" | "unknown" | "failed";
  failureReason: string | null;
}
