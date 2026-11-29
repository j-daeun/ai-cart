# Data Model: S5 혼잡 시 대기 화면

**Date**: 2026-11-29 | **Branch**: `005-waiting-room`

---

## 신규 테이블: `queue_tokens`

대기열 토큰 상태를 관리한다. 서버 측 대기열 순서 알고리즘은 없고,
포트폴리오 시연용으로 position을 시간 흐름에 따라 단순 감소시킨다.

```sql
CREATE TABLE queue_tokens (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  token                TEXT        NOT NULL UNIQUE,  -- 클라이언트가 갖는 QueueToken
  position             INTEGER     NOT NULL CHECK (position >= 0),
  estimated_wait_secs  INTEGER     NOT NULL DEFAULT 0 CHECK (estimated_wait_secs >= 0),
  can_proceed          BOOLEAN     NOT NULL DEFAULT false,
  admission_token      TEXT        UNIQUE,          -- can_proceed=true 시 발급
  admission_expires_at TIMESTAMPTZ,                 -- admission_token 만료 시각
  last_polled_at       TIMESTAMPTZ,                 -- deduplication window 기준
  cached_response      JSONB,                       -- 5초 이내 재조회 시 반환할 캐시
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL         -- QueueToken 자체 TTL
);
```

### 필드 설명

| 필드 | 타입 | 설명 |
|---|---|---|
| `token` | TEXT UNIQUE | 클라이언트가 sessionStorage에 보관하는 대기 식별자. `crypto.randomUUID()` |
| `position` | INTEGER | 현재 대기 순번. 0이면 "즉시 가능"에 가까운 상태 |
| `estimated_wait_secs` | INTEGER | 예상 대기 시간(초). 서버가 position × 평균 처리 시간으로 계산 |
| `can_proceed` | BOOLEAN | true면 admission_token도 채워짐 |
| `admission_token` | TEXT | can_proceed=true 시 생성되는 단기 UUID 토큰 |
| `admission_expires_at` | TIMESTAMPTZ | `now() + 300s` (AdmissionToken TTL = 5분) |
| `last_polled_at` | TIMESTAMPTZ | 직전 조회 시각. deduplication window(5s) 계산에 사용 |
| `cached_response` | JSONB | last_polled_at + 5s 이내 재조회 시 반환할 직전 응답 |
| `expires_at` | TIMESTAMPTZ | QueueToken 자체 만료. 발급 시 `now() + 1h` |

### RLS

- 쓰기: service role(API route) 전용 — RLS 우회
- 읽기: 불필요 (token 값을 아는 사람만 조회 가능하도록 API route에서 직접 제어)

```sql
ALTER TABLE queue_tokens ENABLE ROW LEVEL SECURITY;
-- 외부 직접 SELECT 차단 (API route가 service role로만 접근)
```

---

## `products` 테이블 컬럼 추가

기존 테이블에 타임세일 필드 2개를 추가한다. 기존 행은 모두 기본값으로 처리된다.

```sql
ALTER TABLE products
  ADD COLUMN is_flash_sale      BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN flash_sale_starts_at TIMESTAMPTZ;
```

### 필드 설명

| 필드 | 타입 | 설명 |
|---|---|---|
| `is_flash_sale` | BOOLEAN | 타임세일 대상 상품 여부 |
| `flash_sale_starts_at` | TIMESTAMPTZ | 타임세일 시작 시각. NULL이면 미정 |

---

## 엔티티 관계

```
products (1) ─────────────────────────── (n) queue_tokens
                                              [queue_tokens가 특정 상품에 종속되지
                                               않는 단순 구조 — 체크아웃 흐름 전체
                                               를 게이트로 사용]
```

실제로 `queue_tokens`는 특정 상품 ID를 참조하지 않는다.
주문서(`/checkout`)에 진입하는 사용자라면 누구나 대기열을 거치는 단일 큐다.

---

## TypeScript 타입 (`src/types/queue.ts`)

```typescript
// POST /api/queue 응답
export type IssueTokenResponse = {
  token: string;        // QueueToken — sessionStorage에 저장
};

// GET /api/queue/[token] 응답 (can_proceed=false)
export type QueuePositionResponse = {
  position: number;             // 현재 대기 순번
  estimatedWaitSecs: number;    // 예상 대기 시간 (초)
  canProceed: false;
  nextPollAfterMs: number;      // 다음 조회 권장 간격 (ms)
};

// GET /api/queue/[token] 응답 (can_proceed=true)
export type QueueReadyResponse = {
  position: 0;
  estimatedWaitSecs: 0;
  canProceed: true;
  nextPollAfterMs: number;
  admissionToken: string;       // Set-Cookie로도 전달됨
};

export type QueuePollResponse = QueuePositionResponse | QueueReadyResponse;

// 클라이언트 sessionStorage 저장 구조
export type QueueSession = {
  token: string;        // QueueToken
  savedAt: number;      // Date.now()
};
```

---

## 상태 전이

```
[발급] → position=N (N>0) → position=N-1 → ... → position=0 → can_proceed=true
                                                                    ↓
                                                        admission_token 발급
                                                        쿠키 Set-Cookie
                                                        클라이언트 → /checkout
```

토큰 만료 흐름:
```
expires_at 초과 → API 404 → 클라이언트 새 토큰 발급 (FR-001 재진입)
admission_expires_at 초과 → middleware → /waiting-room 리디렉션
```
