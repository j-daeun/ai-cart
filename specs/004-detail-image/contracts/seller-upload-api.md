# API Contract: 셀러 상세 이미지 업로드 (S4)

**Date**: 2026-11-29 | **Branch**: `004-detail-image`

인증: 모든 요청에 `token` 필드 필수. 서버는 `process.env.SELLER_UPLOAD_TOKEN`과 비교.

---

## 엔드포인트 1: 서명된 업로드 URL 발급

```
POST /api/seller/products/{productId}/detail-image
```

### 목적

파일을 Supabase Storage에 직접 업로드하기 위한 서명된 URL을 발급한다.
Vercel 서버 함수 body 한도(4.5MB)를 우회하기 위해 파일은 이 URL로 직접 전송된다.

### 요청

```jsonc
{
  "token": "string",          // SELLER_UPLOAD_TOKEN 환경변수 값
  "contentType": "string",    // "image/jpeg" | "image/png" | "image/webp"
  "uploadId": "string"        // (선택) 재시도 시 기존 uploadId 전달 → 같은 경로로 새 URL 발급
}
```

### 성공 응답 `200 OK`

```jsonc
{
  "uploadId": "string",   // UUID (신규 발급 또는 전달받은 기존 값)
  "signedUrl": "string"   // Supabase Storage 서명된 업로드 URL (PUT으로 파일 전송)
}
```

### 오류 응답

| HTTP | 본문 `code` | 설명 |
|------|------------|------|
| 400 | `invalid_product_id` | productId가 UUID 형식이 아님 |
| 400 | `invalid_content_type` | 허용하지 않는 contentType |
| 403 | `unauthorized` | token 불일치 |
| 404 | `product_not_found` | productId 존재하지 않음 |
| 500 | `storage_error` | 서명된 URL 발급 실패 |

---

## 엔드포인트 2: 분할·변환 처리 실행

```
POST /api/seller/products/{productId}/detail-image/process
```

### 목적

Storage에 업로드된 원본 이미지를 읽어 조각으로 분할하고 WebP로 변환한다.
결과를 DB에 저장하고 `products.active_upload_id`를 원자적으로 갱신한다.

### 요청

```jsonc
{
  "token": "string",          // SELLER_UPLOAD_TOKEN 환경변수 값
  "uploadId": "string",       // 처리할 업로드 ID
  "contentType": "string"     // "image/jpeg" | "image/png" | "image/webp"
}
```

### 성공 응답 `200 OK`

```jsonc
{
  "chunks": [
    { "sequence": 0, "width": 800, "height": 1200 },
    { "sequence": 1, "width": 800, "height": 1200 },
    { "sequence": 2, "width": 800, "height": 600 }
  ]
}
```

### 오류 응답

| HTTP | 본문 `code` | 설명 | UI 행동 |
|------|------------|------|---------|
| 400 | `invalid_product_id` | productId UUID 형식 아님 | — |
| 400 | `missing_upload_id` | uploadId 누락 | — |
| 403 | `unauthorized` | token 불일치 | — |
| 404 | `product_not_found` | 상품 존재하지 않음 | — |
| 404 | `upload_not_found` | Storage에 원본 파일 없음 | — |
| 422 | `height_exceeded` | 세로 길이 > 15000px | "다른 파일 선택" |
| 422 | `file_problem` | 형식 미지원 또는 파일 손상 | "다른 파일 선택" |
| 422 | `processing_error` | 분할·변환 중 오류 (sharp 등) | "다시 처리" |
| 500 | `storage_error` | Storage 저장 실패 | "다시 처리" |
| 500 | `db_error` | DB 저장 실패 | "다시 처리" |

---

## 클라이언트 처리 흐름

```
파일 선택
  → (클라이언트) 형식·크기 검사
    → 실패: file_error 상태 → "다른 파일 선택"
  → POST /api/seller/products/{id}/detail-image
    → 실패(403/404): 오류 화면
    → 성공: { uploadId, signedUrl }
  → PUT signedUrl (파일 직접 전송)
    → 실패(네트워크): transfer_error 상태 → "다시 올리기"
  → POST /api/seller/products/{id}/detail-image/process
    → code=height_exceeded/file_problem: file_error 상태 → "다른 파일 선택"
    → code=processing_error/storage_error/db_error: processing_error 상태 → "다시 처리"
    → 성공: done 상태
```

---

## 셀러 업로드 화면 조회 엔드포인트

```
GET /seller/products/{productId}/detail-image?token={token}
```

Next.js Server Component로 처리. API 엔드포인트가 아님.

| 조건 | 화면 |
|------|------|
| token 불일치 | `notFound()` → 404 |
| productId UUID 형식 아님 | `notFound()` → 404 |
| 상품 없음 | 오류 안내 + 홈 링크 (FR-023) |
| 정상 | 상품명·대표 이미지 + UploadForm (FR-009) |

---

## 조각 조회 (구매자 화면)

별도 API 엔드포인트 없음. 서버 컴포넌트 `app/products/[id]/page.tsx`에서 직접 조회:

```typescript
// fetchProductDetail(productId) 반환 타입 (data-model.md 참고)
{
  detailChunks: Array<{
    sequence: number;
    width: number;
    height: number;
    url: string;
  }>;
}
```
