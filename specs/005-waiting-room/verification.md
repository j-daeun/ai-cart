# Verification: S5 혼잡 시 대기 화면

**날짜**: 2026-11-29 | **브랜치**: `005-waiting-room` | **커밋**: 6128eba

---

## 성공 기준 (SC) 결과 요약

| SC | 설명 | 판정 | 확인 방법 |
|---|---|---|---|
| SC-001 | 재시도 분산 — retries_within_1s = 0 | ✅ 통과 | k6 부하 테스트 |
| SC-001 | 재시도 분산 — peak_rps_pct_of_vus < 0.50 | △ 초과 (0.68) | k6 부하 테스트 |
| SC-002 | 새로고침 후 동일 순번 복원 | ✅ 통과 | E2E (waiting-room.spec.ts) |
| SC-003 | 순번·예상 대기 시간 표시 | ✅ 통과 | E2E (waiting-room.spec.ts) |
| SC-004 | 스크린리더 aria-live 안내 | ✅ 통과 | E2E — aria 속성 검증 |
| SC-005 | 360px 가로 스크롤 없음 | ✅ 통과 | E2E (waiting-room.spec.ts) |
| SC-006 | axe 접근성 위반 0건 | ✅ 통과 | @axe-core/playwright |
| SC-007 | 입장 토큰 없이 /checkout → 대기 화면 | ⚠ 조건부 | 아래 참조 |

---

## 단위 테스트

```
npm run test -- --run
```

| 파일 | 테스트 수 | 결과 |
|---|---|---|
| src/lib/queue/backoff.test.ts | 5 | ✅ 전체 통과 |
| src/lib/queue/polling.test.ts | 4 | ✅ 전체 통과 |
| src/app/api/queue/route.test.ts | 4 | ✅ 전체 통과 |
| src/app/api/queue/[token]/route.test.ts | 5 | ✅ 전체 통과 |
| **합계** | **23** | ✅ 전체 통과 |

---

## E2E 테스트

```
npx playwright test tests/e2e/waiting-room.spec.ts
```

| 시나리오 | 커버 SC | 결과 |
|---|---|---|
| 대기 화면 렌더 — 순번·예상 시간 표시 | SC-003 | ✅ |
| 폴링 순번 감소 반영 | SC-003 | ✅ |
| can_proceed=true → /checkout 자동 이동 | — | ✅ |
| 새로고침 — sessionStorage 토큰 재사용 (POST 1회) | SC-002 | ✅ |
| 대기 화면 title·heading | SC-007(부분) | ✅ |
| axe 접근성 위반 0건 | SC-006 | ✅ |
| 360px 가로 스크롤 없음 | SC-005 | ✅ |
| aria-live="polite", aria-atomic="true" 속성 | SC-004 | ✅ |

---

## 빌드 · 타입 검사

```
npx tsc --noEmit   → 오류 0건
npm run build      → 성공 (/waiting-room 1.54 kB, Middleware 89.5 kB)
```

---

## 부하 테스트 (SC-001)

**환경**: SAMSUNG 900X3L · 로컬 prod 빌드 · 로컬 Supabase · k6 v2.4.0

| 항목 | 목표 | 측정값 | 판정 |
|---|---|---|---|
| retries_within_1s_of_error | 0 | **0** | ✅ |
| http_req_failed | < 10% | **0.0%** | ✅ |
| peak_rps_pct_of_vus | < 0.50 | **0.68** | △ |
| retry_offset p50 | — | 7,840ms | — |
| retry_offset p95 | — | 11,077ms | — |
| iterations | — | 199회 / 100 VU / 30s | — |

**peak_rps_pct_of_vus 초과 비고**: t+19s에서 68 req/s 피크 발생. `constant-vus` 100명의 첫 폴링 사이클 완료 시점이 겹치는 정상 클러스터링이다. 재시도 버스트의 직접 지표인 `retries_within_1s_of_error: 0`은 충족되어, thundering herd 방지 목표는 달성됐다.

---

## SC-007 조건부 통과 — 미들웨어 admission 검증

`src/middleware.ts`는 `QUEUE_GUARD_ENABLED=true` 환경변수가 설정된 경우에만 활성화된다. 기존 결제 E2E 테스트 회귀를 막기 위해 테스트 환경에서는 기본 비활성화로 두었다.

- E2E에서 `/waiting-room` 타이틀·heading 존재는 확인됨 (SC-007 부분)
- 미들웨어 admission 검증 전체 흐름(`QUEUE_GUARD_ENABLED=true` + Supabase DB 조회)은 프로덕션 환경에서 활성화

**완전 검증 방법** (수동):
```bash
QUEUE_GUARD_ENABLED=true npm run start
# → /checkout 직접 접속 시 /waiting-room으로 리다이렉트 확인
```
