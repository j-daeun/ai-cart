-- S5: 혼잡 시 대기 화면 — queue_tokens 테이블 생성 + products 타임세일 필드 추가

-- ---------------------------------------------------------------------------
-- queue_tokens: 대기열 토큰 상태 관리
-- ---------------------------------------------------------------------------
CREATE TABLE queue_tokens (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  token                TEXT        NOT NULL UNIQUE,     -- 클라이언트 sessionStorage의 QueueToken
  position             INTEGER     NOT NULL CHECK (position >= 0),
  estimated_wait_secs  INTEGER     NOT NULL DEFAULT 0 CHECK (estimated_wait_secs >= 0),
  can_proceed          BOOLEAN     NOT NULL DEFAULT false,
  admission_token      TEXT        UNIQUE,              -- can_proceed=true 시 발급
  admission_expires_at TIMESTAMPTZ,                     -- admission_token 만료 시각 (now() + 300s)
  last_polled_at       TIMESTAMPTZ,                     -- deduplication window(5s) 기준
  cached_response      JSONB,                           -- last_polled_at + 5s 이내 재조회 시 반환
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at           TIMESTAMPTZ NOT NULL             -- QueueToken 자체 TTL (발급 시 now() + 1h)
);

-- RLS 활성화: 외부 직접 SELECT 차단 (API route가 service role key로만 접근)
ALTER TABLE queue_tokens ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- products: 타임세일 필드 추가
-- ---------------------------------------------------------------------------
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS is_flash_sale       BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS flash_sale_starts_at TIMESTAMPTZ;
