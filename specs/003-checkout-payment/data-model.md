# Data Model: 장바구니 · 주문서 · 안전한 결제 (S3)

**Date**: 2026-11-29
**Branch**: `003-checkout-payment`

---

## 1. 엔티티 개요

| 엔티티 | 저장소 | 비고 |
|--------|--------|------|
| Cart (장바구니) | sessionStorage (Zustand) | 서버 저장 없음. 세션 초기화 시 소멸 |
| Order (주문) | Supabase PostgreSQL | 주문 번호, 게스트 정보, 주문 항목, 결제 상태 |
| OrderItem (주문 항목) | Supabase PostgreSQL | 주문 시 상품 정보 스냅샷 |
| PaymentAttempt (결제 시도) | Supabase PostgreSQL | 주문 1 : 결제 시도 N 관계 |

---

## 2. Cart (클라이언트 전용)

### TypeScript 타입

```typescript
// src/types/cart.ts

export interface CartItem {
  /** 항목 고유 키: `${productId}-${stableStringify(sortedSelectedOptions)}` */
  id: string;
  productId: string;
  productName: string;
  productPrice: number;        // 단가 (KRW)
  selectedOptions: Record<string, string>;  // { "색상": "레드", "사이즈": "M" }
  quantity: number;            // ≥ 1
  thumbnailUrl: string | null;
}

export interface CartStore {
  items: CartItem[];
  addItem(input: AddCartItemInput): void;
  updateQuantity(itemId: string, quantity: number): void;
  removeItem(itemId: string): void;
  removeItems(itemIds: string[]): void;  // 결제 성공 후 주문 항목만 제거
  clearAll(): void;
}

export interface AddCartItemInput {
  productId: string;
  productName: string;
  productPrice: number;
  selectedOptions: Record<string, string>;
  quantity: number;
  thumbnailUrl: string | null;
}
```

### 규칙

- **같은 상품 + 같은 옵션 조합**: 동일 `id` → `addItem` 호출 시 수량 합산
- **수량 범위**: 1 이상. 0으로 업데이트하면 항목 삭제
- **sessionStorage 키**: `ai-cart-storage` (Zustand persist 기본값 사용)
- **바로 구매**: 장바구니에 저장하지 않음. URL 파라미터로 checkout 직접 전달

---

## 3. Order (주문)

### Supabase 테이블

```sql
CREATE TABLE orders (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number     TEXT        UNIQUE NOT NULL,
  -- 형식: 'ORD-YYYYMMDD-XXXX' (예: ORD-20261129-A3K9)

  guest_name       TEXT        NOT NULL,
  guest_phone      TEXT        NOT NULL,
  guest_address    TEXT        NOT NULL,

  total_amount     INTEGER     NOT NULL CHECK (total_amount > 0),  -- KRW
  source           TEXT        NOT NULL DEFAULT 'cart'
                               CHECK (source IN ('cart', 'direct')),

  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_orders_order_number ON orders (order_number);
```

### TypeScript 타입

```typescript
// src/types/order.ts

export type OrderSource = 'cart' | 'direct';

export interface Order {
  id: string;               // UUID
  orderNumber: string;      // ORD-YYYYMMDD-XXXX
  guestName: string;
  guestPhone: string;
  guestAddress: string;
  totalAmount: number;      // KRW
  source: OrderSource;
  createdAt: string;        // ISO 8601
}
```

### 주문 번호 생성 규칙

- 형식: `ORD-{YYYYMMDD}-{4자리 대문자 영숫자}` (예: `ORD-20261129-A3K9`)
- PostgreSQL 함수로 생성, 중복 시 최대 5회 재시도 후 에러

---

## 4. OrderItem (주문 항목)

### Supabase 테이블

```sql
CREATE TABLE order_items (
  id                UUID     PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          UUID     NOT NULL REFERENCES orders(id) ON DELETE CASCADE,

  product_id        UUID     NOT NULL REFERENCES products(id),
  product_name      TEXT     NOT NULL,   -- 주문 시 스냅샷
  product_price     INTEGER  NOT NULL,   -- 단가 스냅샷 (KRW)

  selected_options  JSONB    NOT NULL DEFAULT '{}',
  -- 예: {"색상": "레드", "사이즈": "M"}

  quantity          INTEGER  NOT NULL CHECK (quantity > 0),
  subtotal          INTEGER  NOT NULL   -- product_price * quantity
);

CREATE INDEX idx_order_items_order_id ON order_items (order_id);
```

### TypeScript 타입

```typescript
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
```

### 규칙

- `product_name`, `product_price`는 주문 시점 스냅샷 — 이후 상품 정보 변경에 영향받지 않음
- `subtotal` = `product_price × quantity` — 삽입 시 애플리케이션에서 계산
- `total_amount` (orders) = sum of `subtotal` (order_items) — 삽입 시 애플리케이션에서 검증

---

## 5. PaymentAttempt (결제 시도)

### Supabase 테이블

```sql
CREATE TABLE payment_attempts (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          UUID        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,

  idempotency_key   TEXT        UNIQUE NOT NULL,
  -- 클라이언트가 Toss SDK에 orderId로 전달하는 UUID
  -- Toss 쪽에서도 이 값이 중복 처리 방지 키로 작동

  payment_key       TEXT,
  -- Toss 결제 성공 후 받는 paymentKey (결제 고유 식별자)
  -- confirmed 이후에만 채워짐

  status            TEXT        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'confirmed', 'failed', 'unknown')),

  failure_code      TEXT,       -- Toss 실패 코드 (예: 'EXCEED_MAX_CARD_INSTALLMENT_PLAN')
  failure_reason    TEXT,       -- 사용자에게 보여줄 실패 메시지

  amount            INTEGER     NOT NULL CHECK (amount > 0),  -- KRW
  pg_response       JSONB,      -- Toss API raw response (디버깅용)

  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payment_attempts_order_id ON payment_attempts (order_id);
CREATE INDEX idx_payment_attempts_idempotency_key ON payment_attempts (idempotency_key);
-- 활성 시도 중복 방지용 부분 인덱스 (create_payment_attempt RPC와 함께 작동)
CREATE INDEX idx_payment_attempts_active ON payment_attempts (order_id)
  WHERE status IN ('pending', 'unknown', 'confirmed');
```

### TypeScript 타입

```typescript
// src/types/payment.ts

export type PaymentAttemptStatus = 'pending' | 'confirmed' | 'failed' | 'unknown';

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
export type PaymentDisplayStatus = 'success' | 'pending' | 'failed' | 'unknown';
```

### 상태 전이 규칙

```
초기         → pending     (주문 생성 시 첫 시도 삽입)
pending      → confirmed   (Toss confirm API 성공)
pending      → failed      (Toss confirm API: 실패/취소 응답)
pending      → unknown     (Toss confirm API: 응답 없음·타임아웃·서버 오류)
unknown      → confirmed   (웹훅 수신 OR /orders/[orderNumber] 재조회 시 Toss 상태 확인)
unknown      → failed      (웹훅 수신 OR /orders/[orderNumber] 재조회 시 Toss 상태 확인)
```

### 새 시도 허용 규칙

```
새 PaymentAttempt 삽입 허용 조건:
  → 같은 order_id의 모든 기존 시도가 'failed' 상태일 때만

새 시도 거부 조건 (create_payment_attempt RPC에서 체크):
  → status IN ('pending', 'unknown', 'confirmed')인 시도가 하나라도 있으면 거부
```

---

## 6. ShippingInfo (주문서 입력 — 타입만, DB 저장 안 함)

```typescript
// src/types/order.ts

export interface ShippingInfo {
  name: string;     // 수령인 이름 (필수)
  phone: string;    // 연락처 (필수, 형식: 010-XXXX-XXXX)
  address: string;  // 배송지 (필수)
}

export interface CheckoutFormData {
  items: CheckoutItemInput[];
  shipping: ShippingInfo;
  source: OrderSource;
  totalAmount: number;
}

export interface CheckoutItemInput {
  productId: string;
  productName: string;
  productPrice: number;
  selectedOptions: Record<string, string>;
  quantity: number;
}
```

---

## 7. API 응답 타입

```typescript
// src/types/order.ts

/** POST /api/orders 응답 */
export interface CreateOrderResponse {
  orderNumber: string;
  idempotencyKey: string;  // Toss SDK orderId로 사용
  amount: number;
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

export interface OrderItemSummary {
  productName: string;
  selectedOptions: Record<string, string>;
  quantity: number;
  subtotal: number;
}

/** POST /api/orders/[orderNumber]/payment-attempt 응답 */
export interface NewPaymentAttemptResponse {
  idempotencyKey: string;
  amount: number;
}

/** POST /api/payments/confirm 응답 */
export interface PaymentConfirmResponse {
  orderNumber: string;
  status: 'confirmed' | 'unknown' | 'failed';
  failureReason: string | null;
}
```

---

## 8. 엔티티 관계 다이어그램

```
products (기존)
    │
    │ 1:N
    ▼
order_items ──────── orders ──────── payment_attempts
  (스냅샷 보관)         │                 (N개 가능)
                        │
                   order_number
                   (URL에 사용)
                   /orders/[orderNumber]
```

**Cart (sessionStorage)**: 주문 생성 전 임시 저장. 주문 생성 후 orders·order_items로 확정.
