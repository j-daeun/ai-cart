# Implementation Plan: 장바구니 · 주문서 · 안전한 결제

**Branch**: `003-checkout-payment` | **Date**: 2026-11-29 | **Spec**: specs/003-checkout-payment/spec.md

**Input**: Feature specification from `/specs/003-checkout-payment/spec.md`

## Summary

S3은 K8 "결제가 불확실할 때 주문 지키기" 설계를 그대로 구현한다. 핵심은 세 가지다:
1. 결제 결과를 알 수 없을 때 "실패"가 아닌 "확인 중" 상태로 두고, 화면 폴링과 웹훅 두 경로로 최종 상태를 확정한다.
2. 멱등 키(`payment_attempts.idempotency_key`)와 DB 레벨 직렬화(`create_payment_attempt` RPC + orders 행 잠금)로 같은 주문에 결제가 두 번 처리되지 않도록 막는다.
3. 버튼 잠금으로 클라이언트 연타를 줄이고, 서버에서 "확인 중"·"성공" 시도 존재 여부를 검사해 새 시도를 거부한다.

Constitution 원칙 I 예외에 따라 장애 시나리오 E2E 테스트를 먼저 작성하고 그것을 통과하는 방식으로 구현한다.

**결제 대행사**: 토스페이먼츠(Toss Payments) 테스트 모드 (plan에서 확정)
**장바구니 상태**: Zustand + sessionStorage persist (브라우저 세션 단위)
**"확인 중" 전환 기준**: 60초 — 경과 후 화면 문구 변경, 상태는 "확인 중" 유지 (spec 확정값)
**폴링 간격**: 2초 시작, 2× 배수, 최대 30초 상한

## Technical Context

**Language/Version**: TypeScript 6.0.3 / Node.js 20 LTS (Next.js 15.5)

**Primary Dependencies**: Next.js 15 App Router, TanStack Query 5, Zustand, Supabase JS 2, `@tosspayments/tosspayments-sdk` (신규 — 체크포인트 A에서 승인, 실제 npm 패키지명)

**Storage**:
- Supabase PostgreSQL: `orders`, `order_items`, `payment_attempts` 테이블 신규
- sessionStorage (Zustand persist): 장바구니 상태 (브라우저 세션 단위, 서버 저장 없음)

**Testing**: Vitest (단위), Playwright (E2E + 6가지 장애 시나리오)

**Target Platform**: 모바일 웹 (360px+, Chrome 우선, iOS Safari 핵심 흐름)

**Project Type**: 모바일 커머스 웹앱 (Next.js App Router 단일 프로젝트)

**Performance Goals**: Core Web Vitals "좋음" (LCP ≤2.5초, INP ≤200ms, CLS ≤0.1). Constitution 기준 환경 (1.8× CPU throttle, Slow 4G) 프로덕션 빌드에서 측정.

**Constraints**:
- 결제 시크릿 키: 서버 전용 (클라이언트 번들 금지)
- 중복 결제: DB 레벨 직렬화 (`create_payment_attempt` PostgreSQL 함수 + `orders` 행 잠금)
- 개인정보(이름·연락처): 로그 출력 전 마스킹

**Scale/Scope**: 게스트 단일 사용자 흐름, 테스트 모드 결제만, P0 · 1차 배포

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 게이트 | 상태 | 근거 |
|--------|------|------|
| 기본 검사 (타입·단위·E2E) | ✓ PASS | 모든 PR 병합 조건. tasks에 포함 |
| 성능 목표 (Core Web Vitals "좋음") | ✓ PASS | 체크포인트 B에서 측정·기록 |
| 결제 정확성 | ✓ PASS | 6가지 장애 시나리오 E2E (FR-009, SC-001). TDD 선적용(Constitution I 예외) |
| 접근성 | ✓ PASS | 키보드 완전 흐름(FR-011), role="status"(FR-012), axe 0건(SC-006) |
| 보안 | ✓ PASS | 결제 시크릿 키 서버 전용. 개인정보(이름·연락처) 로그 마스킹 |
| FE 몫 (Constitution III) | ✓ PASS | 서버 작업은 결제 확정(webhook, confirm API, order status)에 필요한 최소한. 대기열·에러 모니터링·봇 대응 없음 |
| 범위 준수 (Constitution IV) | ✓ PASS | 로그인·회원가입·쿠폰·포인트·AI 없음 |

**Constitution I 예외 적용**: S3 결제는 장애 시나리오 테스트를 먼저 작성하고 통과 방식으로 진행. tasks.md 순서: 가짜 PG 어댑터 → 장애 시나리오 테스트 → 구현 → 검증.

**Phase 1 재검사**: data-model.md, contracts/ 작성 후 재검토 → 위반 없음. Complexity Tracking 해당 없음.

## Project Structure

### Documentation (this feature)

```text
specs/003-checkout-payment/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── api.md           # REST API 계약
│   └── cart-store.md    # 장바구니 상태 관리 계약
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── app/
│   ├── cart/
│   │   └── page.tsx                      # 장바구니 화면
│   ├── checkout/
│   │   └── page.tsx                      # 주문서 화면 (장바구니·바로구매 공통)
│   ├── payment/
│   │   ├── success/
│   │   │   └── page.tsx                  # Toss 성공 복귀 처리 → confirm API → 결과 렌더
│   │   └── fail/
│   │       └── page.tsx                  # Toss 실패 복귀 처리 → 실패 화면 렌더
│   ├── orders/
│   │   └── [orderNumber]/
│   │       └── page.tsx                  # 게스트 주문 확인 (Server Component, 매 방문 재조회)
│   ├── fake-pg/
│   │   └── page.tsx                      # 가짜 결제 대행사 화면 (테스트·E2E 전용)
│   └── api/
│       ├── orders/
│       │   ├── route.ts                  # POST: 주문 + 첫 결제 시도 생성
│       │   └── [orderNumber]/
│       │       ├── route.ts              # GET: 주문·결제 상태 조회
│       │       └── payment-attempt/
│       │           └── route.ts          # POST: 재시도용 새 결제 시도 생성
│       └── payments/
│           ├── confirm/
│           │   └── route.ts              # POST: Toss 결제 확인
│           └── webhook/
│               └── route.ts              # POST: Toss 웹훅 수신 + 서명 검증
├── components/
│   ├── cart/
│   │   ├── CartItemList.tsx
│   │   ├── CartItemRow.tsx
│   │   └── EmptyCart.tsx
│   ├── checkout/
│   │   ├── CheckoutPage.tsx              # 주문서 Client 컴포넌트
│   │   ├── ShippingForm.tsx
│   │   └── OrderSummary.tsx
│   └── payment/
│       ├── PaymentResultView.tsx         # 성공·확인중·실패 상태 전환 (Client, 폴링)
│       ├── PaymentSuccess.tsx
│       ├── PaymentPending.tsx            # 폴링 + 60초 문구 전환 + role="status"
│       └── PaymentFailure.tsx
├── lib/
│   ├── cart/
│   │   └── store.ts                      # Zustand cart store (sessionStorage persist)
│   ├── orders/
│   │   └── queries.ts                    # TanStack Query: 주문 상태 조회
│   └── payments/
│       ├── toss.ts                       # Toss Payments 서버 측 API 호출 (callTossConfirm, getPaymentStatus)
│       ├── confirmPayment.ts             # confirmPaymentAndUpdate 서비스 함수 (API route + Server Component 공용)
│       ├── updatePaymentAttempt.ts       # markPaymentFailed 서비스 함수 (payment/fail Server Component용)
│       └── fake.ts                       # 가짜 PG 서버 측 처리 (E2E 전용)
└── types/
    ├── cart.ts
    ├── order.ts
    └── payment.ts

supabase/
└── migrations/
    └── YYYYMMDDHHMMSS_s3_orders_payments.sql  # orders, order_items, payment_attempts + RPC

tests/
├── e2e/
│   ├── cart.spec.ts                      # 장바구니 추가·수량·삭제·바로구매
│   ├── checkout.spec.ts                  # 주문서 작성 (유효성 검사 포함)
│   ├── payment-success.spec.ts           # 결제 성공 흐름
│   ├── payment-failure.spec.ts           # 결제 실패·재시도·중복 거부
│   ├── payment-pending.spec.ts           # "확인 중" + 60초 문구 전환 + 늦은 웹훅
│   └── payment-fault-scenarios.spec.ts   # 6가지 장애 시나리오 CI 필수 (FR-009)
└── unit/
    └── payments/
        └── idempotency.test.ts           # 멱등 키 로직 + 동시 시도 거부 단위 테스트
```

**Structure Decision**: Next.js App Router 단일 프로젝트. 기존 S0~S2 패턴(Server Component + Client Component + TanStack Query) 그대로 유지.
