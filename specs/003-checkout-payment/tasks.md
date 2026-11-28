# Tasks: 장바구니 · 주문서 · 안전한 결제 (S3)

**Input**: Design documents from `/specs/003-checkout-payment/`

**Prerequisites**: plan.md ✓, spec.md ✓, research.md ✓, data-model.md ✓, contracts/ ✓, quickstart.md ✓

**Constitution I 예외**: S3 결제는 장애 시나리오 E2E 테스트를 먼저 작성하고 그것을 통과시키는 방식으로 진행한다. → Phase 3(장애 시나리오 TDD)이 Phase 6(결제 구현) 앞에 위치한다.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: 다른 파일, 의존 없음 → 병렬 가능
- **[Story]**: 해당 사용자 스토리 (US1~US5)
- 경로 기준: 프로젝트 루트 (`src/`, `tests/`)

---

## Phase 1: Setup (공통 기반 준비)

**Purpose**: 패키지 설치, 타입 정의, DB 스키마 작성

- [x] T001 `@tosspayments/tosspayments-sdk` 설치 — `package.json` 업데이트 (`npm install @tosspayments/tosspayments-sdk zustand`) ※실제 패키지명은 tosspayments-sdk
- [x] T002 [P] 타입 정의 — `src/types/cart.ts` 생성: `CartItem` (id, productId, productName, productPrice, selectedOptions, quantity, thumbnailUrl), `CartStore`, `AddCartItemInput`
- [x] T003 [P] 타입 정의 — `src/types/order.ts` 생성: `Order`, `OrderItem`, `ShippingInfo`, `OrderSource`, `CheckoutFormData`, `CheckoutItemInput`, `CreateOrderResponse`, `OrderStatusResponse`, `OrderItemSummary`, `NewPaymentAttemptResponse`, `PaymentConfirmResponse`
- [x] T004 [P] 타입 정의 — `src/types/payment.ts` 생성: `PaymentAttemptStatus` ('pending' | 'confirmed' | 'failed' | 'unknown'), `PaymentAttempt`, `PaymentDisplayStatus` ('success' | 'pending' | 'failed' | 'unknown')
- [x] T005 Supabase 마이그레이션 작성 — `supabase/migrations/20261129000000_s3_orders_payments.sql`: orders (id, order_number UNIQUE, guest_name, guest_phone, guest_address, total_amount INTEGER NOT NULL CHECK >0, source CHECK IN ('cart','direct'), timestamps), order_items (id, order_id FK, product_id FK, product_name TEXT 스냅샷, product_price INTEGER 스냅샷, selected_options JSONB DEFAULT '{}', quantity CHECK >0, subtotal), payment_attempts (id, order_id FK, idempotency_key TEXT UNIQUE, payment_key TEXT nullable, status CHECK IN ('pending','confirmed','failed','unknown') DEFAULT 'pending', failure_code, failure_reason, amount CHECK >0, pg_response JSONB nullable, timestamps), 인덱스 (orders.order_number, order_items.order_id, payment_attempts.order_id, payment_attempts.idempotency_key, 부분인덱스 on payment_attempts WHERE status IN ('pending','unknown','confirmed')), `create_payment_attempt` PostgreSQL 함수 (orders 행 SELECT FOR UPDATE 잠금 → 활성 시도 여부 체크 → INSERT 또는 'ATTEMPT_IN_PROGRESS' 반환)

**Checkpoint**: 타입 `tsc --noEmit` 에러 없음 확인

---

## Phase 2: Foundational (결제 기반 모듈)

**Purpose**: DB 적용, cart store, Toss/가짜 PG 모듈, 주문 조회 훅 — 모든 사용자 스토리의 전제 조건

- [ ] T006 로컬 Supabase DB 마이그레이션 적용 — `npx supabase db reset` (로컬 전용. 원격 미적용). 완료 후 `npm run seed:local` 실행으로 S0 시드 복원 (로컬 명령만, 원격 DB 명령 사용 금지)
- [ ] T007 [P] Zustand cart store — `src/lib/cart/store.ts`: `CartStore` 인터페이스 구현 (`addItem` — 같은 id 시 수량 합산, `updateQuantity` — quantity ≤ 0이면 removeItem, `removeItem`, `removeItems`, `clearAll`), Zustand `persist` 미들웨어로 `sessionStorage` 연동 (`ai-cart-storage` 키), SSR 대응 `skipHydration: true`
- [ ] T008 [P] Toss Payments 서버 모듈 — `src/lib/payments/toss.ts`: `callTossConfirm(paymentKey, orderId, amount)` → Toss `POST /v1/payments/confirm` 호출 (서버 측 `TOSS_SECRET_KEY` 사용), `getPaymentStatus(paymentKey)` → Toss `GET /v1/payments/{paymentKey}` 호출. `any` 사용 금지, Toss 응답 타입 명시. **추가**: `src/lib/payments/confirmPayment.ts` 서비스 함수 `confirmPaymentAndUpdate(idempotencyKey, paymentKey, amount)` 생성 — Toss/가짜 PG 호출 + `payment_attempts` DB 업데이트 로직 포함. Server Component(T032)와 API route(T029)가 HTTP fetch 없이 이 함수를 직접 호출
- [ ] T009 [P] 가짜 PG 서버 모듈 — `src/lib/payments/fake.ts`: `confirmFakePayment(idempotencyKey)` — `NEXT_PUBLIC_PAYMENT_PROVIDER=fake`일 때 `POST /api/payments/confirm` 내부에서 호출. 시나리오 `loss`이면 오류 반환, 그 외 성공 응답 반환
- [ ] T010 가짜 PG 페이지 — `src/app/fake-pg/page.tsx`: 쿼리 파라미터 `orderId, amount, successUrl, failUrl, scenario(success|failure|delay:{ms}|disconnect|loss)` 수신, `success` → `successUrl?paymentKey=fake_pk_{orderId}&orderId={orderId}&amount={amount}` 즉시 리디렉션, `failure` → `failUrl?orderId={orderId}&code=REJECT&message=테스트+실패` 즉시 리디렉션, `delay:{ms}` → `setTimeout` 후 success 흐름, `disconnect` → 아무 동작 없음 (페이지 freeze), `loss` → successUrl로 리디렉션하지만 confirm 단계에서 오류 주입. `NEXT_PUBLIC_PAYMENT_PROVIDER !== 'fake'`이면 404
- [ ] T011 [P] 주문 상태 조회 TanStack Query — `src/lib/orders/queries.ts`: `fetchOrderStatus(orderNumber: string): Promise<OrderStatusResponse>` 함수, `useOrderStatus(orderNumber)` 커스텀 훅 (지수 백오프 `refetchInterval`: 2000ms 시작, 2× 배수, 30000ms 상한, `status !== 'unknown' && status !== 'pending'`이면 중지)

**Checkpoint**: `npx tsc --noEmit` 에러 없음

---

## Phase 3: US4 장애 시나리오 TDD (Constitution I 예외 — 먼저 작성, 실패 확인)

**Purpose**: 결제 구현(Phase 6) 전에 장애 시나리오 E2E 테스트를 작성한다. 이 시점에서는 모두 실패해야 정상이다.

> **CRITICAL**: 테스트 작성 후 `npm run test:e2e -- payment-fault-scenarios.spec.ts`를 실행해 모두 **실패**하는지 확인하고 다음으로 넘어간다.

- [ ] T012 [US4] 멱등 키 단위 테스트 작성 (실패 확인 필수) — `tests/unit/payments/idempotency.test.ts`: `create_payment_attempt` Supabase RPC를 Vitest mock으로 대체, 케이스: (1) 활성 시도 없을 때 → 삽입 성공, (2) pending 시도 존재 시 → 'ATTEMPT_IN_PROGRESS' 반환, (3) unknown 시도 존재 시 → 거부, (4) confirmed 시도 존재 시 → 거부, (5) 모두 failed 시 → 삽입 성공, (6) 동시 삽입 2개 중 1개만 성공
- [ ] T013 [US4] 장애 시나리오 E2E 테스트 작성 (실패 확인 필수) — `tests/e2e/payment-fault-scenarios.spec.ts`: 7가지 시나리오 각 1 test (장바구니 경로로 실행): (1) 연타 — 결제 버튼 rapid click 3회 → `POST /api/orders` 1회만, (2) 새로고침 — fake-pg delay 중 refresh → 같은 주문 상태 이어서 확인, (3) 여러 탭 — 동일 orderNumber로 `/payment-attempt` 동시 POST → 1개만 201, 나머지 409, (4) 지연 → confirmed 최종 1건, (5) 응답유실 → unknown 화면 표시, (6) 중간끊김 → unknown 화면 표시, (7) confirm 멱등 — 성공 URL을 두 번 방문해도 `confirmPaymentAndUpdate` 재처리 없음·저장된 결과 반환·`payment_attempts` 1건 유지 확인. 각 시나리오 끝에서 `GET /api/orders/[orderNumber]` 최종 결제 1건 확인
- [ ] T014 [P] [US4] "확인 중" 관련 E2E 테스트 작성 (실패 확인 필수) — `tests/e2e/payment-pending.spec.ts`: (1) loss 시나리오 → "확인 중" 화면 표시 + 재시도 버튼 없음, (2) 60초 경과 후 문구 변경 (60s mock timer 사용), (3) "확인 중" 중 `/payment-attempt` POST → 409 + 거부, (4) 웹훅 `POST /api/payments/webhook` 성공 → 폴링에서 'confirmed' 감지 → 성공 화면 전환, (5) `/orders/[orderNumber]` 접근 → 서버 Toss 재조회 → 최신 상태 표시

**Checkpoint**: E2E 실패 확인 — 현재 구현 없으므로 전부 실패가 정상

---

## Phase 4: US1 — 장바구니 담기·관리 및 바로 구매

**Goal**: S2 버튼 활성화 + 장바구니 화면 완성

**Independent Test**: `tests/e2e/cart.spec.ts` 단독 실행

- [ ] T015 [US1] S2 "장바구니에 담기" 버튼 활성화 — `src/components/product-detail/ProductDetailInteractive.tsx`: props에 `productId: string, productName: string, productPrice: number, thumbnailUrl: string` 추가, 버튼 onClick에 cart store `addItem` 호출 (selectedOptions를 `{그룹명: 옵션값}` 형식으로 변환), 추가 성공 시 토스트 또는 시각적 피드백 (간단 `alert` 허용). **필수**: 상위 `src/app/products/[id]/page.tsx`에서 신규 props(`productId`, `productName`, `productPrice`, `thumbnailUrl`)를 `ProductDetailInteractive`에 전달하도록 수정
- [ ] T016 [US1] S2 "구매하기" 버튼 활성화 — `src/components/product-detail/ProductDetailInteractive.tsx`: 클릭 시 `/checkout?source=direct&productId={id}&productName={name}&price={price}&options={encodeURIComponent(JSON.stringify(resolvedOptions))}&quantity=1`으로 `router.push`, 장바구니는 변경하지 않음
- [ ] T017 [P] [US1] 장바구니 화면 — `src/app/cart/page.tsx`: Client Component 또는 서버 진입 + Client 위임, `CartItemList` 렌더, cart.items 비어있으면 `EmptyCart` 렌더, "주문하기" 버튼 → `/checkout?source=cart`
- [ ] T018 [P] [US1] CartItemList 컴포넌트 — `src/components/cart/CartItemList.tsx`: `items: CartItem[]` 수신, `CartItemRow` 목록 렌더, 하단에 총 금액(`items.reduce((s,i) => s + i.productPrice * i.quantity, 0)`) 표시
- [ ] T019 [P] [US1] CartItemRow 컴포넌트 — `src/components/cart/CartItemRow.tsx`: 상품명·옵션·수량·소계 표시, "-" 버튼(수량 1 미만이면 항목 삭제), "+" 버튼, 삭제 버튼(`removeItem`), 각 버튼에 `aria-label` 명시 (예: "수량 줄이기", "수량 늘리기", "장바구니에서 삭제")
- [ ] T020 [US1] EmptyCart 컴포넌트 — `src/components/cart/EmptyCart.tsx`: "장바구니가 비어있습니다" 안내 + 쇼핑 계속하기 링크(`/`)
- [ ] T021 [US1] 장바구니 E2E 테스트 — `tests/e2e/cart.spec.ts`: (1) 옵션 선택 → 장바구니 담기 → /cart → 항목 확인, (2) 수량 "+/-" → 금액 갱신, (3) 같은 옵션 두 번 담기 → 수량 합산, (4) 삭제 → 항목 제거, (5) 모두 삭제 → EmptyCart, (6) 구매하기 버튼 → /checkout?source=direct URL 파라미터 확인, (7) 바로 구매 후 장바구니 불변 확인

**Checkpoint**: `tests/e2e/cart.spec.ts` 단독 통과

---

## Phase 5: US2 — 게스트 주문서 작성

**Goal**: 주문서 화면 (장바구니·바로구매 공통)

**Independent Test**: `tests/e2e/checkout.spec.ts` 단독 실행

- [ ] T022 [P] [US2] 주문서 화면 + CheckoutPage 클라이언트 컴포넌트 — `src/app/checkout/page.tsx` + `src/components/checkout/CheckoutPage.tsx`: `source=cart`이면 Zustand cart store에서 items 로드, `source=direct`이면 searchParams(`productId, productName, price, options, quantity`)에서 items 구성, `ShippingForm` + `OrderSummary` 렌더, 결제 버튼 (초기 disabled, shipping 필드 모두 채워지면 활성화)
- [ ] T023 [P] [US2] ShippingForm 컴포넌트 — `src/components/checkout/ShippingForm.tsx`: 이름(필수), 연락처(필수, 정규식: `/^010-\d{4}-\d{4}$/`), 배송지(필수) 입력 필드, 각 필드 blur 시 유효성 검사 오류 메시지, `onChange` 콜백으로 상위에 값 전달
- [ ] T024 [P] [US2] OrderSummary 컴포넌트 — `src/components/checkout/OrderSummary.tsx`: 주문 항목 목록 (상품명, 옵션, 수량, 소계), 총 금액 표시
- [ ] T025 [US2] 주문서 E2E 테스트 — `tests/e2e/checkout.spec.ts`: (1) 장바구니 경로 → 주문서 항목 확인, (2) 바로 구매 경로 → 주문서 항목 확인 (장바구니 항목 없음), (3) 필수 항목 비워두고 결제 클릭 → 오류 메시지, (4) 모두 입력 → 결제 버튼 활성화, (5) 연락처 형식 오류 → 오류 메시지

**Checkpoint**: `tests/e2e/checkout.spec.ts` 단독 통과

---

## Phase 6: US3 — 결제 진행과 결과 확인 (Phase 3 장애 시나리오 테스트 통과)

**Goal**: API routes + 결제 UI 완성 → Phase 3의 모든 테스트 통과

**Independent Test**: `tests/e2e/payment-*.spec.ts` + `tests/e2e/payment-fault-scenarios.spec.ts`

- [ ] T026 [US3] 주문 생성 API — `src/app/api/orders/route.ts`: `POST` 핸들러, request body `{items, shipping, source, totalAmount}` 검증 (누락 필드 → 400 `VALIDATION_ERROR`, totalAmount 불일치 → 400 `AMOUNT_MISMATCH`), 각 item의 재고 확인 (`product_id` + `selected_options`로 stocks 재조회, quantity=0이면 → 409 `OUT_OF_STOCK` + 품절 상품명 반환), `orders` INSERT → `create_payment_attempt` RPC 호출 → `{orderNumber, idempotencyKey, amount}` 반환 201, 개인정보(guest_name, guest_phone)는 로그 기록 금지
- [ ] T027 [P] [US3] 주문 상태 조회 API — `src/app/api/orders/[orderNumber]/route.ts`: `GET` 핸들러, `orders` + `order_items` + 최신 `payment_attempts` 조회, `payment_attempts.status` → `PaymentDisplayStatus` 매핑 (pending→'pending', confirmed→'success', failed→'failed', unknown→'unknown'), `OrderStatusResponse` 반환 200, 없으면 404 `ORDER_NOT_FOUND`
- [ ] T028 [P] [US3] 재시도 결제 시도 생성 API — `src/app/api/orders/[orderNumber]/payment-attempt/route.ts`: `POST` 핸들러, 주문 조회 → `create_payment_attempt` RPC 호출, 성공 → `{idempotencyKey, amount}` 201, `ATTEMPT_IN_PROGRESS` → `{error, status}` 409
- [ ] T029 [US3] Toss 결제 확인 API — `src/app/api/payments/confirm/route.ts`: `POST` 핸들러, body `{paymentKey, orderId, amount}` 검증, T008에서 생성한 `confirmPaymentAndUpdate(idempotencyKey, paymentKey, amount)` 서비스 함수를 직접 호출 (HTTP fetch 금지). 멱등 처리: `idempotency_key`로 `payment_attempts` 조회 시 이미 `confirmed` 또는 `failed` 상태이면 Toss API 재호출 없이 저장된 결과 그대로 반환 (재처리 없음). 최종 반환: 성공 → `{orderNumber, status:'confirmed'}` 200, 실패 → `{orderNumber, status:'failed', failureReason}`, 타임아웃·서버오류 → `{orderNumber, status:'unknown'}`
- [ ] T030 [US3] Toss 웹훅 API — `src/app/api/payments/webhook/route.ts`: `POST` 핸들러, `Toss-Signature` 헤더 HMAC-SHA256 검증 (`TOSS_WEBHOOK_SECRET`), 검증 실패 → 400, `idempotency_key`(`orderId`)로 `payment_attempts` 조회, 멱등 처리 (이미 confirmed/failed이면 200만 반환), `unknown` → `confirmed` 또는 `failed` 업데이트 → 200 `{}`
- [ ] T031 [US3] CheckoutPage에 결제 버튼 잠금 + Toss SDK 연동 — `src/components/checkout/CheckoutPage.tsx`: "결제하기" 클릭 시 → (1) 버튼 즉시 `disabled` 처리, (2) `POST /api/orders` 호출 → `{orderNumber, idempotencyKey, amount}`, (3) `NEXT_PUBLIC_PAYMENT_PROVIDER=fake` → `router.push('/fake-pg?...')`, 그 외 → `loadTossPayments(NEXT_PUBLIC_TOSS_CLIENT_KEY).requestPayment({orderId: idempotencyKey, ...})`, (4) Toss `successUrl: '/payment/success'`, `failUrl: '/payment/fail'`
- [ ] T032 [P] [US3] 결제 성공 복귀 처리 페이지 — `src/app/payment/success/page.tsx`: Server Component, `searchParams`에서 `paymentKey, orderId, amount` 추출, T008에서 생성한 `confirmPaymentAndUpdate(orderId, paymentKey, amount)` 서비스 함수를 직접 호출 (내부 API route HTTP fetch 금지), 결과 `{orderNumber, status}` → `<PaymentResultView>` 렌더
- [ ] T033 [P] [US3] 결제 실패 복귀 처리 페이지 — `src/app/payment/fail/page.tsx`: Server Component, `searchParams`에서 `orderId, code, message` 추출, `src/lib/payments/updatePaymentAttempt.ts` 서비스 함수 `markPaymentFailed(idempotencyKey, failureCode, failureReason)` 직접 호출 (내부 API route HTTP fetch 금지) → `payment_attempts.status='failed', failure_reason=message` 업데이트, `<PaymentFailure orderNumber failureReason>` 렌더
- [ ] T034 [P] [US3] PaymentSuccess 컴포넌트 — `src/components/payment/PaymentSuccess.tsx`: 주문 번호, 주문 항목 요약, "/orders/[orderNumber] 주문 확인하기" 링크, 장바구니 items 중 주문 항목 `removeItems` 호출 (장바구니 경로일 때만)
- [ ] T035 [P] [US3] PaymentFailure 컴포넌트 — `src/components/payment/PaymentFailure.tsx`: 실패 이유 텍스트 (`role="status"` aria-live="polite"), "다시 결제하기" 버튼 (`POST /api/orders/[orderNumber]/payment-attempt` → 새 idempotencyKey → Toss SDK 또는 fake-pg), "장바구니로 돌아가기" `<Link href="/cart">`
- [ ] T036 [US3] PaymentPending 컴포넌트 — `src/components/payment/PaymentPending.tsx`: `useOrderStatus(orderNumber)` 훅으로 지수 백오프 폴링, `status='unknown' || 'pending'`인 동안 폴링 유지, `useEffect` + `setTimeout(60000)` → 60초 후 `showExtendedMessage=true` 상태 전환, 기본 문구: "결제 결과를 확인하고 있습니다...", 60초 후 문구: "결제 결과를 아직 확인하지 못했습니다. 결과가 확인되면 이 주문 페이지에 반영됩니다. 같은 주문으로 다시 결제하지 마세요.", 주문 번호 + `/orders/[orderNumber]` 링크 표시, 재시도 버튼 없음, 전체 영역 `role="status"` `aria-live="polite"` `aria-atomic="true"`, `status='confirmed' || 'failed'`이면 부모 `PaymentResultView`가 해당 화면으로 전환
- [ ] T037 [US3] PaymentResultView 조합 컴포넌트 — `src/components/payment/PaymentResultView.tsx`: `initialStatus: PaymentDisplayStatus`, `orderNumber: string`, `source?: OrderSource` props, `status`에 따라 `PaymentSuccess | PaymentPending | PaymentFailure` 렌더. `PaymentPending`에서 폴링으로 `confirmed` 감지 시 `PaymentSuccess`로 전환
- [ ] T038 [US3] 게스트 주문 확인 페이지 — `src/app/orders/[orderNumber]/page.tsx`: Server Component, `orderNumber`로 DB 조회, 최신 `payment_attempts`의 status가 `unknown`이면 `payment_key`로 `toss.getPaymentStatus` 직접 조회 → DB 업데이트, 최신 상태로 `PaymentResultView` 렌더 (캐시 없음, 매 방문 재조회)
- [ ] T039 [P] [US3] 결제 성공 E2E 테스트 — `tests/e2e/payment-success.spec.ts`: 장바구니 → 주문서 → fake-pg success → 성공 화면 → 주문 항목 장바구니 제거 확인
- [ ] T040 [P] [US3] 결제 실패·재시도 E2E 테스트 — `tests/e2e/payment-failure.spec.ts`: (1) failure → 실패 화면 + "다시 결제하기", (2) 재시도 → success → 최종 1건 확인, (3) "장바구니로 돌아가기" 링크
- [ ] T041 [US3] Phase 3 장애 시나리오 E2E 통과 확인 — `npx playwright test tests/e2e/payment-fault-scenarios.spec.ts tests/e2e/payment-pending.spec.ts` 전부 통과 확인. 실패 항목은 원인 수정 후 재실행 (최대 3회)

**Checkpoint**: 모든 E2E 통과 확인

---

## Phase 7: US5 — 접근성과 모바일 호환성

**Goal**: 키보드 완전 흐름, 스크린리더 안내, axe 위반 0건

**Independent Test**: `tests/e2e/accessibility.spec.ts` 단독 실행

- [ ] T042 [P] [US5] 키보드 탐색 완성 — `/cart`, `/checkout`, `/payment/success`, `/payment/fail`, `/orders/[orderNumber]` 각 화면: 모든 버튼·링크·입력 필드에 `tabIndex` 자연 순서, focus-visible 스타일 (Tailwind `focus-visible:ring-2`), Enter로 버튼 동작 확인
- [ ] T043 [P] [US5] `role="status"` 적용 완성 — `src/components/payment/PaymentPending.tsx`: 전체 영역 `role="status" aria-live="polite" aria-atomic="true"`, `src/components/payment/PaymentFailure.tsx`: 실패 이유 영역 `role="status"`, 상태 변경 시 스크린리더 안내 확인
- [ ] T044 [US5] 360px 레이아웃 가로 스크롤 없음 — `src/app/cart/page.tsx`, `src/app/checkout/page.tsx`, 결제 결과 컴포넌트들: Tailwind `max-w-full overflow-x-hidden`, 360px 화면 Chrome DevTools로 수동 확인 후 필요 시 클래스 조정
- [ ] T045 [US5] axe 접근성 E2E 테스트 — `tests/e2e/accessibility.spec.ts`: `@axe-core/playwright`로 `/cart`, `/checkout`, `/payment/success` 각 화면 axe 검사, 위반 0건 assertion

**Checkpoint**: `tests/e2e/accessibility.spec.ts` 단독 통과

---

## Phase 8: Polish & 측정 준비

**Purpose**: 최종 검증, 커밋 태그

- [ ] T046 [P] TypeScript strict 최종 검사 — `npx tsc --noEmit` 에러 0건
- [ ] T047 [P] 전체 테스트 통과 — `npm run test && npm run test:e2e` 에러 0건
- [ ] T048 quickstart.md 7가지 시나리오 수동 검증 — `npm run dev:test` 환경에서 quickstart.md 순서대로 직접 실행
- [ ] T049 측정용 커밋 태그 생성 — `git tag 003-checkout-payment-measured` (체크포인트 B: 프로덕션 빌드 측정 준비)
- [ ] T050 [P] `.env.local.example` 갱신 — S3 신규 환경 변수(`TOSS_SECRET_KEY`, `NEXT_PUBLIC_TOSS_CLIENT_KEY`, `TOSS_WEBHOOK_SECRET`, `NEXT_PUBLIC_PAYMENT_PROVIDER`) 추가: **변수 이름과 설명만 기재, 값은 반드시 비움**. `.env.local` 파일은 열지 않음

---

## Dependencies & Execution Order

### Phase 의존 관계

- **Phase 1 (Setup)**: 없음 — 즉시 시작 가능
- **Phase 2 (Foundational)**: Phase 1 완료 후 시작 (T001~T005 타입 필요)
- **Phase 3 (US4 TDD)**: Phase 2 완료 후 — 가짜 PG 모듈 필요
- **Phase 4 (US1)**: Phase 2 완료 후 — cart store 필요
- **Phase 5 (US2)**: Phase 4 완료 후 — 주문서는 cart 항목 필요
- **Phase 6 (US3)**: Phase 2 + Phase 5 완료 후 — 결제 흐름은 주문서 완성 필요
- **Phase 7 (US5)**: Phase 6 완료 후 — 모든 화면 완성 후 접근성 보완
- **Phase 8 (Polish)**: Phase 7 완료 후

### 단일 개발자 순차 실행 순서

```
Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8
```

---

## Parallel Opportunities

### Phase 1 병렬 가능 태스크
```
병렬: T002 (cart.ts) + T003 (order.ts) + T004 (payment.ts)
순차: T001 → T005
```

### Phase 2 병렬 가능 태스크
```
T006 순차 실행 후
병렬: T007 (cart store) + T008 (toss.ts) + T009 (fake.ts) + T011 (queries.ts)
순차: T010 (fake-pg page) — T009 완료 후
```

### Phase 4 병렬 가능 태스크
```
T015 + T016 → (같은 파일, 순차)
병렬: T017 (cart/page.tsx) + T018 (CartItemList) + T019 (CartItemRow)
순차: T020 → T021
```

### Phase 6 병렬 가능 태스크
```
병렬: T027 + T028 + T029 (독립 API routes)
병렬: T032 + T033 (payment success/fail pages)
병렬: T034 + T035 (PaymentSuccess + PaymentFailure — 독립 컴포넌트)
병렬: T039 + T040 (독립 E2E 파일)
순차 의존: T026 → T031 → T032 → T037 → T041
순차 의존: T036 → T037 (PaymentPending이 PaymentResultView에 필요)
```

---

## Implementation Strategy

### 최소 가능 제품 (MVP) — US1 + US2 + 기본 US3

1. Phase 1 완료 (타입 + DB 스키마)
2. Phase 2 완료 (기반 모듈)
3. Phase 3 완료 (장애 테스트 먼저 작성)
4. Phase 4 완료 → 장바구니 기능 작동 확인
5. Phase 5 완료 → 주문서 기능 작동 확인
6. Phase 6 완료 → 결제 흐름 완성 + 장애 테스트 통과
7. Phase 7 → 접근성 보완
8. Phase 8 → 최종 검증

### 태스크 단위 커밋 형식

```
[S3] T001 @tosspayments/tosspayments-js 설치
[S3] T002-T004 S3 타입 정의 (cart, order, payment)
[S3] T005 Supabase orders/payment_attempts 마이그레이션
[S3] T012-T014 장애 시나리오 E2E 테스트 작성 (Constitution I TDD)
...
```
