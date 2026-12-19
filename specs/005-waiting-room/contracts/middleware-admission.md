# Contract: Checkout 접근 제어 (Admission Token Middleware)

**File**: `src/middleware.ts`
**Date**: 2026-11-29

---

## 적용 경로

```
matcher: ['/checkout', '/checkout/:path*']
```

## 처리 흐름

```
Request to /checkout
    │
    ▼
admission_token 쿠키 존재?
    │
   NO ──────────────────────────────────────────► redirect /waiting-room?returnTo=<url>
    │
   YES
    │
    ▼
DB 조회: queue_tokens WHERE admission_token=? AND admission_expires_at > now()
    │
 NOT FOUND / EXPIRED ───────────────────────────► redirect /waiting-room?returnTo=<url>
    │
 FOUND
    │
    ▼
NextResponse.next() — 요청 통과
```

## returnTo 파라미터

리디렉션 URL에 원래 요청 URL을 `returnTo` 쿼리 파라미터로 포함한다.

```
/waiting-room?returnTo=%2Fcheckout%3Fsource%3Ddirect%26productId%3D...
```

대기 화면이 `can_proceed: true`를 받으면 `returnTo` URL로 이동한다.

## 미들웨어에서 DB 접근

서비스 역할 키(SUPABASE_SERVICE_ROLE_KEY)로 Supabase에 직접 조회.
Edge Runtime과 호환하기 위해 `@supabase/supabase-js`의 `createClient`를 직접 사용.
(Edge Runtime에서는 `next/headers` cookies API를 쓸 수 없으므로 `request.cookies`로 접근)

## 환경 변수

| 변수 | 용도 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase URL (미들웨어에서 접근 가능) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase 서비스 키 (서버 전용, 절대 클라이언트 노출 금지) |
