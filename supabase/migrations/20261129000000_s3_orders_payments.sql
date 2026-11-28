-- S3: 장바구니 · 주문서 · 안전한 결제
-- orders, order_items, payment_attempts + create_payment_attempt RPC

-- -------------------------
-- orders 테이블
-- -------------------------
CREATE TABLE orders (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number     TEXT        UNIQUE NOT NULL,
  -- 형식: 'ORD-YYYYMMDD-XXXX' (예: ORD-20261129-A3K9)

  guest_name       TEXT        NOT NULL,
  guest_phone      TEXT        NOT NULL,
  guest_address    TEXT        NOT NULL,

  total_amount     INTEGER     NOT NULL CHECK (total_amount > 0),  -- KRW
  source           TEXT        NOT NULL DEFAULT 'cart'
                               CHECK (source IN ('cart', 'direct')),

  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_orders_order_number ON orders (order_number);

-- -------------------------
-- order_items 테이블
-- -------------------------
CREATE TABLE order_items (
  id                UUID     PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          UUID     NOT NULL REFERENCES orders(id) ON DELETE CASCADE,

  product_id        UUID     NOT NULL REFERENCES products(id),
  product_name      TEXT     NOT NULL,   -- 주문 시 스냅샷
  product_price     INTEGER  NOT NULL,   -- 단가 스냅샷 (KRW)

  selected_options  JSONB    NOT NULL DEFAULT '{}',
  -- 예: {"색상": "레드", "사이즈": "M"}

  quantity          INTEGER  NOT NULL CHECK (quantity > 0),
  subtotal          INTEGER  NOT NULL   -- product_price * quantity
);

CREATE INDEX idx_order_items_order_id ON order_items (order_id);

-- -------------------------
-- payment_attempts 테이블
-- -------------------------
CREATE TABLE payment_attempts (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          UUID        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,

  idempotency_key   TEXT        UNIQUE NOT NULL,
  -- 클라이언트가 Toss SDK에 orderId로 전달하는 UUID
  -- Toss 쪽에서도 이 값이 중복 처리 방지 키로 작동

  payment_key       TEXT,
  -- Toss 결제 성공 후 받는 paymentKey (결제 고유 식별자)
  -- confirmed 이후에만 채워짐

  status            TEXT        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'confirmed', 'failed', 'unknown')),

  failure_code      TEXT,       -- Toss 실패 코드 (예: 'EXCEED_MAX_CARD_INSTALLMENT_PLAN')
  failure_reason    TEXT,       -- 사용자에게 보여줄 실패 메시지

  amount            INTEGER     NOT NULL CHECK (amount > 0),  -- KRW
  pg_response       JSONB,      -- Toss API raw response (디버깅용)

  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payment_attempts_order_id ON payment_attempts (order_id);
CREATE INDEX idx_payment_attempts_idempotency_key ON payment_attempts (idempotency_key);
-- 활성 시도 중복 방지용 부분 인덱스 (create_payment_attempt RPC와 함께 작동)
CREATE INDEX idx_payment_attempts_active ON payment_attempts (order_id)
  WHERE status IN ('pending', 'unknown', 'confirmed');

-- -------------------------
-- 주문 번호 생성 함수
-- 형식: ORD-YYYYMMDD-XXXX (4자리 대문자 영숫자)
-- -------------------------
CREATE OR REPLACE FUNCTION generate_order_number()
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_date     TEXT;
  v_suffix   TEXT;
  v_number   TEXT;
  v_attempt  INTEGER := 0;
BEGIN
  v_date := to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYYMMDD');
  LOOP
    v_suffix := upper(substring(md5(random()::text || clock_timestamp()::text) for 4));
    v_number := 'ORD-' || v_date || '-' || v_suffix;
    -- 중복 없으면 반환
    IF NOT EXISTS (SELECT 1 FROM orders WHERE order_number = v_number) THEN
      RETURN v_number;
    END IF;
    v_attempt := v_attempt + 1;
    IF v_attempt >= 5 THEN
      RAISE EXCEPTION 'Could not generate unique order number after 5 attempts';
    END IF;
  END LOOP;
END;
$$;

-- -------------------------
-- create_payment_attempt 함수
-- orders 행을 SELECT FOR UPDATE로 잠금 → 활성 시도 체크 → INSERT 또는 'ATTEMPT_IN_PROGRESS' 반환
-- -------------------------
CREATE OR REPLACE FUNCTION create_payment_attempt(
  p_order_id       UUID,
  p_idempotency_key TEXT,
  p_amount          INTEGER
)
RETURNS TEXT  -- 'OK' 또는 'ATTEMPT_IN_PROGRESS'
LANGUAGE plpgsql
AS $$
DECLARE
  v_active_count INTEGER;
BEGIN
  -- orders 행 잠금 (동시 요청 직렬화)
  PERFORM id FROM orders WHERE id = p_order_id FOR UPDATE;

  -- 활성 시도(pending, unknown, confirmed) 존재 여부 확인
  SELECT COUNT(*) INTO v_active_count
  FROM payment_attempts
  WHERE order_id = p_order_id
    AND status IN ('pending', 'unknown', 'confirmed');

  IF v_active_count > 0 THEN
    RETURN 'ATTEMPT_IN_PROGRESS';
  END IF;

  -- 새 시도 삽입
  INSERT INTO payment_attempts (order_id, idempotency_key, amount)
  VALUES (p_order_id, p_idempotency_key, p_amount);

  RETURN 'OK';
END;
$$;

-- -------------------------
-- updated_at 자동 갱신 트리거
-- -------------------------
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER orders_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER payment_attempts_updated_at
  BEFORE UPDATE ON payment_attempts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
