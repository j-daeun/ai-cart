# Quickstart Validation Guide: 긴 상세 이미지 분할 업로드·표시 (S4)

**Date**: 2026-11-29 | **Branch**: `004-detail-image`

구현이 올바른지 단계별로 검증하는 실행 가이드.
데이터 모델은 [data-model.md](./data-model.md), API 계약은 [contracts/seller-upload-api.md](./contracts/seller-upload-api.md) 참조.

---

## 전제 조건

```bash
# 로컬 Supabase 실행
supabase start

# 의존성 설치 (이미 되어 있으면 생략)
npm install

# .env.test.local 에 필요한 환경변수 확인
# NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
# NEXT_PUBLIC_SUPABASE_ANON_KEY=...
# SUPABASE_SERVICE_ROLE_KEY=...
# SELLER_UPLOAD_TOKEN=test-secret-token
```

---

## 단계 1: DB 마이그레이션 적용

```bash
supabase db reset         # 로컬 초기화 (기존 데이터 삭제 주의)
# 또는 마이그레이션만 적용:
supabase migration up
```

**검증**: Supabase Studio (`http://127.0.0.1:54323`) → Table Editor에서 `image_chunks` 테이블 존재, `products` 테이블에 `active_upload_id` 컬럼 존재 확인

---

## 단계 2: 시드 + 시드 변환

```bash
# 1. 시드 생성 (로컬)
npm run seed:local

# 2. 시드 변환 (상세 이미지 15장 → 조각으로 분할·변환)
npm run seed:convert:local
```

**검증**:
```sql
-- Supabase Studio > SQL Editor
SELECT p.id, p.name, p.active_upload_id, COUNT(c.id) AS chunk_count
FROM products p
LEFT JOIN image_chunks c ON c.product_id = p.id AND c.upload_id = p.active_upload_id
WHERE p.active_upload_id IS NOT NULL
GROUP BY p.id, p.name, p.active_upload_id
ORDER BY chunk_count DESC;
-- 15개 상품에 각각 조각이 있어야 함 (보통 4~13개)
```

---

## 단계 3: 구매자 화면 — 조각 표시 확인

```bash
npm.cmd run build          # 프로덕션 빌드
npm.cmd run start          # 프로덕션 서버 시작
```

브라우저에서 `http://localhost:3000`을 열고:

1. **조각 있는 상품 상세 페이지 열기**
   - `active_upload_id`가 있는 상품 중 하나의 ID를 Supabase Studio에서 확인
   - `http://localhost:3000/products/{productId}` 접속
   - 상세 이미지 영역까지 스크롤

2. **확인 항목**:
   - [ ] `<div role="img" aria-label="... 상세 이미지">` 존재 (Dev Tools > Elements)
   - [ ] 첫 조각 `<img>` : `loading` 속성 없음(eager) 또는 `loading="eager"`
   - [ ] 나머지 조각 `<img>` : `loading="lazy"`
   - [ ] 모든 조각에 `width`, `height` 속성 있음
   - [ ] 조각 경계가 육안으로 보이지 않음 (SC-003)
   - [ ] 360px 너비로 DevTools 에뮬레이션 → 가로 스크롤 없음 (SC-006)

3. **조각 없는 상품 확인** (`active_upload_id IS NULL`):
   - 상세 이미지 영역이 표시되지 않아야 함 (FR-007)

---

## 단계 4: 셀러 업로드 화면 확인

개발 서버 사용 (업로드 테스트는 성능 측정 아님):

```bash
npm run dev:test
```

1. **정상 업로드 흐름**:
   - `http://localhost:3000/seller/products/{productId}/detail-image?token=test-secret-token`
   - 상단에 상품명·대표 이미지 표시 확인 (FR-009)
   - JPEG 파일 선택 → 버튼 활성화 확인
   - "업로드" → 진행 상태 role="status" 로 안내 확인 (FR-011)
   - 완료 후 해당 상품 상세 페이지에서 새 조각 표시 확인

2. **잘못된 상품 ID**:
   - `http://localhost:3000/seller/products/not-a-uuid/detail-image?token=test-secret-token`
   - 404 화면 표시 확인

3. **없는 상품 ID**:
   - `http://localhost:3000/seller/products/00000000-0000-0000-0000-000000000000/detail-image?token=test-secret-token`
   - "상품을 찾을 수 없습니다" + 홈 링크 표시 확인 (FR-023)

4. **잘못된 토큰**:
   - `http://localhost:3000/seller/products/{productId}/detail-image?token=wrong`
   - 404 화면 표시 확인 (FR-015)

---

## 단계 5: E2E 테스트 실행

```bash
npm run test:e2e
```

**핵심 시나리오** (테스트 파일에서 확인):

| 시나리오 | 기대 결과 |
|----------|-----------|
| 정상 업로드 → 상품 상세에 조각 표시 | 조각 1세트, 중복 없음 |
| 없는 상품 ID | "상품을 찾을 수 없습니다" 화면 |
| 기존 이미지 교체 중 처리 실패 주입 | 기존 이미지 유지 |
| 전송 실패 → "다시 올리기" → 성공 | 조각 1세트, 중복 없음 |
| 처리 실패 주입 → "다시 처리" → 성공 | 성공 |
| 잘못된 형식 선택 | "다시 올리기"/"다시 처리" 버튼 없음, "다른 파일 선택"만 |
| 업로드 화면 axe 검사 | 위반 0건 |
| 키보드만으로 업로드 완료 | 성공 |

---

## 단계 6: 타입 검사 + 단위 테스트

```bash
npx tsc --noEmit
npm run test
```

**핵심 단위 테스트**:
- `pipeline.ts`: 조각 수 계산, 치수 합산 오차 ≤ 10px (SC-004)
- `pipeline.ts`: 처리 실패 오류 코드 분류 (`file_problem` vs `processing_error`)
- `queries.ts`: `active_upload_id` 조회, 빈 배열 반환 (조각 없는 상품)

---

## 단계 7: 성능 측정 (체크포인트 B, 별도 진행)

사용자가 기준 환경에서 직접 실행:

```bash
npm.cmd run build
npm.cmd run start
npm.cmd run measure -- --url http://localhost:3000 --spec 004-detail-image --page product-detail --scenario detail-image-first-chunk --force-prod
```

**기준 환경** (Constitution 원칙 II):
- SAMSUNG 900X3L, 충전기 연결, 다른 프로그램 종료
- Chrome DevTools 저사양 모바일 프리셋 1.8× + Slow 4G
- 3회 측정, 중앙값 기록

**성공 기준**:
- SC-001: 첫 조각 표시 ≤2.5s
- SC-002: CLS ≤0.1
