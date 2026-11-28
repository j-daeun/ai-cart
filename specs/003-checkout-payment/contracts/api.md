# API Contracts: 장바구니 · 주문서 · 결제 (S3)

**Date**: 2026-11-29
**Branch**: `003-checkout-payment`

---

## 공통 규칙

- 기본 URL: `/api`
- 콘텐츠 타입: `application/json`
- 에러 응답 형식:
  ```json
  { "error": "ERROR_CODE", "message": "사용자에게 보여줄 메시지" }
  ```
- 금액 단위: KRW 정수 (소수점 없음)

---

## 1. 주문 생성 + 첫 결제 시도 생성

### `POST /api/orders`

주문과 첫 번째 결제 시도를 원자적으로 생성한다. 결제 시도 `idempotencyKey`를 Toss SDK의 `orderId`로 사용한다.

**Request Body**

```typescript
{
  items: Array<{
    productId: string;
    productName: string;
    productPrice: number;       // KRW
    selectedOptions: Record<string, string>;
    quantity: number;           // ≥ 1
  }>;
  shipping: {
    name: string;
    phone: string;              // 예: "010-1234-5678"
    address: string;
  };
  source: 'cart' | 'direct';
  totalAmount: number;          // items 합산과 서버에서 재검증
}
```

**Response 201**

```typescript
{
  orderNumber: string;          // "ORD-20261129-A3K9"
  idempotencyKey: string;       // UUID (Toss SDK orderId로 사용)
  amount: number;               // KRW (Toss SDK amount로 사용)
}
```

**Error Responses**

| 코드 | HTTP | 메시지 |
|------|------|--------|
| `VALIDATION_ERROR` | 400 | 필수 항목 누락 또는 형식 오류 |
| `AMOUNT_MISMATCH` | 400 | 클라이언트 totalAmount와 서버 계산값 불일치 |
| `PRODUCT_NOT_FOUND` | 404 | 상품을 찾을 수 없음 |
| `OUT_OF_STOCK` | 409 | 재고 부족 |

---

## 2. 주문·결제 상태 조회

### `GET /api/orders/[orderNumber]`

주문 정보와 최신 결제 상태를 반환한다. 폴링 엔드포인트로 사용된다.

**Path Params**: `orderNumber` (예: `ORD-20261129-A3K9`)

**Response 200**

```typescript
{
  orderNumber: string;
  status: 'success' | 'pending' | 'failed' | 'unknown';
  // success  = 결제 성공 확정
  // pending  = 결제 대행사 처리 중
  // failed   = 결제 실패/취소 확정
  // unknown  = 결과 불명 ("확인 중")
  failureReason: string | null;  // status === 'failed'일 때만 채워짐
  items: Array<{
    productName: string;
    selectedOptions: Record<string, string>;
    quantity: number;
    subtotal: number;
  }>;
  totalAmount: number;
  createdAt: string;             // ISO 8601
}
```

**Error Responses**

| 코드 | HTTP | 메시지 |
|------|------|--------|
| `ORDER_NOT_FOUND` | 404 | 주문을 찾을 수 없음 |

---

## 3. 재시도용 새 결제 시도 생성

### `POST /api/orders/[orderNumber]/payment-attempt`

확정 실패 후 "다시 결제하기" 버튼에서 호출한다. 새 `idempotencyKey`를 발급한다.

**Request Body**: 없음 (서버가 직접 UUID 생성)

**Response 201**

```typescript
{
  idempotencyKey: string;   // 새 UUID (Toss SDK orderId로 사용)
  amount: number;
}
```

**Error Responses**

| 코드 | HTTP | 메시지 |
|------|------|--------|
| `ORDER_NOT_FOUND` | 404 | 주문을 찾을 수 없음 |
| `ATTEMPT_IN_PROGRESS` | 409 | 처리 중인 결제 시도가 있음. `status` 필드로 현재 상태 반환 |

**409 응답 추가 필드**

```typescript
{
  error: 'ATTEMPT_IN_PROGRESS';
  status: 'pending' | 'unknown' | 'success';
  message: string;
}
```

**처리 보장**: `create_payment_attempt` PostgreSQL 함수 (orders 행 잠금 + 원자적 삽입)로 동시 요청 중 하나만 성공. 나머지는 409 반환.

---

## 4. Toss 결제 확인

### `POST /api/payments/confirm`

Toss 성공 복귀 후 결제를 최종 확인한다. Toss `confirm` API를 호출하고 결과를 `payment_attempts`에 기록한다.

> 환경 변수 `NEXT_PUBLIC_PAYMENT_PROVIDER=fake`일 때는 Toss API 대신 내부 가짜 처리 사용.

**Request Body**

```typescript
{
  paymentKey: string;       // Toss 반환값
  orderId: string;          // payment_attempts.idempotency_key
  amount: number;           // KRW (Toss 반환값, 서버에서 재검증)
}
```

**Response 200**

```typescript
{
  orderNumber: string;
  status: 'confirmed' | 'unknown' | 'failed';
  failureReason: string | null;
}
```

**처리 로직**:
1. `idempotencyKey`로 `payment_attempts` 조회 → `order_id` 획득
2. Toss `POST /v1/payments/confirm` 호출 (서버 측, 시크릿 키 사용)
3. 성공: `payment_attempts.status = 'confirmed'`, `payment_key` 저장 → `confirmed` 반환
4. 실패/취소: `payment_attempts.status = 'failed'`, `failure_reason` 저장 → `failed` 반환
5. 타임아웃·서버 오류: `payment_attempts.status = 'unknown'` → `unknown` 반환

**Error Responses**

| 코드 | HTTP | 메시지 |
|------|------|--------|
| `ATTEMPT_NOT_FOUND` | 404 | 결제 시도를 찾을 수 없음 |
| `AMOUNT_MISMATCH` | 400 | 금액 불일치 |

---

## 5. Toss 웹훅 수신

### `POST /api/payments/webhook`

Toss가 비동기로 전송하는 결제 결과 웹훅. `unknown` 상태에서 최종 상태로 전환하는 두 번째 경로.

**Request Body**: Toss 웹훅 페이로드 (서명 헤더 포함)

```
Header: Toss-Signature (HMAC-SHA256, TOSS_WEBHOOK_SECRET으로 검증)
```

**처리 로직**:
1. 서명 검증 (실패 시 400)
2. `payment_attempts` 조회 (idempotencyKey = 웹훅 `orderId`)
3. 멱등 처리: 이미 `confirmed`/`failed`이면 200만 반환
4. 상태 업데이트: `unknown` → `confirmed` 또는 `failed`

**Response 200**: `{}` (Toss는 200이 아니면 재전송)

---

## 6. 결제 흐름 전체 시퀀스

```
1. 사용자: "결제하기" 클릭
   → 버튼 비활성화 (클라이언트)
   → POST /api/orders → { orderNumber, idempotencyKey, amount }

2. 클라이언트: Toss SDK 초기화
   → toss.requestPayment({
       orderId: idempotencyKey,
       orderName: "상품명 외 N건",
       amount,
       successUrl: "/payment/success",
       failUrl: "/payment/fail"
     })
   → Toss 결제창 열림

3-A. 결제 성공: Toss → GET /payment/success?paymentKey=X&orderId=Y&amount=Z
   → Server Component: POST /api/payments/confirm
   → confirmed → <PaymentSuccess />
   → unknown   → <PaymentPending /> (폴링 시작)

3-B. 결제 실패/취소: Toss → GET /payment/fail?orderId=Y&code=Z&message=W
   → Server Component: 실패 정보 조회
   → <PaymentFailure failureReason="..." />

4. "확인 중" 폴링 (PaymentPending):
   → GET /api/orders/[orderNumber] 반복 (지수 백오프: 2s→4s→8s→16s→30s→30s...)
   → 60초 후: 화면 문구 변경 (상태 유지)
   → confirmed/failed 수신 → 해당 화면으로 전환

5. Toss 웹훅 (병렬 경로):
   → POST /api/payments/webhook → DB 업데이트
   → 다음 폴링 호출에서 최신 상태 반영

6. 주문 확인 페이지 (/orders/[orderNumber]):
   → Server Component: DB에서 latest payment_attempt 조회
   → unknown 상태 시: Toss API GET /v1/payments/[paymentKey] 직접 조회
   → DB 업데이트 후 최신 상태 렌더
```

---

## 7. 가짜 PG 엔드포인트 (테스트·E2E 전용)

> `NEXT_PUBLIC_PAYMENT_PROVIDER=fake`일 때만 활성화. 프로덕션에서는 사용 불가.

### `GET /fake-pg`

Toss 결제창을 대체하는 로컬 페이지.

**Query Params**

| 파라미터 | 필수 | 설명 |
|----------|------|------|
| `orderId` | ✓ | idempotencyKey |
| `amount` | ✓ | 결제 금액 |
| `successUrl` | ✓ | 성공 후 리디렉션 URL |
| `failUrl` | ✓ | 실패 후 리디렉션 URL |
| `scenario` | | `success`(기본) / `failure` / `delay:{ms}` / `disconnect` / `loss` |

**시나리오별 동작**:

| 시나리오 | 동작 |
|----------|------|
| `success` | 즉시 `successUrl?paymentKey=fake_key&orderId=...&amount=...`로 리디렉션 |
| `failure` | 즉시 `failUrl?orderId=...&code=REJECT&message=테스트+실패`로 리디렉션 |
| `delay:{ms}` | `{ms}` 밀리초 후 `success` 흐름. 그 사이 새로고침·닫기 가능 |
| `disconnect` | 페이지 freeze (리디렉션 없음). 브라우저 강제 종료 테스트용 |
| `loss` | `successUrl`로 리디렉션되지만 `/api/payments/confirm`에서 가짜 오류 반환 |

**가짜 Confirm API**: `NEXT_PUBLIC_PAYMENT_PROVIDER=fake`일 때 `POST /api/payments/confirm`은 Toss API 대신 `payment_attempts.idempotency_key`의 메타데이터를 보고 결과 결정.
