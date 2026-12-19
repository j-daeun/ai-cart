# Tasks: 긴 상세 이미지 분할 업로드·표시 (S4)

**Input**: Design documents from `specs/004-detail-image/`

**Prerequisites**: plan.md ✓ · spec.md ✓ · research.md ✓ · data-model.md ✓ · contracts/ ✓ · quickstart.md ✓

**Organization**: Phase 1–2는 공통 기반, Phase 3–5는 User Story별 독립 구현·검증, Phase 6는 측정·마무리.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: 같은 단계 내에서 다른 파일을 다루므로 병렬 실행 가능
- **[Story]**: 대응하는 User Story (US1·US2·US3)

---

## Phase 1: Setup (공통 인프라)

**Purpose**: DB 스키마 변경·타입 정의. 모든 후속 작업의 전제 조건.

- [X] T001 DB 마이그레이션 파일 작성 — `supabase/migrations/20261129000002_s4_image_chunks.sql`: `image_chunks` 테이블 (id uuid PK, product_id uuid FK→products, upload_id text, sequence int CHECK ≥0, width int CHECK >0, height int CHECK >0, storage_path text, public_url text, created_at timestamptz, UNIQUE(product_id, upload_id, sequence)), `products.active_upload_id text` 컬럼, 인덱스 2개(image_chunks.product_id · image_chunks.upload_id), RLS public read 정책

- [X] T002 [P] TypeScript 타입 추가·수정 — `src/types/product.ts`: `DetailImageChunk` 타입 추가 (sequence, width, height, url), `ProductDetail`에서 `detailImageUrl: string | null` 제거 후 `detailChunks: DetailImageChunk[]` 추가

**Checkpoint**: `supabase db reset && npx tsc --noEmit` 통과 → 후속 작업 시작 가능

---

## Phase 2: Foundational (파이프라인 — 모든 User Story 공유)

**Purpose**: 분할·변환 파이프라인 함수·DB 쿼리. US2(셀러 업로드)와 US3(시드 변환) 양쪽에서 재사용됨.

**⚠️ CRITICAL**: Phase 2 완료 전에 US2·US3 작업 불가 (US1은 파이프라인 미사용, 먼저 진행 가능)

- [X] T003 분할·변환 파이프라인 함수 — `src/lib/detail-image/pipeline.ts`: `processDetailImage({ storagePath, productId, uploadId })` 구현. Storage 다운로드 → `sharp().metadata()` → 세로 길이 > 15000px이면 `PipelineError('height_exceeded')` → CHUNK_HEIGHT=1200으로 `Math.ceil(height/1200)` 조각 계산 → 각 조각 `sharp().extract().webp({ quality: 80 }).toBuffer()` → `detail-chunks/{productId}/{uploadId}/{i}.webp` Storage 업로드 (upsert: true) → 메타데이터 배열 반환. sharp 오류 구분: `metadata()` 오류·MIME 불일치 → `PipelineError('file_problem')`; `extract()`·`webp()` 중 오류 → `PipelineError('processing_error')`. 서버 전용 (top-level `'use server'` 없이, 서버 함수에서만 호출)

- [X] T004 파이프라인 단위 테스트 — `src/lib/detail-image/pipeline.test.ts`: 조각 수 계산 (5000px → 5조각, 마지막 조각 높이=200), 치수 합산 오차 ≤ 10px (SC-004), 세로 길이 > 15000px → `height_exceeded` 오류, `sharp` 모킹으로 Storage I/O 없이 실행

- [X] T005 [P] image_chunks DB 쿼리 함수 — `src/lib/detail-image/queries.ts`: `saveChunksAndActivate(productId, uploadId, chunks[])` — image_chunks upsert (ON CONFLICT product_id+upload_id+sequence DO UPDATE) → `products.active_upload_id = uploadId` UPDATE → 구 upload_id 조각 DELETE → 구 Storage 경로 remove (best-effort). `fetchDetailChunks(productId, uploadId)` — sequence ASC 조회

**Checkpoint**: `npm run test` 통과 (T004 포함)

---

## Phase 3: User Story 1 — 구매자: 분할 조각 표시 (Priority: 필수) ← MVP

**Goal**: 구매자가 상품 상세 화면에서 분할 조각을 올바른 순서·접근성으로 볼 수 있다.

**Independent Test**: `active_upload_id`가 있는 상품의 `/products/{id}` 페이지에서 `role="img" aria-label="… 상세 이미지"` 존재, 조각 순서 정렬, 첫 조각 eager·나머지 lazy, CLS ≤ 0.1 (width/height 속성). **⚠️ 데이터 전제**: E2E 실행 전 T015(`seed:convert:local`) 완료 또는 `beforeAll`에서 image_chunks 행 직접 삽입 (C1)

### 구현 — User Story 1

- [X] T006 [US1] `fetchProductDetail` 수정 — `src/lib/products/queries.ts`: `products` 쿼리에서 `detail:images!detail_image_id(public_url)` 제거, `active_upload_id` 컬럼 추가 조회. `active_upload_id`가 있으면 T005의 `fetchDetailChunks` 호출 → `detailChunks` 매핑; 없으면 `detailChunks: []`. 반환 타입을 `ProductDetail` (T002에서 수정된 타입) 으로 맞춤

- [X] T007 [P] [US1] DetailImageChunks 컴포넌트 — `src/components/product-detail/DetailImageChunks.tsx`: Server Component. `chunks` 빈 배열이면 `null` 반환 (FR-007). 비어있지 않으면 `<div role="img" aria-label="{productName} 상세 이미지">` 래퍼 + `chunks.map((c, i) => <img src={c.url} alt="" width={c.width} height={c.height} loading={i===0 ? 'eager' : 'lazy'} className="w-full h-auto block" />)` — `display:block`으로 img 하단 gap 제거 (FR-005), `width/height`로 CLS 방지 (FR-004)

- [X] T008 [US1] 상품 상세 페이지 수정 — `src/app/products/[id]/page.tsx`: 기존 `{product.detailImageUrl && <img … />}` 단일 이미지 렌더링을 `<DetailImageChunks chunks={product.detailChunks} productName={product.name} />` 으로 교체 (FR-001)

### 검증 — User Story 1

- [X] T009 [US1] E2E 테스트 — `tests/e2e/detail-image-display.spec.ts`: `beforeAll`에서 image_chunks 테스트 데이터 삽입 (또는 T015 사전 실행 가정). (1) 조각 있는 상품 → `[role="img"][aria-label~="상세 이미지"]` 존재, `img[loading="eager"]` 1개·`img[loading="lazy"]` N-1개, 모든 `<img>`에 width·height 속성, sequence 오름차순 정렬; (2) 조각 없는 상품 → 상세 이미지 영역 없음; (3) 360px 뷰포트 → 가로 스크롤 없음 (SC-006); (4) axe `checkA11y` 위반 0건; (5) `page.screenshot()`으로 조각 경계 스크린샷 저장 (SC-003 육안 확인용)

**Checkpoint**: `npm run test:e2e -- --grep "detail-image-display"` 통과 → US1 완료

---

## Phase 4: User Story 2 — 셀러: 업로드 화면 (Priority: 필수)

**Goal**: 셀러가 이미지를 업로드하면 분할·변환되고, 진행·실패 상태를 접근성 있게 안내받는다.

**Independent Test**: 로컬 Supabase 환경에서 `/seller/products/{id}/detail-image?token=…`에서 파일 업로드 → 완료 → 해당 상품 상세에 조각 표시. 전송 실패·처리 실패·파일 문제 시나리오별 버튼 분기 확인.

**Prerequisite**: Phase 2 (T003·T005) 완료 필수

### 구현 — User Story 2

- [X] T010 [US2] 서명된 URL 발급 API — `src/app/api/seller/products/[id]/detail-image/route.ts`: POST 핸들러. token 검증 (`process.env.SELLER_UPLOAD_TOKEN`) → 불일치 시 `{ code: 'unauthorized' }` 403. productId UUID 형식 검사 → 불일치 시 400. contentType 허용값 검사 (`image/jpeg` · `image/png` · `image/webp`) → 불일치 시 400. `supabase.from('products').select('id').eq('id', productId).single()` → 없으면 404. `effectiveUploadId = body.uploadId ?? crypto.randomUUID()`. `supabase.storage.from('product-images').createSignedUploadUrl('detail-originals/{productId}/{effectiveUploadId}')` → 실패 시 500. 반환 `{ uploadId, signedUrl }`

- [X] T011 [US2] 처리 API — `src/app/api/seller/products/[id]/detail-image/process/route.ts`: POST 핸들러. token·productId·uploadId 검증 (T010과 동일 패턴). Storage에 `detail-originals/{productId}/{uploadId}` 존재 여부 확인 → 없으면 404 `upload_not_found`. `processDetailImage()` 호출 → `PipelineError` 유형에 따라 422 (`height_exceeded` / `file_problem` / `processing_error`). 성공 시 `saveChunksAndActivate()` → DB 오류 시 500 `db_error`. 반환 `{ chunks: [{ sequence, width, height }] }`

- [X] T012 [P] [US2] 셀러 업로드 화면 Server Component — `src/app/seller/products/[id]/detail-image/page.tsx`: `searchParams.token !== process.env.SELLER_UPLOAD_TOKEN` → `notFound()`. `productId` UUID 검사 → `notFound()`. `src/lib/products/queries.ts`에 `fetchProductForUpload(productId)` 추가 (name · thumbnailUrl 조회, fetchProductDetail 경량 버전) → 상품 없으면 오류 화면 렌더링 ("상품을 찾을 수 없습니다" + 홈 링크, FR-023). 상품 있으면 상단에 상품명·대표 이미지 표시 (FR-009) + `<UploadForm productId={id} uploadToken={token} />` 렌더링

- [X] T013 [US2] UploadForm 클라이언트 컴포넌트 — `src/components/seller/detail-image/UploadForm.tsx`: `UploadStatus` 상태 머신 (data-model.md §8: idle→validating→requesting_url→uploading→processing→done | file_error | transfer_error | processing_error). 파일 선택 시 클라이언트 검증: MIME 타입·`file.size > 20MB`·`Image` 로딩으로 세로 길이 > 15000px → `file_error`. `<div role="status" aria-live="polite">` 에 현재 상태 텍스트 (진행·완료·실패·실패 이유) 표시 (FR-011). 2단계 업로드: POST `/api/seller/products/{id}/detail-image` → PUT signedUrl → POST `.../process`. 전송 실패(fetch PUT 오류) → `transfer_error` + "다시 올리기" `<button>` (uploadId 유지). 처리 실패(code=processing_error|storage_error|db_error) → `processing_error` + "다시 처리" `<button>` (uploadId 유지). 파일 문제(code=height_exceeded|file_problem) → `file_error` + "다른 파일 선택" `<label>` 만. 재시도 시 기존 `uploadId` 전달 (FR-025). `<input type="file">` + `<label>` 쌍 (키보드 조작 가능, FR-010)

### 검증 — User Story 2

- [X] T014 [US2] E2E 테스트 — `tests/e2e/seller-upload.spec.ts`: (1) 정상 업로드 → role="status" 완료 안내, 상품 상세 조각 표시, `image_chunks` 중복 행 없음; (2) 없는 상품 ID → FR-023 오류 화면; (3) 잘못된 토큰 → 404; (4) 전송 실패(네트워크 차단) → "다시 올리기" 버튼 → 재시도 성공 → 조각 1세트; (5) 처리 실패 주입(process API mocking) → "다시 처리" → 성공; (6) 잘못된 형식(text/plain) → "다시 올리기"·"다시 처리" 버튼 없음·"다른 파일 선택"만; (7) 키보드만으로 파일 선택→업로드 완료; (8) axe `checkA11y` 위반 0건; (9) 360px 가로 스크롤 없음

**Checkpoint**: `npm run test:e2e -- --grep "seller-upload"` 통과 → US2 완료

---

## Phase 5: User Story 3 — 시드 변환 스크립트 (Priority: 보조)

**Goal**: 로컬 Supabase에서 S0 시드 상세 이미지 15장을 같은 파이프라인으로 변환한다. 원격 환경 미변경.

**Independent Test**: `npm run seed:convert:local` 실행 후 `image_chunks` 에 15개 상품 각각 조각이 존재하고, 원격 Storage·DB 미변경 확인.

**Prerequisite**: Phase 2 (T003·T005) 완료 필수

### 구현 — User Story 3

- [X] T015 [US3] 시드 변환 스크립트 — `scripts/convert-seed-detail.ts`: 로컬 Supabase 클라이언트 (`SUPABASE_SERVICE_ROLE_KEY` from `.env.test.local`) 사용. `products` 에서 `detail_image_id IS NOT NULL AND active_upload_id IS NULL` 조회 (최대 15개). 각 상품에 대해: `images` 테이블에서 `storage_path` 조회 → `processDetailImage({ storagePath, productId, uploadId: crypto.randomUUID() })` → `saveChunksAndActivate()`. `.env.local` (원격) 가 로드된 경우 실행 거부 (안전장치). 처리 현황 콘솔 출력.

- [X] T016 [P] [US3] package.json에 스크립트 추가 — `package.json`: `"seed:convert:local": "dotenv -e .env.test.local -- tsx scripts/convert-seed-detail.ts"` 항목 추가

**Checkpoint**: `npm run seed:convert:local` 실행 후 Supabase Studio에서 15개 상품에 `active_upload_id` 설정·`image_chunks` 조각 존재 확인 → US3 완료

---

## Phase 6: Polish & 검증

**Purpose**: S2 회귀 확인, 성능 측정 준비, 전체 CI 통과 확인.

- [X] T017 S2 회귀 테스트 확인 — `npx tsc --noEmit && npm run test && npm run test:e2e` 전체 실행. `ProductDetail` 타입 변경으로 인한 TypeScript 오류 없음 확인. 기존 S2 E2E 테스트 (`tests/e2e/product-detail.spec.ts` 등) 통과 확인 (SC-008)

- [X] T018 [P] 성능 측정 시나리오 추가 — `scripts/measure.ts` (또는 Lighthouse CI 설정 파일): `--spec 004-detail-image --page product-detail --scenario detail-image-first-chunk` 시나리오 추가. 측정 목표: SC-001 첫 조각 표시 ≤2.5s · SC-002 CLS ≤0.1

**Checkpoint**: `npx tsc --noEmit && npm run test && npm run build && npm run test:e2e` 모두 통과 → 측정 준비 완료 (체크포인트 B로 넘어감)

---

## Dependencies & Execution Order

### Phase 의존 관계

```
Phase 1 (Setup: T001·T002)
  ↓
Phase 2 (Foundational: T003·T004·T005)  ← US1도 T002 완료 후 바로 시작 가능
  ↓                                        (T006·T007은 파이프라인 미사용)
Phase 3 (US1: T006→T008, T007, T009)   ← 병렬 시작 가능 (Phase 1 완료 후)
Phase 4 (US2: T010·T012, T011, T013→T014) ← Phase 2 완료 후 시작
Phase 5 (US3: T015, T016)                ← Phase 2 완료 후 시작
  ↓
Phase 6 (Polish: T017·T018)
```

### User Story 의존 관계

- **US1 (Phase 3)**: Phase 1(T001·T002) 완료 후 구현 시작 가능. 단, T009(E2E)는 T015 선행 또는 `beforeAll` fixture 필요 (C1).
- **US2 (Phase 4)**: Phase 2(T003·T005) 완료 후 시작 가능.
- **US3 (Phase 5)**: Phase 2(T003·T005) 완료 후 시작 가능. T015 완료 후 T009 E2E 테스트도 온전히 실행 가능.
- US2와 US3은 서로 독립적. Phase 2 완료 후 병렬 진행 가능.

### Phase 2 내부 의존 관계

- T003 (pipeline.ts) 먼저, T004 (pipeline 테스트) · T005 (queries.ts) 는 T003 이후 가능

### Phase 3 내부 의존 관계

- T006 (fetchProductDetail) · T007 (DetailImageChunks) : [P] 병렬
- T008 (page.tsx): T006·T007 완료 후
- T009 (E2E): T008 완료 후

### Phase 4 내부 의존 관계

- T010 (URL API) · T012 (seller page) : [P] 병렬
- T011 (process API): T003·T005 완료 후 (Phase 2 조건)
- T013 (UploadForm): T010·T011 완료 후
- T014 (E2E): T013 완료 후

---

## Parallel Examples

### Phase 1 병렬

```bash
# 동시에 실행 가능:
Task: "T001 DB 마이그레이션 파일 작성"
Task: "T002 TypeScript 타입 추가·수정"
```

### Phase 3 병렬 (US1)

```bash
# T006·T007 동시에 실행 가능:
Task: "T006 fetchProductDetail 수정 (src/lib/products/queries.ts)"
Task: "T007 DetailImageChunks 컴포넌트 (src/components/product-detail/DetailImageChunks.tsx)"
```

### Phase 4 병렬 (US2)

```bash
# T010·T012 동시에 실행 가능:
Task: "T010 서명된 URL 발급 API (src/app/api/seller/…/route.ts)"
Task: "T012 셀러 업로드 화면 (src/app/seller/…/page.tsx)"
```

---

## Implementation Strategy

### MVP First (US1만 — 구매자 화면)

1. Phase 1 완료 (T001·T002)
2. T006·T007 병렬 → T008 → T009
3. **검증**: 시드 변환된 상품의 상세 화면에서 조각 표시 확인
4. MVP 완성 — SC-001·SC-002 측정 가능 상태

### Incremental Delivery

1. Phase 1 → Phase 2 → US1(Phase 3) → 검증 → 측정 (SC-001·SC-002)
2. → US2(Phase 4) → 검증 (셀러 업로드 E2E)
3. → US3(Phase 5) → 시드 변환 → 재측정 (변환된 시드로 최종 수치)
4. → Phase 6 → 전체 CI 통과 → 체크포인트 B
