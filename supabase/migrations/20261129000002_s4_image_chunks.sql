-- S4: 긴 상세 이미지 분할 조각 테이블
-- image_chunks: 분할된 조각 메타데이터. storage_path + public_url 저장.
-- products.active_upload_id: 현재 활성 조각 세트 포인터 (NULL = 조각 없음)

CREATE TABLE image_chunks (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid        NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  upload_id       text        NOT NULL,
  -- 재시도 시 동일 upload_id 사용 → UNIQUE 제약으로 중복 조각 방지 (FR-025)
  sequence        int         NOT NULL CHECK (sequence >= 0),
  -- 0-based 순서 (0, 1, 2, …)
  width           int         NOT NULL CHECK (width > 0),
  height          int         NOT NULL CHECK (height > 0),
  -- 사전 저장 치수: 화면에서 로딩 전 공간 확보에 사용 (FR-004, K5)
  storage_path    text        NOT NULL,
  -- 예: "detail-chunks/{product_id}/{upload_id}/{sequence}.webp"
  public_url      text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, upload_id, sequence)
);

CREATE INDEX idx_image_chunks_product_id ON image_chunks (product_id);
CREATE INDEX idx_image_chunks_upload_id  ON image_chunks (upload_id);

-- RLS
ALTER TABLE image_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read" ON image_chunks FOR SELECT USING (true);
-- 쓰기: service role이 RLS를 우회 (API 라우트·시드 스크립트 전용)

-- products 테이블에 active_upload_id 컬럼 추가
ALTER TABLE products
  ADD COLUMN active_upload_id text;
-- NULL: 조각 없음 (상세 이미지 미변환 또는 없음)
-- 값: 현재 표시 중인 조각 세트의 upload_id

CREATE INDEX idx_products_active_upload_id
  ON products (active_upload_id)
  WHERE active_upload_id IS NOT NULL;
