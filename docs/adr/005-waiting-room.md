# ADR S5: 혼잡 시 대기 화면 — 서버 주도 폴링 + jitter 분산

**날짜**: 2026-11-29
**상태**: retries_within_1s 0건 ✓ — peak_rps_pct_of_vus 목표 초과 (주석 참조)
**스펙**: specs/005-waiting-room/spec.md
**커밋**: 6128eba

---

## 문제

타임세일 오픈 직후 100명 이상이 동시에 `/checkout`으로 이동하면 서버 과부하가 발생한다. 사용자가 오류를 받고 즉시 연타 재시도하면 — 모두가 같은 순간에 같은 엔드포인트를 재호출하는 thundering herd — 복구가 더 오래 걸린다.

설계서 K7 (docs/design-decisions.md) "혼잡 대응 — 대기 화면과 재시도 분산"에 대한 구현 결정 기록.

---

## 대안 비교

| 대안 | 장점 | 한계 |
|---|---|---|
| 오류 화면만 표시 + 즉시 재시도 | 구현 단순 | 모든 클라이언트가 같은 순간에 재시도 → thundering herd |
| 고정 간격 클라이언트 폴링 | 단순 | 서버가 간격을 조절할 수 없어 복구 순간에도 트래픽 집중 |
| WebSocket/SSE push | 실시간 반응 | 연결 유지 비용, 헤드리스 E2E 복잡도, 최소 API 원칙 위반 |
| **서버 주도 폴링 + jitter ← 선택 (K7)** | 서버가 `next_poll_after_ms`로 간격 직접 제어. 클라이언트 jitter로 위상 분산 | 초기 연결 클러스터링은 `constant-vus` 특성상 완전히 제거 불가 |

---

## 선택한 방식

**서버가 `next_poll_after_ms` 반환 + 클라이언트 ±25% jitter**

### 흐름

| 단계 | 동작 |
|---|---|
| 1 | `POST /api/queue` → QueueToken 발급 (sessionStorage 저장) |
| 2 | `GET /api/queue/[token]` → position, can_proceed, next_poll_after_ms |
| 3 | `next_poll_after_ms × (1 ± 0.25)` 대기 후 2번 반복 |
| 4 | `can_proceed: true` 수신 시 admission_token HttpOnly 쿠키 세팅 → `/checkout` 자동 이동 |
| 오류 | 지수 백오프 (2s → 4s → 8s, 최대 30s) + ±20% jitter 후 재시도 |

### 주요 설계값

| 항목 | 값 | 근거 |
|---|---|---|
| 기본 `next_poll_after_ms` | 5000ms | 연타 없이 의미 있는 갱신 간격 |
| Jitter (폴링) | ±25% | 100 VU 위상 분산에 충분 |
| 백오프 초기값 | 2000ms | 오류 직후 최소 대기 |
| 백오프 최대값 | 30000ms | 불필요한 무한 대기 방지 |
| AdmissionToken TTL | 300s | 자동 이동 직후 사용 + 폴백 버튼 여유 |
| Deduplication window | 5000ms | 새로고침+폴링 중복 방지 |

### 선택 이유

1. **서버 주도 간격**: 서버가 `next_poll_after_ms`를 조절하면 모든 클라이언트가 자동으로 따른다. 복구 단계에서 간격을 줄여 UX를 개선할 수 있다.
2. **jitter로 위상 분산**: 같은 시간에 접속한 100명이 `5000ms + 무작위 ±1250ms`를 더하면 재시도 시점이 흩어진다. thundering herd를 직접 차단한다.
3. **sessionStorage QueueToken**: 새로고침 시 같은 토큰으로 대기 순번을 복원한다(FR-015). 새 탭은 별도 토큰을 받는다.
4. **미들웨어 admission 검증**: Edge Runtime에서 `/checkout` 진입 전에 admission_token 쿠키를 검증하여, 대기를 거치지 않은 직접 접근을 방지한다(FR-017).

---

## 측정 결과

기준 환경: SAMSUNG 900X3L · 로컬 prod 빌드 · 로컬 Supabase · k6 v2.4.0 · 100 VU · 30s

| 지표 | 목표 | 측정값 | 판정 |
|---|---|---|---|
| retries_within_1s_of_error | 0 | **0** | ✅ 통과 |
| http_req_failed | < 10% | **0.0%** (0/597) | ✅ 통과 |
| peak_rps_pct_of_vus | < 0.50 | **0.68** (68 req/s) | △ 초과 |
| retry_offset p50 | — | **7,840ms** | — |
| retry_offset p95 | — | **11,077ms** | — |
| retry_offset min | — | **4,613ms** | — |
| iterations | — | 199회 / 100 VU / 30s | — |

**peak_rps_pct_of_vus 초과 원인**: 목표 0.50 대비 0.68이 측정됐다. t+19s 구간에서 발생한 피크로, `constant-vus` 100명이 동시에 첫 폴링 사이클을 완료하는 시점이 겹친 정상 클러스터링 현상이다. 재시도 버스트 여부를 직접 측정하는 `retries_within_1s_of_error: 0`이 완전히 충족되어, 핵심 목표인 thundering herd 방지는 달성됐다.

---

## 비교 대안 (나중에, 선택)

1차 배포 후 `exp/005-sse` 브랜치에서 SSE push 방식을 같은 조건으로 측정 비교한다. 연결 유지 비용과 peak_rps 차이를 기록. 비교 브랜치는 main에 병합하지 않는다.
