# Research: 장바구니 · 주문서 · 안전한 결제 (S3)

**Date**: 2026-11-29
**Branch**: `003-checkout-payment`

이 문서는 Constitution 규칙에 따라 설계서(docs/design-decisions.md)의 기각된 대안과 이유를 옮기고, plan.md Technical Context의 미결 사항을 해소한다. ADR 초안이 된다.

---

## 1. 결제 대행사 선정

### Decision: 토스페이먼츠(Toss Payments)

**Rationale**:
- 한국 커머스에서 가장 널리 쓰이는 PG. 포트폴리오 관련성 최고.
- 테스트 모드 지원: 결제 성공·실패·취소를 카드 번호로 직접 조절 가능.
- 웹훅 지원: `payment.status.changed` 이벤트로 늦은 결과 수신 가능.
- 결제 상태 조회 API: `GET /v1/payments/{paymentKey}` — "확인 중" 재조회용.
- SDK: `@tosspayments/tosspayments-js` — 클라이언트 결제창 열기. npm 설치.
- 시크릿 키: 서버 전용(`TOSS_SECRET_KEY`). 클라이언트엔 클라이언트 키(`NEXT_PUBLIC_TOSS_CLIENT_KEY`)만 노출.
- 공식 Next.js 연동 예제 제공.

**Alternatives Considered**:

| 대안 | 기각 이유 |
|------|-----------|
| PortOne (구 아임포트) | PG 중계 서비스. 복잡도 추가 대비 포트폴리오 가치 낮음. 직접 연동이 더 명확한 이야기 |
| KakaoPay/NaverPay | 단일 결제 수단. 범용성 낮음. PG 흐름 전반을 보여주기 어려움 |
| Stripe | 한국 시장과 무관. 한국 카드·계좌 미지원 |

---

## 2. K8 "결제가 불확실할 때 주문 지키기" — 기각 대안 (설계서에서 이전)

### 원인 1: 응답이 끊겨 결제 결과를 알 수 없음

| 대안 | 기각 이유 |
|------|-----------|
| 실패로 처리하고 다시 결제 유도 | 이미 결제됐다면 중복 결제. 가장 위험한 선택 |
| 응답이 올 때까지 계속 대기 | 사용자 이탈·연타 유발. UX와 정합성 모두 나쁨 |
| 주문 내역에서 확인하라고만 안내 | 사용자가 직접 확인해야 함. 서비스 신뢰도 하락 |

**선택**: "확인 중" 상태 + 결제 조회로 확정 + 웹훅으로 보완
- 결과 불명을 별도 상태로 두어 "모름"을 "실패"로 오판하지 않음
- 화면(폴링)과 서버(웹훅) 두 경로 중 하나가 성공하면 확정

### 원인 2: 연타·새로고침으로 같은 결제 요청이 여러 번 감

| 대안 | 기각 이유 |
|------|-----------|
| 버튼 비활성화만 | 새로고침·다른 탭·네트워크 재전송은 막을 수 없음 |
| 서버에서 주문 상태로만 차단 | 동시에 도착한 두 요청의 경쟁 처리 필요. 잠금 없이는 불충분 |

**선택**: 멱등 키 + 버튼 잠금
- 버튼 잠금: 클라이언트 연타 감소 (UX 개선)
- 멱등 키 (`payment_attempts.idempotency_key`): 서버에서 중복 처리 차단 (정합성 보장)
- DB 레벨 직렬화 (`create_payment_attempt` RPC + orders 행 잠금): 동시 요청 중 하나만 성공

---

## 3. "확인 중" 전환 시간 확정

**Decision: 60초**

Spec에서 "~1분, plan에서 확정"으로 남긴 값.

**Rationale**:
- Toss Payments 테스트 모드 응답 최대 지연: 통상 30초 이내.
- 60초는 충분한 여유를 두면서도 사용자가 지나치게 오래 기다리지 않는 균형점.
- 실결제에서도 PG 응답 SLA는 대부분 30초 이내.
- 60초 후 문구 변경만 하고 상태는 "확인 중" 유지 → K8 원칙("모름을 실패로 처리는 위험") 준수.

---

## 4. 멱등 키 보관 방식

**Decision**: 서버 저장 (`payment_attempts.idempotency_key` = UUID)

**Rationale**:
- 클라이언트 생성 UUID는 새로고침 시 사라짐 → 재시도 추적 불가
- 서버에서 주문 생성 시 함께 생성해 `payment_attempts` 테이블에 저장
- 이 UUID를 Toss `orderId` 파라미터로 사용 → Toss 쪽에서도 같은 `orderId`는 중복 처리 않음
- 재시도(확정 실패 후 "다시 결제하기"): 새 UUID 생성 → 새 `payment_attempts` 행 삽입

**Key 흐름**:
```
POST /api/orders
  → INSERT INTO orders (...)
  → CALL create_payment_attempt(orderId, newUUID, amount)
  → Returns { orderNumber, idempotencyKey: newUUID, amount }

Client → Toss SDK: requestPayment({ orderId: idempotencyKey, ... })

Toss success → GET /payment/success?paymentKey=X&orderId=idempotencyKey&amount=N
  → POST /api/payments/confirm { paymentKey, orderId: idempotencyKey, amount }

POST /api/orders/[orderNumber]/payment-attempt (재시도)
  → CALL create_payment_attempt(orderId, newUUID2, amount)
  → Returns { idempotencyKey: newUUID2, amount }
```

---

## 5. 폴링 전략

**Decision**: 지수 백오프 (exponential backoff), 2초 시작, 2× 배수, 30초 상한

| 단계 | 간격 | 경과(누적) |
|------|------|-----------|
| 1 | 2초 | 2초 |
| 2 | 4초 | 6초 |
| 3 | 8초 | 14초 |
| 4 | 16초 | 30초 |
| 5+ | 30초 | 60초, 90초, ... |

- 60초 경과 시: 화면 문구 변경 (상태 유지, 폴링 계속)
- 폴링 무한 지속: "확인 중" 상태이면 사용자가 페이지를 떠나기 전까지 계속
- TanStack Query `refetchInterval`: 함수로 전달해 동적 간격 조절

**Alternatives Considered**:

| 대안 | 기각 이유 |
|------|-----------|
| 고정 간격 폴링 | 서버 부하 불필요하게 높임 |
| SSE (Server-Sent Events) | 연결 유지 복잡도. 웹훅으로 이미 서버→클라이언트 경로 있음 |
| WebSocket | 과도한 복잡도. 단순 폴링으로 충분 |

---

## 6. 가짜 결제 대행사(Fake PG) 아키텍처

**Decision**: Next.js 로컬 페이지 (`/fake-pg`) + Playwright 환경 주입

**Rationale**:
- 실제 Toss SDK 없이 E2E 테스트 가능
- Playwright에서 `NEXT_PUBLIC_PAYMENT_PROVIDER=fake` 환경 변수 주입으로 전환
- 시나리오 주입: URL 파라미터 `?scenario=delay|timeout|disconnect|success|failure`
- CI에서 외부 API 호출 없이 완전 자동 실행 (FR-010)

**Fake PG 흐름**:
```
Client (PAYMENT_PROVIDER=fake)
  → Toss SDK 대신 → router.push('/fake-pg?orderId=...&successUrl=...&failUrl=...&scenario=...')

/fake-pg page
  → 시나리오에 따라 즉시 또는 지연 후 successUrl 또는 failUrl로 redirect
  → 지연: setTimeout(delay) 후 redirect (지연 중 새로고침/닫기 테스트 가능)
  → 응답 유실: successUrl redirect 후 /api/payments/fake/confirm 에서 500 반환
  → 중간 끊김: redirect 없이 페이지 freeze
```

**서버 측 가짜 confirm API** (`PAYMENT_PROVIDER=fake` 시 활성화):
- `/api/payments/confirm` 내부에서 `PAYMENT_PROVIDER` 환경 변수를 보고 Toss API 대신 가짜 응답 반환
- 시나리오: `success`, `timeout`, `network_error` 등을 `payment_attempts` 테이블 메타데이터로 주입 가능

**Alternatives Considered**:

| 대안 | 기각 이유 |
|------|-----------|
| MSW (Mock Service Worker) | Service Worker 설정 복잡도. 네트워크 레이어 목 보다 어댑터 레이어 목이 테스트 의도에 더 명확 |
| Playwright network interception | Toss SDK가 iframe 사용 시 차단 불가. URL 파라미터 방식이 더 단순 |
| 별도 Express 목 서버 | 추가 프로세스 관리. Next.js 내장으로 충분 |

---

## 7. 장바구니 상태 관리

**Decision**: Zustand + `persist` 미들웨어 (sessionStorage 저장소)

**Rationale**:
- Spec: "장바구니 데이터는 브라우저 세션 단위로 유지된다(서버 저장 없음)."
- Zustand는 이미 프로젝트 의존성 (Constitution 기술 스택에 명시).
- `persist` 미들웨어로 sessionStorage 연동 → 탭 닫기·세션 만료 시 자동 초기화.
- 새 라이브러리 불필요.

**Cart Item ID 전략**:
- `${productId}-${stableStringify(sortedSelectedOptions)}` — 같은 상품+옵션 조합은 동일 ID
- 같은 ID로 `addItem` 호출 시 수량 합산

**Alternatives Considered**:

| 대안 | 기각 이유 |
|------|-----------|
| React Context | 대용량 상태 업데이트 시 불필요한 리렌더 |
| localStorage | 세션 초기화 미지원. Spec 요구사항(세션 단위) 불만족 |
| Supabase 서버 저장 | Spec 명시 제외 |

---

## 8. "바로 구매" 상태 전달

**Decision**: URL 파라미터를 통해 `/checkout`으로 전달

**Rationale**:
- `/checkout?source=direct&productId=X&optionIds=Y&quantity=1`
- 서버 컴포넌트에서 searchParams를 읽어 주문서 초기 상태 구성
- 장바구니와 완전 독립 → 바로 구매가 완료돼도 장바구니 불변
- 별도 sessionStorage 키 불필요 → 단순성

**Validation**:
- Server Component에서 productId + optionIds + quantity 유효성 검사
- 유효하지 않으면 상품 상세 페이지로 redirect

---

## 9. DB 직렬화 — `create_payment_attempt` PostgreSQL 함수

**Decision**: Supabase RPC 함수 + orders 행 잠금 (`SELECT FOR UPDATE`)

**Rationale**:
- 여러 탭에서 동시에 "다시 결제하기" 클릭 → 두 요청이 동시에 서버 도착 가능
- Application 레이어 체크만으로는 경쟁 조건(race condition) 발생
- PostgreSQL 함수 내에서 `orders` 행을 `SELECT FOR UPDATE`로 잠그면 순차 처리 보장
- 첫 요청만 성공, 나머지는 "ATTEMPT_IN_PROGRESS" 오류 반환

```sql
CREATE FUNCTION create_payment_attempt(
  p_order_id UUID,
  p_idempotency_key TEXT,
  p_amount INTEGER
) RETURNS TABLE(success BOOLEAN, attempt_id UUID, error_code TEXT)
LANGUAGE plpgsql AS $$
DECLARE
  v_conflict_count INTEGER;
  v_attempt_id UUID;
BEGIN
  -- orders 행 잠금: 동시 삽입 직렬화
  PERFORM FROM orders WHERE id = p_order_id FOR UPDATE;

  -- 활성 시도 존재 여부 확인
  SELECT COUNT(*) INTO v_conflict_count
  FROM payment_attempts
  WHERE order_id = p_order_id
    AND status IN ('pending', 'unknown', 'confirmed');

  IF v_conflict_count > 0 THEN
    RETURN QUERY SELECT false, NULL::UUID, 'ATTEMPT_IN_PROGRESS'::TEXT;
    RETURN;
  END IF;

  INSERT INTO payment_attempts (order_id, idempotency_key, amount, status)
  VALUES (p_order_id, p_idempotency_key, p_amount, 'pending')
  RETURNING id INTO v_attempt_id;

  RETURN QUERY SELECT true, v_attempt_id, NULL::TEXT;
END;
$$;
```

---

## 10. 주문 번호 형식

**Decision**: `ORD-YYYYMMDD-XXXX` (예: `ORD-20261129-A3K9`)

**Rationale**:
- URL-safe, 사람이 읽을 수 있음
- 날짜 포함으로 고객 서비스 대응 용이
- 4자리 대문자 랜덤: 하루 최대 36^4 = 1,679,616 주문 처리 가능 (포트폴리오 충분)
- 충돌 시 재시도 (UUID와 달리 짧아서 충돌 가능성 존재, 재시도로 해결)

**Generation** (PostgreSQL 함수 또는 Application Layer):
```sql
'ORD-' || to_char(NOW(), 'YYYYMMDD') || '-' || upper(substring(md5(random()::text) from 1 for 4))
```
