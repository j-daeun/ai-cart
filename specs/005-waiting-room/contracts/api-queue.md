# API Contract: 대기열 (Queue)

**Base Path**: `/api/queue`
**Auth**: 없음 (게스트 접근)
**Date**: 2026-11-29

---

## POST /api/queue — QueueToken 발급

### Request

```
POST /api/queue
Content-Type: application/json
```

Body: 없음 (빈 JSON `{}` 허용)

### Response 201

```json
{
  "token": "550e8400-e29b-41d4-a716-446655440000"
}
```

| 필드 | 타입 | 설명 |
|---|---|---|
| `token` | string (UUID) | QueueToken — 클라이언트가 sessionStorage에 저장 |

### Response 500

```json
{ "error": "INTERNAL_ERROR", "message": "대기열 토큰 발급에 실패했습니다." }
```

---

## GET /api/queue/[token] — QueuePosition 조회

### Request

```
GET /api/queue/{token}
```

| 파라미터 | 위치 | 타입 | 설명 |
|---|---|---|---|
| `token` | path | string (UUID) | POST로 발급받은 QueueToken |

### Response 200 — 대기 중 (can_proceed=false)

```json
{
  "position": 42,
  "estimatedWaitSecs": 126,
  "canProceed": false,
  "nextPollAfterMs": 5000
}
```

응답 헤더:
```
Retry-After: 5
```

| 필드 | 타입 | 설명 |
|---|---|---|
| `position` | integer ≥ 1 | 현재 대기 순번 |
| `estimatedWaitSecs` | integer ≥ 0 | 예상 대기 시간(초) |
| `canProceed` | false | 아직 대기 중 |
| `nextPollAfterMs` | integer | 다음 조회 권장 간격(ms). 클라이언트가 jitter 추가 후 사용 |

### Response 200 — 입장 가능 (can_proceed=true)

```json
{
  "position": 0,
  "estimatedWaitSecs": 0,
  "canProceed": true,
  "nextPollAfterMs": 0,
  "admissionToken": "7c9e6679-7425-40de-944b-e07fc1f90ae7"
}
```

응답 헤더 (admission_token 쿠키 발급):
```
Set-Cookie: admission_token=7c9e6679-7425-40de-944b-e07fc1f90ae7; HttpOnly; SameSite=Strict; Path=/checkout; Max-Age=300
```

| 필드 | 타입 | 설명 |
|---|---|---|
| `admissionToken` | string (UUID) | 쿠키로도 동시 전달. 클라이언트는 이 값을 직접 쓸 필요 없음 |

### Response 200 — Deduplication (5초 이내 재조회)

직전 응답과 동일한 JSON 반환. `Retry-After` 헤더로 남은 dedup window 반환.

```
Retry-After: 3
```

### Response 404 — 토큰 없음 또는 만료

```json
{ "error": "TOKEN_NOT_FOUND", "message": "대기 토큰을 찾을 수 없습니다. 다시 시도해 주세요." }
```

클라이언트는 이 응답을 받으면 새 토큰을 발급(`POST /api/queue`)한다.

### Response 429 — 서버 혼잡 (선택)

```json
{ "error": "TOO_MANY_REQUESTS", "message": "잠시 기다려 주세요." }
```

응답 헤더:
```
Retry-After: 10
```

---

## Middleware: /checkout 접근 제어

Next.js middleware (`src/middleware.ts`)는 `/checkout` 경로를 가로챈다.

### 허용 조건

요청에 유효한 `admission_token` 쿠키가 있고, DB에서 `admission_expires_at > now()`로 확인된 경우.

### 거부 (리디렉션)

```
302 → /waiting-room?returnTo=/checkout[?원래 쿼리파라미터]
```

admission_token 쿠키가 없거나, DB에서 만료/미존재인 경우.

---

## Jitter 계산 규칙 (클라이언트)

```
정상 폴링:
  delay = nextPollAfterMs × (1 + random(-0.25, 0.25))
  → 5000ms 기준: 3750ms ~ 6250ms

오류 폴링 (서버 오류, 네트워크 오류):
  backoff = min(initialBackoff × 2^(attempt), 30000)
  delay = backoff × (1 + random(-0.20, 0.20))
  initialBackoff = 2000ms

Retry-After 우선순위:
  if Retry-After header present:
    delay = max(Retry-After × 1000, nextPollAfterMs) + jitter
```
