# Implementation Plan: 긴 상세 이미지 분할 업로드·표시

**Branch**: `004-detail-image` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/004-detail-image/spec.md`

## Summary

셀러가 올린 긴 상세 이미지를 업로드 시 조각으로 분할하고 WebP로 변환해 Supabase Storage에 저장한다. 구매자 화면에서는 조각을 순서대로 표시하되, 첫 조각을 우선 로딩하고 나머지는 순차 지연 로딩한다. 조각의 너비·높이를 DB에 미리 저장해 로딩 전 공간을 확보함으로써 CLS를 방지한다.

**구현 방식 (K5·C1 선정안)**: 업로드 시 사전 분할·변환 (C1) + 첫 조각 우선 로딩 + 순차 지연 로딩 + 사전 저장 치수 (K5)

## Technical Context

**Language/Version**: TypeScript 6, Node.js ≥22

**Primary Dependencies**: Next.js 15 (App Router), Supabase JS SDK 2, `sharp` 0.35.5 (기존 설치됨 — 이미지 분할·WebP 변환), TanStack Query 5, Vitest, Playwright + axe-core/playwright

**Storage**: Supabase PostgreSQL + Supabase Storage (`product-images` 버킷)

**Testing**: Vitest (단위), Playwright + axe-core/playwright (E2E + 접근성)

**Target Platform**: Vercel (서버 함수), 모바일 크롬 우선 / iOS 사파리 핵심 흐름 확인

**Project Type**: Next.js App Router 웹 서비스 (서버·클라이언트 컴포넌트 혼합)

**Performance Goals**: 첫 조각 표시 ≤2.5s (기준 환경, 프로덕션 빌드, Slow 4G) / CLS ≤0.1

**Constraints**:
- Vercel 서버 함수 요청 body 한도 4.5MB → 파일을 Supabase Storage에 직접 업로드 (서명된 URL 사용), Next.js 서버 함수는 소형 JSON만 처리
- 로컬 Supabase 전용: 측정·개발은 로컬에서만, 원격 Storage·DB 금지
- 추가 라이브러리 불필요: `sharp` 이미 설치됨 (v0.35.5)

**Scale/Scope**: 셀러 단수 사용 (포트폴리오, 실사용자 없음). 상품당 조각 수 ≤13 (15000px ÷ 1200px ≈ 12.5).

## Constitution Check

| 게이트 | 판단 | 근거 |
|--------|------|------|
| 기본 검사 (타입·테스트·E2E) | ✅ | SC-007에 명시 |
| 성능 목표 (LCP/CLS) | ✅ | SC-001 첫 조각 ≤2.5s, SC-002 CLS ≤0.1 |
| 접근성 (키보드, 스크린리더) | ✅ | SC-005, FR-010·FR-011·FR-014: axe 위반 0건, role="status", 키보드 완전 조작 |
| 보안 (서비스 키 노출 없음) | ✅ | 서버 함수에서만 service role 사용, 클라이언트에 키 노출 없음 |
| 범위 준수 | ✅ | spec.md 범위 외 없음. 셀러 인증·대표 이미지(K6)·편집기(S7) 제외 |
| FE 몫 중심 | ⚠️ 서버 작업 포함, 정당화 아래에 | DB 마이그레이션·API 라우트 2개 |

**FE 몫 서버 작업 정당화**: DB 마이그레이션(`image_chunks` 테이블 + `products.active_upload_id`)과 API 라우트 2개는 조각 메타데이터 저장(FR-017)과 원자적 교체(FR-024) 없이 기능이 성립하지 않음.

## Plan-Level Decisions

spec.md Assumptions에서 "plan에서 결정한다"고 남긴 항목을 여기에 확정한다.

| 항목 | 확정값 | 이유 |
|------|--------|------|
| 허용 입력 형식 | JPEG · PNG · WebP | spec Assumptions 그대로 (MIME: image/jpeg · image/png · image/webp) |
| 최대 파일 크기 | 20MB | 디자인 툴 고해상도 JPEG 기준 여유값. Supabase Storage 직접 업로드이므로 Vercel body 한도 무관 |
| 최대 세로 길이 | 15000px | sharp 처리 시간 < 5s 범위 내 상한. 15000px ÷ 1200px = 12.5 → 최대 13조각 |
| 조각당 최대 높이 | 1200px | 800px 뷰포트 × 1.5. 한 화면에서 항상 한 조각이 완전히 보이고 다음 조각이 조금 미리 로딩됨 |
| SC-004 오차 허용 | ±10px 총합 | sharp extract는 정수 픽셀 경계에서 반올림. 조각 수 × 경계 오차 ≤ 10px |
| 출력 포맷 | WebP quality 80 | JPEG 90% 대비 ~30% 용량 절감. Chrome·Safari 모두 지원 |
| 로그인 없는 접근 제한 | URL 쿼리 파라미터 비밀 토큰 `?token=…` + 환경변수 `SELLER_UPLOAD_TOKEN` 비교 | 포트폴리오 프로젝트 특성상 풀 인증 불필요. 서버 컴포넌트·API 라우트 모두 매 요청마다 환경변수와 비교 (FR-015) |
| Vercel 한도 처리 | Supabase Storage 서명된 URL로 직접 업로드 후 처리 호출 (2단계 흐름) | 20MB 파일을 Next.js body로 전달하면 Vercel 4.5MB 한도 초과 |

## Project Structure

### Documentation (this feature)

```text
specs/004-detail-image/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   └── seller-upload-api.md
└── tasks.md             # Phase 2 output (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── app/
│   ├── seller/
│   │   └── products/
│   │       └── [id]/
│   │           └── detail-image/
│   │               └── page.tsx           # (신규) 셀러 업로드 화면 (Server Component)
│   ├── api/
│   │   └── seller/
│   │       └── products/
│   │           └── [id]/
│   │               └── detail-image/
│   │                   ├── route.ts       # (신규) POST: 서명된 업로드 URL 발급
│   │                   └── process/
│   │                       └── route.ts   # (신규) POST: 분할·변환 처리 실행
│   └── products/
│       └── [id]/
│           └── page.tsx                   # (수정) 단일 img → DetailImageChunks
├── components/
│   ├── product-detail/
│   │   └── DetailImageChunks.tsx          # (신규) 조각 목록 표시 (지연 로딩, Server Component)
│   └── seller/
│       └── detail-image/
│           └── UploadForm.tsx             # (신규) 업로드 UI (Client Component)
├── lib/
│   ├── detail-image/
│   │   ├── pipeline.ts                    # (신규) 분할·변환 파이프라인 함수 (서버 전용)
│   │   └── queries.ts                     # (신규) image_chunks DB 쿼리
│   └── products/
│       └── queries.ts                     # (수정) fetchProductDetail: detailChunks 포함
└── types/
    └── product.ts                         # (수정) DetailImageChunk 타입 추가, ProductDetail 수정

supabase/migrations/
└── 20261129000002_s4_image_chunks.sql      # (신규) image_chunks 테이블 + products 컬럼

scripts/
└── convert-seed-detail.ts                 # (신규) 시드 상세 이미지 변환 스크립트
```

**Structure Decision**: Next.js App Router 단일 프로젝트. 셀러 화면·API는 `seller/` 네임스페이스로 분리해 미래 셀러 기능(S7)이 같은 경로 아래 추가될 수 있도록 한다.

## Implementation Design

### 1. 데이터베이스 스키마

새 테이블 `image_chunks`:
```sql
CREATE TABLE image_chunks (
  id              uuid  PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid  NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  upload_id       text  NOT NULL,           -- 재시도 시 동일 ID 사용 (FR-025)
  sequence        int   NOT NULL CHECK (sequence >= 0),
  width           int   NOT NULL CHECK (width > 0),
  height          int   NOT NULL CHECK (height > 0),
  storage_path    text  NOT NULL,
  public_url      text  NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, upload_id, sequence)
);
```

`products` 테이블 컬럼 추가:
```sql
ALTER TABLE products ADD COLUMN active_upload_id text;
-- NULL = 조각 없음, 값 = 활성 upload_id
```

### 2. 업로드 흐름 (2단계)

```
① POST /api/seller/products/[id]/detail-image
   Body: { token, uploadId?, contentType }
   → Supabase Storage createSignedUploadUrl("detail-originals/{productId}/{uploadId}")
   ← { uploadId, signedUrl }

② Client PUT signedUrl (파일 직접 → Supabase Storage)

③ POST /api/seller/products/[id]/detail-image/process
   Body: { token, uploadId, contentType }
   → pipeline.ts: download → split → WebP → 조각 Storage 저장 → DB upsert → active_upload_id 갱신 → 구 조각 삭제
   ← { chunks: [{ sequence, width, height }] }
```

재시도 처리:
- 전송 실패 → 같은 `uploadId`로 단계 ①부터 (새 signedUrl + 파일 재전송)
- 처리 실패 → 같은 `uploadId`로 단계 ③만 (파일은 Storage에 이미 있음)

### 3. 원자적 교체 (FR-024)

```
새 조각 모두 Storage 저장
→ image_chunks upsert (product_id, upload_id, sequence ON CONFLICT DO UPDATE)
→ UPDATE products SET active_upload_id = newUploadId
→ DELETE image_chunks WHERE product_id = X AND upload_id != newUploadId
→ Storage.remove(구 조각 경로들)  [best-effort, 실패해도 무결성 무관]
```

처리 도중 실패: `active_upload_id` 불변 → 기존 이미지 계속 표시 (FR-024)

### 4. 조각 표시 컴포넌트

```tsx
// DetailImageChunks.tsx — Server Component
<div role="img" aria-label={`${productName} 상세 이미지`}>
  {chunks.map((chunk, i) => (
    <img
      key={chunk.sequence}
      src={chunk.url}
      alt=""
      width={chunk.width}
      height={chunk.height}
      loading={i === 0 ? "eager" : "lazy"}
      className="w-full h-auto block"
    />
  ))}
</div>
```

- `role="img"` + `aria-label`: 전체를 하나의 접근성 단위로 처리 (FR-006)
- `width/height` 속성: 브라우저가 이미지 로딩 전 종횡비로 공간 확보 → CLS 방지 (FR-004)
- `loading="eager"` for chunk 0, `loading="lazy"` for rest: 첫 조각 우선 로딩 (FR-003)
- `display: block`: img 하단 baseline gap 제거 → 경계선 없음 (FR-005)

### 5. 접근성 (FR-010·FR-011·FR-014)

업로드 화면:
- `<div role="status" aria-live="polite">` — 진행·완료·실패 상태 텍스트
- 버튼("다시 올리기", "다시 처리", "다른 파일 선택")은 모두 `<button>` 요소 → 키보드 조작 기본 지원
- 파일 input은 `<label>` + `<input type="file">` 쌍으로 키보드 접근 가능
- axe 위반 0건 → E2E에서 `checkA11y` 실행

### 6. 시드 변환 스크립트 (`scripts/convert-seed-detail.ts`)

1. 로컬 Supabase에서 `detail_image_id IS NOT NULL` 상품 조회 (최대 15개)
2. 각 상품의 원본 이미지를 Storage에서 다운로드
3. `pipeline.ts`의 분할·변환 함수 호출
4. 결과를 로컬 Storage에 저장, `products.active_upload_id` 업데이트
5. 원격 환경 플래그 없음: `--local` 없는 명령은 거부

스크립트 명령: `npm run seed:convert:local` (`.env.test.local` 사용)

## 비교 대안 (나중에, 선택)

S0 시드에 있는 긴 원본 이미지 한 장을 그대로 띄우는 방식 (S2에서 이미 구현됨)
