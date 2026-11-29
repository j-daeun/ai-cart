# Quickstart Validation Guide: 장바구니 · 주문서 · 안전한 결제 (S3)

**Date**: 2026-11-29
**Branch**: `003-checkout-payment`

이 문서는 S3 구현이 완료된 후 기능이 올바르게 동작하는지 확인하는 실행 시나리오를 담는다.
구현 세부사항은 `tasks.md`와 각 소스 파일에 있다.

---

## 사전 조건

| 항목 | 확인 방법 |
|------|-----------|
| Supabase 로컬 실행 중 | `npx supabase status` |
| S3 마이그레이션 적용 | `npx supabase db reset` 또는 `npx supabase migration up` |
| 개발 서버 | `npm run dev:test` (`.env.test.local` 사용) |
| 가짜 PG 활성화 | `.env.test.local`에 `NEXT_PUBLIC_PAYMENT_PROVIDER=fake` 설정 |

```bash
# 로컬 환경 시작
npx supabase start
npm run dev:test
```

---

## 시나리오 1 — 장바구니 담기·관리

**목적**: User Story 1 (장바구니 추가·수량·삭제), SC-005 (360px 레이아웃)

```
1. /products/[id] 접속 → 옵션 선택
2. "장바구니 담기" 클릭
3. /cart 접속 → 담은 항목 확인
4. 수량 + 버튼 클릭 → 수량 증가, 금액 갱신 확인
5. 같은 옵션으로 같은 상품 다시 담기 → 수량 합산 확인
6. 삭제 버튼 클릭 → 항목 제거 확인
7. 모두 삭제 → 빈 장바구니 안내 표시 확인
```

**기대 결과**:
- 장바구니 아이콘 / 카운터 갱신
- 금액 합계 정확
- 360px 너비 가로 스크롤 없음

---

## 시나리오 2 — 장바구니 → 주문서 → 결제 성공

**목적**: User Story 1·2·3 핵심 흐름, SC-007 (3가지 결제 상태)

```
1. /cart → "주문하기" 클릭
2. /checkout → 이름·연락처·배송지 입력 → 결제 버튼 활성화 확인
3. 결제 버튼 클릭
4. /fake-pg?scenario=success → 즉시 성공 처리
5. /payment/success → "결제가 완료되었습니다" + 주문 번호 확인
6. 주문에 포함된 항목만 장바구니에서 제거됐는지 확인
```

**기대 결과**:
- 성공 화면: 주문 번호 (ORD-YYYYMMDD-XXXX 형식), 주문 항목 요약
- 장바구니: 주문 항목만 제거됨
- 주문 확인 링크 클릭 → /orders/[orderNumber] → 성공 상태 표시

---

## 시나리오 3 — 바로 구매 → 주문서 → 결제 성공

**목적**: User Story 1 (바로 구매 경로), 장바구니 불변 확인

```
1. 장바구니에 상품 A 담아두기
2. 상품 B 상세 → 옵션 선택 → "구매" 버튼 클릭
3. /checkout (source=direct, 상품 B만 주문 항목으로 채워짐) → 결제 진행
4. 결제 성공 후 /cart → 상품 A 그대로 있는지 확인
```

**기대 결과**:
- 주문서: 상품 B만 포함 (장바구니 상품 A 없음)
- 결제 성공 후 장바구니: 상품 A 여전히 존재

---

## 시나리오 4 — 결제 실패 → 재시도 → 성공

**목적**: User Story 3·4 (실패 흐름 + 재시도), SC-001

```
1. /checkout → 결제 진행
2. /fake-pg?scenario=failure → 실패 처리
3. /payment/fail → 실패 이유 표시 + "다시 결제하기" 버튼 확인
4. "다시 결제하기" 클릭 → /fake-pg?scenario=success
5. /payment/success → 성공 화면
6. /api/orders/[orderNumber] → 최종 결제 처리 1건 확인
```

**기대 결과**:
- 실패 화면: 실패 이유, "다시 결제하기" 버튼, "장바구니로 돌아가기" 링크
- 최종 주문 상태: 성공, 결제 시도 2건 (failed + confirmed)

---

## 시나리오 5 — "확인 중" → 60초 문구 전환 → 늦은 웹훅 성공

**목적**: User Story 3 (시나리오 3·6·7), SC-008, FR-006

```
1. /checkout → 결제 진행
2. /fake-pg?scenario=loss → successUrl 리디렉션 후 confirm API 오류 주입
3. /payment/success → "확인 중" 화면 표시 (폴링 시작) 확인
4. 60초 대기 → 화면 문구 변경 확인:
   "결제 결과를 아직 확인하지 못했습니다. 결과가 확인되면 이 주문 페이지에 반영됩니다.
    같은 주문으로 다시 결제하지 마세요."
5. 주문 확인 링크 클릭 → /orders/[orderNumber] → "확인 중" 상태 표시
6. 테스트 웹훅 전송:
   POST /api/payments/webhook (가짜 성공 웹훅)
7. 폴링 화면 → "결제 완료"로 자동 전환 확인
8. /orders/[orderNumber] → 성공 상태, 최종 결제 1건 확인
```

**기대 결과**:
- "확인 중" 화면: role="status" 속성 (스크린리더 안내)
- 60초 후 문구 변경, 재시도 버튼 없음
- 웹훅 수신 후 다음 폴링 시 성공으로 전환
- /orders/[orderNumber]: 서버가 직접 Toss API 조회 후 최신 상태 반영

---

## 시나리오 6 — 연타 방지 (버튼 잠금 + 멱등 키)

**목적**: User Story 4 (시나리오 1·3·7·8), SC-001

```
1. /checkout → 결제 버튼 클릭 (가짜 PG 느린 응답 주입)
2. 결제 버튼 여러 번 빠르게 클릭 → 버튼 비활성화 확인
3. 개발자 도구로 POST /api/orders 요청 1번만 전송됐는지 확인
4. 별도 탭에서 같은 URL로 POST /api/orders/[orderNumber]/payment-attempt 직접 호출
   → 409 ATTEMPT_IN_PROGRESS 응답 확인
```

**기대 결과**:
- 결제 버튼 한 번 클릭 후 비활성화
- 중복 주문/시도 없음

---

## 시나리오 7 — 키보드 접근성 전체 흐름

**목적**: User Story 5, SC-003, FR-011

```
1. 마우스 없이 Tab / Shift+Tab / Enter / Space 만으로:
   /cart → 주문하기 → /checkout → 모든 필드 입력 → 결제 버튼 → /fake-pg → 결과 화면
2. 각 단계에서 포커스 표시 확인
3. 결제 결과 화면 상태 변경 시 스크린리더 안내 확인 (role="status")
```

**기대 결과**:
- 모든 버튼·링크·입력 필드에 키보드 포커스 가능
- Enter로 버튼 클릭 가능
- 결제 상태 변경 → role="status" 영역 업데이트

---

## 자동화 테스트 실행

```bash
# 타입 검사
npx tsc --noEmit

# 단위 테스트
npm run test

# E2E 전체 (가짜 PG 사용)
npm run test:e2e

# 장애 시나리오 E2E만 (CI 필수)
npx playwright test tests/e2e/payment-fault-scenarios.spec.ts

# 접근성 검사 (axe)
npm run test:a11y
```

**CI 필수 통과 조건** (FR-009):
- `payment-fault-scenarios.spec.ts` 전체 통과 (6가지 장애 시나리오)
- `tsc --noEmit` 오류 없음
- 단위 테스트 전체 통과

---

## 실제 Toss 테스트 모드 연동 확인 (선택, Vercel Preview)

1. `.env.local` (Vercel Preview 환경 변수)에 Toss 테스트 키 설정:
   ```
   TOSS_SECRET_KEY=test_sk_...
   NEXT_PUBLIC_TOSS_CLIENT_KEY=test_ck_...
   NEXT_PUBLIC_PAYMENT_PROVIDER=toss
   ```
2. Vercel Preview 배포 후 수동으로 한 번 결제 흐름 완주
3. 성공·실패·취소 각 1회 확인 후 결과 메모

참고: `data-model.md`, `contracts/api.md`에서 엔티티 구조와 API 계약 상세 확인.
