# Implementation Plan: S5 혼잡 시 대기 화면

**Branch**: `005-waiting-room` | **Date**: 2026-11-29 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-waiting-room/spec.md`

---

## Summary

사용자가 몰릴 때 `/checkout` 진입 전에 대기 화면을 거치게 한다. 클라이언트는 `GET /api/queue/[token]`을 반복 호출하고, 서버가 돌려주는 `next_poll_after_ms`에 ±25% jitter를 더해 다음 조회 시점을 결정한다(K7 선정안). 오류 시에는 지수 백오프(2s 시작, ×2, 최대 30s) + ±20% jitter를 적용한다. `can_proceed: true` 응답을 받으면 `admission_token`을 HttpOnly 쿠키로 받고 `/checkout`으로 자동 이동한다. Next.js 미들웨어가 `/checkout` 진입 시 쿠키를 검증하여 없거나 만료된 경우 `/waiting-room`으로 리다이렉트한다.

---

## Technical Context

**Language/Version**: TypeScript 5.x (strict mode)

**Primary Dependencies**:
- Next.js 15 (App Router, middleware)
- @supabase/ssr + @supabase/supabase-js (서버 쿠키 클라이언트)
- @tanstack/react-query v5 (서버 상태 관리)
- Zustand v5 (클라이언트 상태)
- Vitest + @testing-library/react (단위 테스트)
- Playwright + @axe-core/playwright (E2E + 접근성)
- k6 (부하 테스트 — 로컬 전용)

**Storage**: Supabase PostgreSQL — 신규 테이블 `queue_tokens`, `products` 테이블 컬럼 추가

**Testing**: Vitest (단위), Playwright (E2E)

**Target Platform**: 모바일 브라우저 (Chrome 우선, 360px 뷰포트)

**Project Type**: web-service

**Performance Goals**: 부하 테스트 peak_rps_pct_of_vus < 0.50 (100 VU 기준 초당 최대 요청 수 < 50 req/s)

**Constraints**: 로컬 Supabase만 사용, Vercel/원격 Supabase에 부하 금지, 새 라이브러리 추가 없음

**Scale/Scope**: 100 VU 동시 접속 시나리오, 2개 신규 API 엔드포인트, 1개 신규 페이지, 1개 미들웨어

---

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 상태 | 근거 |
|------|------|------|
| I: 최선책으로 바로 구현 | ✓ | K7 선정안(next_poll_after_ms + jitter)으로 직접 구현. 즉시 재시도 대안 없음 |
| II: 성능 측정 환경 | ✓ | 로컬 prod 빌드 + 로컬 Supabase만. Vercel 금지 명시 |
| III: 서버 작업 최소화 | ✓ | POST /api/queue, GET /api/queue/[token] 두 엔드포인트만. 서버 순서 알고리즘 없음 |
| IV: RLS | ✓ | queue_tokens는 service role key로만 접근 (미들웨어·API route 서버 사이드) |
| V: 타입 안전성 | ✓ | TypeScript strict, any 없음 |
| VI: 범위 준수 | ✓ | spec.md 범위 밖(봇 대응, 모니터링, 기능 플래그) 건드리지 않음 |

---

## Project Structure

### Documentation (this feature)

```text
specs/005-waiting-room/
├── plan.md              # This file
├── research.md          # Phase 0 output — K7 선정안 근거, 확정값
├── data-model.md        # Phase 1 output — queue_tokens, TypeScript types
├── quickstart.md        # Phase 1 output — E2E 검증 시나리오
├── contracts/
│   ├── api-queue.md         # POST /api/queue, GET /api/queue/[token] 계약
│   ├── middleware-admission.md  # /checkout 미들웨어 계약
│   └── load-test.md         # k6 부하 테스트 계약
└── tasks.md             # Phase 2 output (/speckit-tasks — 아직 미생성)
```

### Source Code (repository root)

```text
src/
├── middleware.ts                        # 신규 — /checkout admission_token 검증
├── types/
│   └── queue.ts                         # 신규 — QueueToken, QueuePosition, QueueSession
├── lib/
│   └── queue/
│       ├── backoff.ts                   # 신규 — exponential backoff + jitter 계산
│       ├── polling.ts                   # 신규 — next_poll_after_ms + jitter 계산
│       ├── backoff.test.ts              # 신규 — 단위 테스트
│       └── polling.test.ts              # 신규 — 단위 테스트
├── app/
│   ├── api/
│   │   └── queue/
│   │       ├── route.ts                 # 신규 — POST /api/queue (토큰 발급)
│   │       ├── route.test.ts            # 신규 — 단위 테스트
│   │       └── [token]/
│   │           ├── route.ts             # 신규 — GET /api/queue/[token] (순번 조회)
│   │           └── route.test.ts        # 신규 — 단위 테스트
│   └── waiting-room/
│       └── page.tsx                     # 신규 — 대기 화면 (순번·예상 시간·폴링)
├── components/
│   └── waiting-room/
│       ├── WaitingRoomClient.tsx        # 신규 — 폴링 로직 + 자동 이동
│       └── QueuePosition.tsx            # 신규 — 순번·예상 시간 표시 (aria-live)
└── supabase/   (실제 경로: 프로젝트 루트 supabase/)

supabase/
└── migrations/
    └── 20261129000001_s5_queue_waiting_room.sql  # 신규 — queue_tokens, products 컬럼 추가

scripts/
└── load-test-queue.js                   # 신규 — k6 부하 테스트 스크립트

docs/
└── measurements/
    ├── 005-waiting-room.json            # 측정 결과 (Checkpoint B 이후 작성)
    └── 005-waiting-room.md              # 측정 요약 (Checkpoint B 이후 작성)
```

**Structure Decision**: Next.js App Router 단일 프로젝트 구조. 폴링 로직은 `src/lib/queue/`에 순수 함수로 분리하여 단위 테스트 가능하게 한다. 대기 화면은 Server Component wrapper (`page.tsx`) + Client Component (`WaitingRoomClient.tsx`) 패턴으로 기존 checkout 페이지와 동일하게 구성한다.

---

## Plan에서 확정한 값

| 항목 | 값 | 근거 |
|------|-----|------|
| AdmissionToken TTL | 300초 (5분) | 자동 이동이 즉시 발생하므로 짧아도 충분. 절전 모드 복귀 여유 포함 |
| Deduplication window | 5000ms | 같은 창 새로고침+폴링 동시 도달 시 중복 처리 방지 |
| 기본 `next_poll_after_ms` | 5000ms | 서버가 명시하지 않을 때 클라이언트 기본값 |
| 오류 시 초기 백오프 | 2000ms | 즉시 재시도 금지, 최소 2초 간격 |
| 백오프 증가 배율 | 2× | 지수 백오프 표준 |
| 백오프 최대값 | 30000ms | 30초 이상은 UX에 부정적 |
| Jitter 범위 (`next_poll_after_ms` 기반) | ±25% | 분산 충분, UX 허용 범위 |
| Jitter 범위 (백오프 기반) | ±20% | 오류 복구 시 집중 완화 |
| Admission cookie: Path | `/checkout` | 최소 범위. checkout 외 경로에 불필요 |
| Admission cookie: SameSite | Strict | CSRF 방지 |
| Admission cookie: HttpOnly | true | JS 접근 차단 |

---

## 구현 방식 요약 (K7 선정안)

### 1. DB 마이그레이션

```sql
-- queue_tokens 테이블
CREATE TABLE queue_tokens (
  token TEXT PRIMARY KEY,
  position INT NOT NULL,
  estimated_wait_secs INT NOT NULL,
  can_proceed BOOLEAN NOT NULL DEFAULT false,
  admission_token TEXT,
  admission_expires_at TIMESTAMPTZ,
  last_polled_at TIMESTAMPTZ,
  cached_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '10 minutes')
);

-- products 컬럼 추가
ALTER TABLE products ADD COLUMN is_flash_sale BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN flash_sale_starts_at TIMESTAMPTZ;
```

RLS: `queue_tokens`는 RLS 비활성 (서비스 롤 키로만 서버에서 접근).

### 2. API Routes

**POST /api/queue**
- 새 UUID 토큰 생성 → `queue_tokens` INSERT
- 초기 `position`은 현재 대기 수 + 1 (시연용: 단순 카운트)
- 201 `{ token: string }` 반환

**GET /api/queue/[token]**
- `last_polled_at` 체크: 5초 이내면 `cached_response` 반환 (dedup)
- `position` 감소 로직: 시연용 단순 감소 (seconds / 5 클램프)
- `can_proceed: true`이면 admission_token UUID 발급 → Set-Cookie
- `Retry-After` 헤더 함께 반환 (next_poll_after_ms / 1000 초)

### 3. Next.js Middleware

```typescript
// src/middleware.ts
export const config = { matcher: ['/checkout', '/checkout/:path*'] }
// admission_token 쿠키 없음 or DB 검증 실패 → /waiting-room?returnTo=<url>
```

서비스 롤 키로 Supabase 조회 (Edge Runtime 호환 — `@supabase/ssr`).

### 4. 클라이언트 폴링 (WaitingRoomClient.tsx)

```
mount → POST /api/queue (sessionStorage에 token 저장, 이미 있으면 재사용)
     → setInterval: GET /api/queue/[token]
         성공: delay = nextPollAfterMs × (1 + random(-0.25, 0.25))
         오류: delay = min(backoff × (1 + random(-0.20, 0.20)), 30000); backoff *= 2
     → can_proceed true: router.push('/checkout') + role="status" 안내
```

### 5. 접근성

- `role="status"` 영역: 순번·예상 시간 (aria-live="polite", 폴링마다 갱신하되 중복 방지)
- `role="status"` 별도 영역: "입장 순서가 되었습니다" (can_proceed 시)
- 360px 가로 스크롤 없음 (max-width: 100%, overflow-x: hidden)

### 6. 부하 테스트 (k6)

`scripts/load-test-queue.js` — 100 VU, 각 VU가 POST → GET 반복.
결과: `docs/measurements/005-waiting-room-raw.json` → 처리 후 `.json` / `.md`.

---

## 측정 시나리오

**SC-001: 재시도 분산**
- 로컬 prod 빌드 + 로컬 Supabase
- k6 100 VU, 30초 실행
- 성공 기준: peak_rps_pct_of_vus < 0.50 (1초 내 집중 비율 < 50%)

**SC-002~SC-006: E2E / 접근성**
- `npm run test:e2e -- --grep "waiting-room"` (Playwright)
- axe 위반 0건, 360px 가로 스크롤 없음

**SC-007: Admission Token Guard**
- `npm run test:e2e -- --grep "admission-guard"`
- 토큰 없음·만료 → `/waiting-room` 리다이렉트 확인
