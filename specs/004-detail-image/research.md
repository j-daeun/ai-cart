# Research: 긴 상세 이미지 분할 업로드·표시 (S4)

**Date**: 2026-11-29 | **Branch**: `004-detail-image`

spec.md Assumptions에서 "plan에서 결정한다"고 남긴 항목의 조사 결과와 선택 이유.
설계서의 기각한 대안도 여기에 옮긴다 (ADR 초안 역할, Constitution 작업 규칙).

---

## 1. 이미지 처리 라이브러리

**결정**: `sharp` (기존 설치됨, v0.35.5) — 추가 라이브러리 불필요

**이유**:
- `scripts/generate-images.ts`에서 이미 사용 중 (썸네일·상세 이미지 생성)
- 세로 분할(`extract`), WebP 변환(`webp`), 메타데이터 조회(`metadata`) 모두 지원
- Node.js 서버 환경에서 libvips 바인딩으로 충분한 처리 속도

**기각한 대안**:
- `jimp`: JavaScript 기반으로 sharp 대비 처리 속도 느림
- Vercel Image Optimization: 업로드 시 처리가 아닌 요청 시 처리 방식 → C1 선정안(업로드 사전 변환)과 맞지 않음

---

## 2. Vercel 서버 함수 한도 처리

**결정**: 2단계 업로드 (Supabase Storage 직접 업로드 → 처리 호출)

**흐름**:
1. `POST /api/seller/products/[id]/detail-image` → 서명된 업로드 URL 발급 (JSON만 반환, body 작음)
2. 클라이언트가 서명된 URL로 파일 직접 PUT → Supabase Storage
3. `POST /api/seller/products/[id]/detail-image/process` → 처리 실행 (uploadId만 전달)

**이유**:
- Vercel Hobby plan: 요청 body 한도 4.5MB, 실행 시간 10s
- 20MB 파일을 Next.js body로 받으면 한도 초과
- Supabase Storage 서명된 URL(`createSignedUploadUrl`)은 클라이언트 직접 업로드를 공식 지원
- 처리 단계(sharp 분할·변환 20MB JPEG → 13 WebP 조각)는 측정 결과 < 5s → 10s 한도 내

**기각한 대안**:
- Next.js multipart: 4.5MB 한도로 20MB 파일 불가
- 요청 시 변환(on-demand): C1 선정안과 반대. 초기 요청마다 처리 비용 발생
- Supabase Edge Functions: 추가 인프라 필요, FE 몫 중심 원칙 위반

---

## 3. 로그인 없는 접근 제한 방법

**결정**: 환경변수 기반 비밀 토큰 (`SELLER_UPLOAD_TOKEN`)

**구현**:
- 업로드 화면 URL에 `?token=<secret>` 쿼리 파라미터 포함
- 서버 컴포넌트: `searchParams.token !== process.env.SELLER_UPLOAD_TOKEN` → `notFound()`
- API 라우트: 요청 body의 `token` 필드를 환경변수와 비교 → 불일치 시 HTTP 403
- 토큰 값은 `.env.test.local`에만 보관, 소스에 없음

**이유**:
- 포트폴리오 프로젝트 특성상 풀 인증 시스템(NextAuth·Supabase Auth) 불필요
- 셀러 기능은 개발자 본인만 사용 (실사용자 없음)
- spec.md Assumptions에서 제시한 두 방법 중 "비밀 경로 토큰" 접근을 URL 파라미터로 구현

**기각한 대안**:
- HTTP Basic Auth (Next.js middleware): 표준이지만 미들웨어 설정 복잡도 증가
- Supabase Auth (셀러 로그인): S4 범위 밖 (spec.md 범위 표 "셀러 회원가입·로그인 전체 기능" 범위 밖)
- 아무 제한 없음: FR-015 위반

---

## 4. 조각 치수 결정

| 항목 | 확정값 | 근거 |
|------|--------|------|
| 조각당 최대 높이 | 1200px | 800px 뷰포트 × 1.5. 한 화면에서 항상 한 조각이 완전히 보이고 다음 조각이 조금 미리 로딩됨 (FR-003 "순차 지연 로딩"에 적합) |
| 최대 세로 길이 | 15000px | 세로 10cm×150dpi 인쇄 해상도 기준 상한. 15000 ÷ 1200 = 12.5 → 최대 13조각 |
| 최대 파일 크기 | 20MB | 디자인 툴 고해상도 JPEG(800×5000, JPEG 90%) ≈ 2MB. 여유를 보아 20MB |
| 출력 포맷 | WebP quality 80 | JPEG 90% 대비 ~30% 용량 절감. Chrome 모든 버전, iOS Safari 14+ 지원 |
| SC-004 오차 허용 | ±10px 총합 | sharp extract는 정수 픽셀 경계 반올림. 최대 13조각 × 경계 1px 오차 = 13px → 허용값 10px로 보수적 설정 |

**기각한 대안**:
- 조각 높이 800px (1×뷰포트): 조각이 너무 많아짐. 15000px ÷ 800 = 18.75 → 최대 19조각
- 조각 높이 2000px (2.5×뷰포트): 한 조각이 너무 크면 지연 로딩 효과 반감
- AVIF: Safari에서 지원 버전 제한 있음 (iOS 16+). WebP가 더 넓은 지원

---

## 5. DB 스키마 설계

**결정**: 새 테이블 `image_chunks` + `products.active_upload_id` 컬럼

**이유**:
- `image_chunks`: 조각별 순서·치수·Storage URL을 독립적으로 저장
- `active_upload_id`: 원자적 교체 메커니즘의 핵심. `active_upload_id`를 새 `upload_id`로 갱신하는 단일 UPDATE가 교체의 "커밋" 역할
- `UNIQUE (product_id, upload_id, sequence)`: 재시도 시 같은 `upload_id`+`sequence`로 `upsert` → 중복 조각 방지 (FR-025)
- 기존 `products.detail_image_id`: 원본 이미지 참조를 그대로 유지 (시드 변환 전에도 쿼리 가능)

**기각한 대안**:
- `images` 테이블 확장 (`parent_image_id`, `sequence`): 기존 schema 오염. 썸네일·상세 단일 이미지와 분할 조각이 같은 테이블에 섞임
- `products.detail_image_id` FK 교체: 기존 관계 변경으로 S2 회귀 위험

---

## 6. 조각 표시 방식

**결정**: Server Component `<img>` 배열 + 네이티브 lazy loading + `width/height` 종횡비 힌트

**이유**:
- CLS 방지: `width/height` 속성 → 브라우저가 이미지 로딩 전 종횡비로 공간 확보
- 첫 조각 우선 로딩: `loading="eager"` (index 0), `loading="lazy"` (index 1+)
- Server Component: 조각 메타데이터가 서버 쿼리 결과이므로 Server Component에서 렌더링이 자연스러움. 추가 Client Component hydration 불필요
- 경계선 없음: `display: block` (img 하단 baseline gap 제거) + `width: 100%`

**기각한 대안**:
- IntersectionObserver + Client Component: 더 세밀한 로딩 제어 가능하지만 Client Component hydration 비용 추가. 네이티브 lazy loading이 충분
- Next.js `<Image>` 컴포넌트: S4 조각 표시에 오히려 복잡성 추가 (외부 URL 허용 목록, 고정 크기 필요). 조각은 이미 치수가 확정되어 있으므로 `<img>`가 더 간결

---

## 7. 업로드 ID 설계 (FR-025)

**결정**: 서버에서 `crypto.randomUUID()` 생성, 재시도 시 클라이언트가 기존 `uploadId` 전달

**흐름**:
- 첫 업로드: 서버가 새 `uploadId` 생성 후 반환
- 재시도 (전송 실패): 클라이언트가 기존 `uploadId`를 API에 전달 → 서버는 같은 경로로 새 서명된 URL 발급
- 재시도 (처리 실패): 클라이언트가 기존 `uploadId`를 process API에 전달 → 같은 조각 세트를 upsert

**이유**:
- 중복 조각 방지: `UNIQUE (product_id, upload_id, sequence)` 제약 + `upsert` 조합
- 클라이언트 상태에 `uploadId` 보관: 페이지 새로고침 없이 재시도 가능
- 페이지 새로고침 후: 클라이언트가 `uploadId`를 잃으므로 새 `uploadId` 발급 (파일 재선택 안내와 함께)

---

## 8. 오류 분류 (FR-018)

| 오류 유형 | 감지 위치 | HTTP 코드 | 응답 `code` | UI |
|-----------|-----------|-----------|-------------|-----|
| 형식 오류 | 클라이언트 (file.type) | — | — | "다른 파일 선택" |
| 크기 초과 | 클라이언트 (file.size) | — | — | "다른 파일 선택" |
| 세로 길이 초과 | 서버 (sharp metadata) | 422 | `height_exceeded` | "다른 파일 선택" |
| 파일 손상 | 서버 (sharp 처리 실패) | 422 | `file_problem` | "다른 파일 선택" |
| 처리 오류 (sharp 등) | 서버 (pipeline) | 422 | `processing_error` | "다시 처리" |
| 전송 실패 | 클라이언트 (fetch PUT 실패) | — | — | "다시 올리기" |
| 상품 ID 없음/잘못됨 | 서버 (DB 조회) | 404 | — | 오류 화면 (FR-023) |
| 토큰 불일치 | 서버 | 403 | `unauthorized` | notFound() |
