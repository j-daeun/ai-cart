# Quickstart: S5 혼잡 시 대기 화면

**Date**: 2026-11-29

이 문서는 S5 구현이 완료된 후 E2E 검증을 실행하는 방법을 안내한다.
API 계약은 [contracts/api-queue.md](contracts/api-queue.md),
데이터 모델은 [data-model.md](data-model.md)를 참고한다.

---

## 사전 조건

```bash
# 로컬 Supabase 실행
npx supabase start

# 환경 변수 확인 (.env.test.local)
# NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
# SUPABASE_SERVICE_ROLE_KEY=<local service role key>
# NEXT_PUBLIC_PAYMENT_PROVIDER=fake

# DB 마이그레이션 적용
npx supabase db reset

# 개발 서버 실행
npm run dev:test
```

---

## 시나리오 1: 대기 화면 기본 흐름 (US-1)

**검증 목적**: 대기 화면에 순번·예상 시간이 표시되고, `can_proceed=true` 시 자동 이동하는지 확인.

```bash
npm run test:e2e -- --grep "waiting-room"
```

**예상 E2E 시나리오** (`e2e/waiting-room.spec.ts`):
1. `/checkout` 접근 → admission_token 없음 → `/waiting-room`으로 리디렉션
2. 대기 화면: 순번·예상 시간 텍스트 존재 확인
3. "새로고침해도 순번이 유지돼요" 문구 존재 확인
4. `can_proceed=true` mock 응답 주입 → 자동으로 `/checkout`으로 이동 확인
5. `role="status"` 영역에 "입장 순서가 되었습니다" 텍스트 확인

---

## 시나리오 2: 새로고침해도 순번 유지 (US-2, SC-002)

```bash
npm run test:e2e -- --grep "queue-refresh"
```

**예상 E2E 시나리오**:
1. 대기 화면 진입 → 토큰 발급 → position=5 표시
2. 브라우저 새로고침 (page.reload())
3. 같은 position=5 (또는 그 이하) 표시 확인
4. sessionStorage에 토큰이 보존됐는지 확인

---

## 시나리오 3: 입장 토큰 없이 주문서 직접 접근 (US-1, SC-007)

```bash
npm run test:e2e -- --grep "admission-guard"
```

**예상 E2E 시나리오**:
1. 쿠키 없이 `/checkout` 직접 GET
2. `/waiting-room?returnTo=/checkout` 으로 리디렉션 확인

---

## 시나리오 4: 만료된 입장 토큰 (SC-007)

**예상 E2E 시나리오**:
1. `admission_token` 쿠키에 만료된 토큰 값 설정
2. `/checkout` 접근
3. `/waiting-room` 리디렉션 확인

---

## 시나리오 5: 접근성 검사 (SC-004, SC-005, SC-006)

```bash
npm run test:e2e -- --grep "accessibility"
```

**예상 E2E 시나리오**:
1. 360px 뷰포트에서 `/waiting-room` 접근
2. 가로 스크롤바 없음 확인
3. axe-playwright로 axe 위반 0건 확인

---

## 시나리오 6: 재시도 분산 부하 테스트 (SC-001)

**사전 조건**: 로컬 프로덕션 빌드 + 로컬 Supabase만 사용

```bash
# 프로덕션 빌드
npm run build
npm run start

# 별도 터미널에서 k6 실행 (k6 사전 설치 필요)
k6 run scripts/load-test-queue.js --out json=docs/measurements/005-waiting-room-raw.json
```

**성공 기준**: peak_rps_pct_of_vus < 0.50 (VU 수의 50% 미만이 1초 이내 집중)

결과를 `docs/measurements/005-waiting-room.json`과 `.md`에 기록한다.

---

## 단위 테스트

```bash
npm run test -- queue
```

**예상 테스트 파일**:
- `src/lib/queue/backoff.test.ts` — exponential backoff + jitter 로직
- `src/lib/queue/polling.test.ts` — next_poll_after_ms + jitter 계산
- `src/app/api/queue/route.test.ts` — POST /api/queue 핸들러
- `src/app/api/queue/[token]/route.test.ts` — GET /api/queue/[token] 핸들러 (dedup 포함)

---

## 타입 검사 & 빌드

```bash
npx tsc --noEmit
npm run build
```

오류 없이 완료되면 구현 완료.
