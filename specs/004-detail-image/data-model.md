# Data Model: 긴 상세 이미지 분할 업로드·표시 (S4)

**Date**: 2026-11-29 | **Branch**: `004-detail-image`

---

## 1. 신규 테이블: `image_chunks`

```sql
-- supabase/migrations/20261129000002_s4_image_chunks.sql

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
```

### 주요 제약

| 제약 | 이유 |
|------|------|
| `UNIQUE (product_id, upload_id, sequence)` | 재시도 시 upsert로 중복 조각 방지 (FR-025) |
| `ON DELETE CASCADE` | 상품 삭제 시 조각도 함께 삭제 |
| `CHECK (sequence >= 0)` | 0-based 인덱스 보장 |
| `CHECK (width > 0), CHECK (height > 0)` | 치수 유효성 보장 |

---

## 2. 기존 테이블 변경: `products`

```sql
ALTER TABLE products
  ADD COLUMN active_upload_id text;
-- NULL: 조각 없음 (상세 이미지 미변환 또는 없음)
-- 값: 현재 표시 중인 조각 세트의 upload_id

CREATE INDEX idx_products_active_upload_id
  ON products (active_upload_id)
  WHERE active_upload_id IS NOT NULL;
```

### 원자적 교체 흐름

```
1. 새 조각 모두 Storage 저장
2. image_chunks upsert (ON CONFLICT DO UPDATE)
3. UPDATE products SET active_upload_id = NEW_UPLOAD_ID WHERE id = product_id  ← 커밋
4. DELETE image_chunks WHERE product_id = X AND upload_id != NEW_UPLOAD_ID
5. Storage.remove(구 조각 경로들)  [best-effort]
```

3번 이전에 실패하면 `active_upload_id`가 바뀌지 않으므로 기존 이미지 계속 표시 (FR-024).

---

## 3. 기존 테이블 변경 없음: `images`

`images` 테이블은 그대로 유지한다. `products.detail_image_id`도 그대로 유지한다.
- 원본 이미지(시드: `details/detail-{00-14}.jpg`)는 여전히 `images` 테이블에 존재
- 상세 화면 표시는 `active_upload_id` → `image_chunks` 경로를 우선 사용
- `active_upload_id IS NULL`이면 조각 없음 → 상세 이미지 영역 미표시 (FR-007)

---

## 4. TypeScript 타입 변경 (`src/types/product.ts`)

### 신규 타입

```typescript
/** S4: 긴 상세 이미지 분할 조각 한 개 */
export type DetailImageChunk = {
  sequence: number;  // 0-based 순서
  width: number;     // 픽셀 (사전 저장, CLS 방지용)
  height: number;    // 픽셀 (사전 저장, CLS 방지용)
  url: string;       // public_url
};
```

### 수정 타입 (`ProductDetail`)

```typescript
export type ProductDetail = {
  id: string;
  name: string;
  price: number;
  thumbnailUrl: string;
  detailChunks: DetailImageChunk[];  // 빈 배열 = 조각 없음 (FR-007)
  // detailImageUrl 제거: 표시 로직은 detailChunks만 사용
  optionGroups: OptionGroup[];
  stocks: StockEntry[];
};
```

`detailImageUrl`은 타입에서 제거한다. `products.detail_image_id`는 DB에 남지만 상세 화면 표시에는 사용하지 않는다.

---

## 5. 쿼리 패턴 변경 (`src/lib/products/queries.ts`)

### 수정 전 (S2)

```typescript
detail: images!detail_image_id(public_url)
```

### 수정 후 (S4)

```typescript
// active_upload_id로 image_chunks 조회
const { data: product } = await supabase
  .from("products")
  .select(`
    id, name, price,
    thumbnail:images!thumbnail_image_id(public_url),
    option_groups(...),
    stocks(...)
  `)
  .eq("id", productId)
  .single();

// 조각 조회 (active_upload_id가 있을 때만)
let detailChunks: DetailImageChunk[] = [];
if (product.active_upload_id) {
  const { data: chunks } = await supabase
    .from("image_chunks")
    .select("sequence, width, height, public_url")
    .eq("product_id", productId)
    .eq("upload_id", product.active_upload_id)
    .order("sequence", { ascending: true });

  detailChunks = (chunks ?? []).map(c => ({
    sequence: c.sequence,
    width: c.width,
    height: c.height,
    url: c.public_url,
  }));
}
```

---

## 6. Storage 경로 규칙

| 종류 | 경로 패턴 | 예시 |
|------|-----------|------|
| 업로드 원본 (임시) | `detail-originals/{productId}/{uploadId}` | `detail-originals/abc-123/uid-456` |
| 분할 조각 (영구) | `detail-chunks/{productId}/{uploadId}/{sequence}.webp` | `detail-chunks/abc-123/uid-456/0.webp` |
| 기존 시드 상세 (유지) | `details/detail-{00-14}.jpg` | `details/detail-00.jpg` |

---

## 7. 엔티티 관계 요약

```
products
  ├── thumbnail_image_id → images (기존, 대표 이미지)
  ├── detail_image_id    → images (기존, 원본 상세 이미지 — S4에서 표시에 미사용)
  └── active_upload_id   → image_chunks.upload_id (신규, 활성 조각 세트 포인터)

image_chunks
  └── product_id         → products (ON DELETE CASCADE)
```

---

## 8. 업로드 화면 상태 모델

셀러 업로드 화면(`UploadForm.tsx`)은 클라이언트 상태로 관리:

```typescript
type UploadStatus =
  | 'idle'              // 파일 선택 전
  | 'validating'        // 클라이언트 검증 중 (형식·크기·세로 길이)
  | 'file_error'        // 파일 문제 — "다른 파일 선택"만 제공
  | 'requesting_url'    // 서명된 URL 발급 중
  | 'uploading'         // Supabase Storage 직접 업로드 중
  | 'transfer_error'    // 전송 실패 — "다시 올리기" 제공
  | 'processing'        // 분할·변환 처리 중
  | 'processing_error'  // 처리 실패 — "다시 처리" 제공
  | 'done';             // 완료

type UploadState = {
  status: UploadStatus;
  uploadId: string | null;    // 재시도용 (전송·처리 실패 시 유지)
  file: File | null;          // 재시도용 (전송 실패 시 유지; 새로고침 시 null)
  errorMessage: string | null;
  errorCode: string | null;   // 'file_problem' | 'processing_error' | 'height_exceeded' | …
};
```
