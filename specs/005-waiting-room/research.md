# Research: S5 혼잡 시 대기 화면

**Date**: 2026-11-29 | **Branch**: `005-waiting-room`

## 1. K7 선정안 적용 — 재시도 분산

### 결정
서버가 돌려주는 `next_poll_after_ms` 값을 기본 폴링 간격으로 삼고, 클라이언트가 여기에 무작위 지연(jitter ±25%)을 더해 다음 조회 시점을 결정한다.
서버 오류(응답 없음, 5xx) 시에는 클라이언트 측 지수 백오프(initial 2 s, ×2, max 30 s) + 무작위 지연(±20%)을 사용한다.
`Retry-After` 헤더와 `next_poll_after_ms`가 함께 있으면 더 큰 값을 선택한다.

### 근거
설계서 K7 선정안: "점점 늘어나는 간격(지수 백오프) + 무작위 지연 + 서버가 지정한 대기 시간 존중"
서버가 간격을 직접 제어하면(next_poll_after_ms), 클라이언트 쪽에 고정 임계값이 없어도 된다. 서버가 부하에 맞게 간격을 늘리면 모든 클라이언트가 자동으로 따른다.

### 기각된 대안 (ADR 초안)
| 대안 | 기각 이유 |
|---|---|
| 오류 화면만 표시 + 즉시 재시도 | 모든 클라이언트가 같은 순간에 재시도해 thundering herd 발생 |
| 고정 간격 폴링 | 서버가 간격을 조절할 수 없어 복구 순간에 여전히 집중됨 |
| WebSocket/SSE | 연결 유지 비용이 폴링보다 큼. 최소 API 원칙 위반. 헤드리스 E2E 테스트 복잡도 증가 |

---

## 2. AdmissionToken 설계

### 결정
- **TTL: 5분 (300초)**
- 서버가 `can_proceed: true` 응답 시 `Set-Cookie: admission_token=<uuid>; HttpOnly; SameSite=Strict; Path=/checkout; Max-Age=300` 형태로 함께 전달
- 쿠키는 서버(Next.js middleware)에서 읽어 DB에서 유효성 검증
- `/checkout` 접근 시 유효한 admission_token 쿠키가 없으면 `/waiting-room?returnTo=<checkout-url>`로 리디렉션

### TTL 선정 근거
- 자동 이동(FR-016)이 즉시 발생하므로 짧아도 무방
- 단, 사용자가 화면을 보고 있지 않을 경우(절전 모드 등) 여유 필요
- 5분은 "폴백 버튼을 눌러 직접 이동하는 경우"에도 충분

### 기각된 대안
| 대안 | 기각 이유 |
|---|---|
| URL 파라미터로 전달 | 토큰이 브라우저 히스토리·로그에 노출, 북마크 시 재사용 위험 |
| Authorization 헤더 | 페이지 내비게이션(브라우저 navigate) 시 커스텀 헤더 전송 불가 |
| sessionStorage에 저장 | middleware에서 읽을 수 없음 (서버 사이드 불가) |
| Signed JWT (서버 비밀키) | 단순 UUID + DB 조회보다 복잡. 포트폴리오 범위에서 불필요 |

---

## 3. QueueToken 저장 및 Deduplication

### 결정
- **deduplication window: 5초 (5000ms)**
- `queue_tokens` 테이블에 `last_polled_at`, `cached_response JSONB` 컬럼
- 같은 토큰으로 5초 이내 재조회 시 `cached_response`를 그대로 반환
- QueueToken은 클라이언트 `sessionStorage`에 저장 (새로고침 유지, 새 탭 불가)

### 근거
5초는 "사용자가 연타할 수 있는 최소 간격"과 "자연스러운 폴링 간격(5000ms)"이 겹치는 구간. 같은 창에서 새로고침+폴링이 동시에 도달해도 중복 처리가 없다.

---

## 4. 대기 화면과 Checkout 흐름 연결

### 결정
- Next.js **middleware** (`src/middleware.ts`)가 `/checkout` 요청을 가로채 admission_token 쿠키를 검증
- 없거나 만료: `/waiting-room?returnTo=<original-url>` 리디렉션
- 대기 화면은 항상 admission token을 발급하므로 "항상 waiting room 경유" 패턴
- 비혼잡 상태에서는 `can_proceed: true` 를 즉시 반환해 waiting room 화면이 거의 보이지 않고 빠르게 통과

### 근거
- 미들웨어가 edge에서 가로채 페이지 렌더 전에 리디렉션 가능 (서버 컴포넌트 내 체크보다 효율적)
- FR-017 (서버에서 admission token 확인)을 미들웨어 한 곳에서 일관 처리
- SC-007 (토큰 없이/만료 접근 → 대기 화면) E2E 테스트가 명확

---

## 5. 대기열 API 최소 설계

### 결정
두 엔드포인트만 구현:
- `POST /api/queue` → QueueToken 발급
- `GET /api/queue/[token]` → QueuePosition 조회 (`can_proceed`, `next_poll_after_ms`, 필요 시 `admission_token` 포함)

서버 쪽 대기열 순서 알고리즘(공정성 등)은 범위 밖. 시연용으로 position을 시간 흐름에 따라 단순 감소시키는 방식을 사용.

### 근거
Constitution 원칙 III: "서버·인프라 작업은 기능이 성립하는 데 필요한 최소한만".
설계서 K7: "대기열은 순번을 발급·조회하는 최소 API로만 구현".

---

## 6. Flash Sale 상품 필드

### 결정
`products` 테이블에 두 컬럼 추가:
- `is_flash_sale BOOLEAN NOT NULL DEFAULT false`
- `flash_sale_starts_at TIMESTAMPTZ NULL`

시드 스크립트는 변경하지 않음 (기존 100,000개 상품은 `is_flash_sale = false` 기본값).
별도 타임세일 UI·로직 없음.

---

## 7. 부하 테스트 도구

### 결정
**k6** (오픈소스, JavaScript API, 로컬 설치형)

### 근거
- Node.js 프로젝트에서 `.js` 스크립트로 직접 작성 가능
- VU(가상 사용자) 기반 부하 모델이 "100명 동시 오류" 시나리오에 적합
- JSON 결과 출력으로 `docs/measurements/005-waiting-room.json` 직접 생성 가능
- Vercel/Supabase 원격에 접속하지 않고 `http://localhost:3000`만 사용

### 기각된 대안
- Artillery: YAML 설정 기반, 출력 포맷 가공이 번거로움
- autocannon: HTTP 엔드포인트 단순 처리에는 좋으나 복잡한 시나리오(쿠키, 개별 토큰) 불편

---

## Plan에서 확정한 값 (spec에서 "plan에서 정한다"고 위임된 항목)

| 항목 | 값 |
|---|---|
| AdmissionToken TTL | 300초 (5분) |
| Deduplication window | 5000ms (5초) |
| 기본 `next_poll_after_ms` | 5000ms |
| 오류 시 초기 백오프 | 2000ms |
| 백오프 증가 배율 | 2× |
| 백오프 최대값 | 30000ms |
| Jitter 범위 (`next_poll_after_ms` 기반) | ±25% |
| Jitter 범위 (백오프 기반) | ±20% |
| Admission cookie: Path | `/checkout` |
| Admission cookie: SameSite | Strict |
| Admission cookie: HttpOnly | true |
