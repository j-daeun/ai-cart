# Tasks: S5 혼잡 시 대기 화면

**Input**: Design documents from `/specs/005-waiting-room/`

**Prerequisites**: plan.md ✓, spec.md ✓, research.md ✓, data-model.md ✓, contracts/ ✓

**Organization**: 태스크는 사용자 스토리 단위로 구성되어 각 스토리를 독립적으로 구현·검증할 수 있다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 다른 파일, 의존 없음 → 병렬 실행 가능
- **[Story]**: 해당 사용자 스토리 (US1–US4)

---

## Phase 1: Setup (신규 타입·유틸리티)

**Purpose**: 모든 사용자 스토리가 공유하는 타입 정의와 순수 함수 유틸리티 생성

- [X] T001 Create TypeScript queue types in `src/types/queue.ts` — IssueTokenResponse, QueuePositionResponse `{position: number; estimatedWaitSecs: number; canProceed: false; nextPollAfterMs: number}`, QueueReadyResponse `{position: 0; estimatedWaitSecs: 0; canProceed: true; nextPollAfterMs: number; admissionToken: string}`, QueuePollResponse (union), QueueSession `{token: string; savedAt: number}`
- [X] T002 [P] Implement exponential backoff utility in `src/lib/queue/backoff.ts` — `calcBackoffDelay(attempt: number): number`; initialBackoff=2000ms, multiplier=2×, max=30000ms, jitter ±20%: `backoff × (1 + Math.random() * 0.4 - 0.2)`
- [X] T003 [P] Implement polling jitter utility in `src/lib/queue/polling.ts` — `calcPollDelay(nextPollAfterMs: number, retryAfterMs?: number): number`; delay=`max(nextPollAfterMs || 5000, retryAfterMs ?? 0) × (1 + Math.random() * 0.5 - 0.25)`; jitter ±25%; nextPollAfterMs가 0 또는 미지정이면 fallback=5000ms 사용

---

## Phase 2: Foundational (DB 마이그레이션)

**Purpose**: 모든 사용자 스토리 구현의 전제 조건. 이 단계 없이는 어떤 API도 동작하지 않는다.

**⚠ CRITICAL**: 이 단계가 완료되기 전에 어떤 API 구현도 시작하면 안 된다.

- [X] T004 Create Supabase migration `supabase/migrations/20261129000001_s5_queue_waiting_room.sql` — `queue_tokens` 테이블(token TEXT NOT NULL UNIQUE, position INTEGER NOT NULL CHECK(position >= 0), estimated_wait_secs INTEGER NOT NULL DEFAULT 0 CHECK(estimated_wait_secs >= 0), can_proceed BOOLEAN NOT NULL DEFAULT false, admission_token TEXT UNIQUE, admission_expires_at TIMESTAMPTZ, last_polled_at TIMESTAMPTZ, cached_response JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL) + `ALTER TABLE queue_tokens ENABLE ROW LEVEL SECURITY` + `products` 테이블에 `is_flash_sale BOOLEAN NOT NULL DEFAULT false`, `flash_sale_starts_at TIMESTAMPTZ` 컬럼 추가

**Checkpoint**: DB 마이그레이션 완료 — 사용자 스토리 구현 가능

---

## Phase 3: User Story 1 — 대기 화면 기본 흐름 (Priority: P1) ⭐ MVP

**Goal**: 사용자가 `/checkout` 직접 접근 시 대기 화면으로 이동하고, 순번·예상 시간을 보며 `can_proceed: true`를 받으면 자동으로 `/checkout`으로 이동한다.

**Independent Test**: `npm run test:e2e -- --grep "waiting-room|admission-guard"` 통과

### Unit Tests for US1

- [X] T005 [P] [US1] Write unit tests in `src/lib/queue/backoff.test.ts` — calcBackoffDelay(0)=약 2000ms ±20%, calcBackoffDelay(1)=약 4000ms ±20%, calcBackoffDelay(10)이 30000ms 초과하지 않음, 같은 attempt 반복 호출 시 jitter로 인해 다른 값 반환
- [X] T006 [P] [US1] Write unit tests in `src/lib/queue/polling.test.ts` — calcPollDelay(5000)가 3750~6250 범위, retryAfterMs=10000이면 nextPollAfterMs=5000보다 큰 값 사용, jitter 적용으로 같은 호출 시 다른 값

### API Implementation

- [X] T007 [US1] Implement POST /api/queue in `src/app/api/queue/route.ts` — `crypto.randomUUID()`로 token 생성, `queue_tokens` INSERT(position=현재 대기 수+1 시연값, expires_at=now()+1h), 201 `{token: string}` 반환; 실패 시 500 `{error: "INTERNAL_ERROR"}`
- [X] T008 [US1] Write unit tests in `src/app/api/queue/route.test.ts` — POST 성공 시 201 + token UUID 반환, DB 오류 시 500
- [X] T009 [US1] Implement GET /api/queue/[token] in `src/app/api/queue/[token]/route.ts` — dedup: `last_polled_at`이 5초 이내면 `cached_response` 그대로 반환 + `Retry-After` 헤더; 토큰 없음·만료(`expires_at < now()`) 시 404 `{error: "TOKEN_NOT_FOUND"}`; position 감소 공식: `position = max(0, initialPosition - Math.floor((Date.now() - createdAt.getTime()) / 5000))` (5초마다 1씩 감소, 최소 0); position=0이면 can_proceed=true로 설정; `can_proceed: true`이면 admission_token UUID 발급·DB 저장(admission_expires_at=now()+300s) + `Set-Cookie: admission_token=<uuid>; HttpOnly; SameSite=Strict; Path=/checkout; Max-Age=300`; `Retry-After: <nextPollAfterMs/1000>` 헤더 포함
- [X] T010 [US1] Write unit tests in `src/app/api/queue/[token]/route.test.ts` — 200 대기 중 응답, 200 can_proceed=true + Set-Cookie, 5초 이내 재조회 시 cached_response 반환, 만료 토큰 404

### Middleware

- [X] T011 [US1] Create Next.js middleware in `src/middleware.ts` — `matcher: ['/checkout', '/checkout/:path*']`; **Edge Runtime 주의**: `next/headers` cookies API 사용 불가 → `request.cookies.get('admission_token')`으로 쿠키 접근; Supabase 클라이언트는 `@supabase/ssr`의 `createServerClient` 대신 `@supabase/supabase-js`의 `createClient(url, serviceRoleKey)`를 직접 사용; 토큰 없으면 → `NextResponse.redirect('/waiting-room?returnTo=<encodedUrl>')`; 있으면 `queue_tokens WHERE admission_token=? AND admission_expires_at > now()` 조회; NOT FOUND·만료 → redirect; FOUND → `NextResponse.next()`; `SUPABASE_SERVICE_ROLE_KEY`는 서버 전용(NEXT_PUBLIC_ 사용 금지)

### UI Components

- [X] T012 [P] [US1] Create QueuePosition display component in `src/components/waiting-room/QueuePosition.tsx` — props: `{position: number; estimatedWaitSecs: number}`; "현재 대기: {position}번" 텍스트; "약 {Math.ceil(estimatedWaitSecs/60)}분 남음" 텍스트; `role="status"` + `aria-live="polite"` + `aria-atomic="true"` — 갱신마다 매번 읽히지 않도록 `aria-live="polite"` 사용(polite는 현재 읽기 완료 후 알림)
- [X] T013 [US1] Create WaitingRoomClient component in `src/components/waiting-room/WaitingRoomClient.tsx` — sessionStorage 키 상수: `const QUEUE_TOKEN_KEY = 'queue_token'`; mount 시 `sessionStorage.getItem(QUEUE_TOKEN_KEY)`로 token 복원 또는 `POST /api/queue` 호출 후 `sessionStorage.setItem(QUEUE_TOKEN_KEY, token)` 저장; 폴링 루프: `GET /api/queue/[token]` → 성공 시 `calcPollDelay(nextPollAfterMs)` 후 재호출, 오류 시 `calcBackoffDelay(attempt)` 후 재호출(FR-018: WebSocket·SSE 사용 금지, 폴링만); `can_proceed: true` 수신 시: `role="status"` div에 "입장 순서가 되었습니다" 렌더 + `router.push(returnTo ?? '/checkout')`; 폴백 버튼 "주문서로 이동" 항상 표시; 404 수신 시 `sessionStorage.removeItem(QUEUE_TOKEN_KEY)` 후 `POST /api/queue` 재발급
- [X] T014 [US1] Create waiting room page in `src/app/waiting-room/page.tsx` — Server Component; `searchParams.returnTo` props WaitingRoomClient에 전달; "새로고침해도 순번이 유지돼요" 문구 포함; WaitingRoomClient·QueuePosition 렌더

### E2E Tests

- [X] T015 [US1] Write E2E tests in `e2e/waiting-room.spec.ts` — `grep:"waiting-room"`: (1) 토큰 없이 `/checkout` 접근 → `/waiting-room` 리디렉션 확인, (2) 순번·예상시간 텍스트 존재(`expect(page.getByText(/현재 대기: \d+번/)).toBeVisible()`), (3) "새로고침해도 순번이 유지돼요" 문구 존재, (4) **US1 Scenario 2**: mock API에서 position=5 반환 후 position=3으로 변경 → UI 텍스트가 "3번"으로 갱신되는지 `expect(page.getByText(/현재 대기: 3번/)).toBeVisible()` 확인, (5) `can_proceed=true` mock → `/checkout` 자동 이동, (6) `role="status"` 영역 "입장 순서가 되었습니다" 텍스트; `grep:"admission-guard"`: 쿠키 없이 `/checkout` GET → `/waiting-room?returnTo=/checkout` 리디렉션, 만료 토큰 쿠키 설정 후 `/checkout` 접근 → `/waiting-room` 리디렉션

**Checkpoint**: US1 완료 — 대기 화면 기본 흐름 E2E 통과, 토큰 가드 동작

---

## Phase 4: User Story 2 — 새로고침 순번 유지 (Priority: P1)

**Goal**: 대기 화면에서 브라우저를 새로고침해도 같은 순번으로 복원된다.

**Independent Test**: `npm run test:e2e -- --grep "queue-refresh"` 통과

- [X] T016 [US2] Add queue-refresh E2E scenario to `e2e/waiting-room.spec.ts` — `grep:"queue-refresh"`: 대기 화면 진입 → position=5 표시 → `page.reload()` → 동일 position(5 이하) 표시 확인, `sessionStorage.getItem('queue_token')` 값이 새로고침 전후 동일, 새 탭에서 `/waiting-room` 접근 → 새 token 발급(이전 탭과 다른 token)

**Checkpoint**: US2 완료 — 새로고침 후 순번 유지 E2E 통과

---

## Phase 5: User Story 3 — 재시도 분산 검증 (Priority: P2)

**Goal**: k6 부하 테스트에서 100 VU 동시 오류 후 재시도 시점이 흩어짐을 측정 가능한 형태로 기록한다.

**Independent Test**: `k6 run scripts/load-test-queue.js` 실행 → `docs/measurements/005-waiting-room-raw.json` 생성

- [X] T017 [P] [US3] Create k6 load test script `scripts/load-test-queue.js` — 100 VU; 각 VU: `POST http://localhost:3000/api/queue` → 토큰 획득 → `GET http://localhost:3000/api/queue/${token}` 반복(nextPollAfterMs 기반 sleep); 타임스탬프 기록으로 1초 단위 RPS 집계; `--out json=docs/measurements/005-waiting-room-raw.json`; 로컬만 사용(localhost:3000만), Vercel 주소 사용 금지 주석 명시
- [X] T018 [P] [US3] Create measurement output template `docs/measurements/005-waiting-room.md` — SC-001 성공 기준(peak_rps_pct_of_vus < 0.50) 명시, 3회 측정 기록표(peak_rps, pct_of_vus, 성공 여부), 중앙값 셀, Checkpoint B 측정 후 채울 TODO 표시

**Checkpoint**: US3 준비 완료 — Checkpoint B에서 사용자가 직접 k6 실행 후 결과 기록

---

## Phase 6: User Story 4 — 접근성 (Priority: P2)

**Goal**: axe 위반 0건, 360px 가로 스크롤 없음, 스크린리더에 의미 있는 변화만 안내.

**Independent Test**: `npm run test:e2e -- --grep "accessibility"` 통과

- [X] T019 [US4] Add accessibility E2E tests to `e2e/waiting-room.spec.ts` — `grep:"accessibility"`: `viewport: {width: 360, height: 640}`으로 `/waiting-room` 접근; `page.evaluate(() => document.documentElement.scrollWidth)` ≤ 360 확인; `@axe-core/playwright`의 `checkA11y()` 실행 → 위반 0건(critical·serious·moderate·minor 모두)
- [X] T020 [US4] Review and verify aria-live behavior in `src/components/waiting-room/QueuePosition.tsx` — 폴링마다 무조건 읽히지 않도록: position이 실제로 변경될 때만 aria-live 텍스트 갱신(React state diff 활용); `role="status"` can_proceed 알림 영역은 QueuePosition과 별도 div로 분리 확인; `aria-atomic="true"` 적용으로 부분 읽힘 방지

**Checkpoint**: US4 완료 — 접근성 E2E 통과

---

## Phase 7: Polish & 마무리

**Purpose**: 타입 안전성·보안 최종 확인

- [X] T021 [P] TypeScript strict compliance check — `src/types/queue.ts`, `src/lib/queue/*.ts`, `src/app/api/queue/**/*.ts`, `src/components/waiting-room/*.tsx`, `src/middleware.ts`에서 `any` 없음·`@ts-ignore` 없음·`@ts-expect-error` 없음 확인; `npx tsc --noEmit` 오류 없음
- [X] T022 [P] Security audit — `src/middleware.ts`·`src/app/api/queue/**/*.ts`에서 `SUPABASE_SERVICE_ROLE_KEY`가 `process.env.SUPABASE_SERVICE_ROLE_KEY`로만 참조(NEXT_PUBLIC_ 없음); 클라이언트 컴포넌트(`use client`)에서 service role key 접근 없음 확인

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 즉시 시작 가능
- **Foundational (Phase 2)**: Setup 완료 후 → 모든 US 구현 차단
- **US1 (Phase 3)**: Phase 1 + Phase 2 완료 후 — MVP의 핵심
- **US2 (Phase 4)**: Phase 3 완료 후 (WaitingRoomClient 필요)
- **US3 (Phase 5)**: Phase 3 완료 후 (API 엔드포인트 필요)
- **US4 (Phase 6)**: Phase 3 완료 후 (UI 컴포넌트 필요)
- **Polish (Phase 7)**: 모든 US 완료 후

### User Story Dependencies

- **US1 (P1)**: Phase 2 완료 후 시작 — 다른 스토리 의존 없음
- **US2 (P1)**: US1 완료 후 (WaitingRoomClient E2E 환경 필요)
- **US3 (P2)**: US1 완료 후 (API 필요)
- **US4 (P2)**: US1 완료 후 (QueuePosition 컴포넌트 필요)

### Within US1 (Phase 3)

- T005–T006 (unit test 골격): T002–T003 완료 후 [P]
- T007 (POST API): T004 완료 후
- T008 (POST test): T007 완료 후
- T009 (GET API): T007 완료 후 (service layer 공유)
- T010 (GET test): T009 완료 후
- T011 (middleware): T004 완료 후 [T007·T009 완료 후 E2E 테스트 가능]
- T012 (QueuePosition): T001 완료 후 [P]
- T013 (WaitingRoomClient): T001–T003, T012 완료 후
- T014 (page): T013 완료 후
- T015 (E2E): T007–T014 완료 후

---

## Parallel Example: US1 Unit Tests

```bash
# Phase 3 Unit Test 작업 병렬 실행:
Task: "Write unit tests in src/lib/queue/backoff.test.ts"    # T005
Task: "Write unit tests in src/lib/queue/polling.test.ts"    # T006

# Phase 3 UI 컴포넌트 (API 완료 후):
Task: "Create QueuePosition component"                        # T012
Task: "Implement POST /api/queue"                             # T007 (별도 파일)
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Phase 1: Setup (T001–T003)
2. Phase 2: Foundational (T004) ← 차단 해제
3. Phase 3: US1 (T005–T015)
4. **STOP & VALIDATE**: `npm run test:e2e -- --grep "waiting-room|admission-guard"` 통과 확인
5. 여기까지면 대기 화면 핵심 기능 완성

### Incremental Delivery

1. Setup + Foundational → DB 준비
2. US1 → 대기 화면 + API + 미들웨어 (MVP)
3. US2 → 새로고침 순번 유지 E2E 검증
4. US3 → k6 부하 테스트 준비 (Checkpoint B)
5. US4 → 접근성 완성
6. Polish → 최종 타입·보안 확인

---

## Notes

- [P] 태스크 = 다른 파일, 의존 없음 (병렬 가능)
- [Story] 레이블은 각 태스크가 어느 사용자 스토리에 기여하는지 추적
- Deduplication window = 5초 (`last_polled_at + 5000ms`)
- AdmissionToken TTL = 300초 (`Max-Age=300`)
- 부하 테스트는 반드시 로컬(`http://localhost:3000`)에서만. Vercel 주소·원격 Supabase 절대 금지
- `any`·`@ts-ignore`·`eslint-disable` 사용 금지 (autopilot 금지 꼼수)
- 각 태스크 완료 후 커밋: `[S5] T0xx <한국어 요약>` 형식
