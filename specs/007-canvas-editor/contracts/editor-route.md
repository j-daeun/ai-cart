# Route Contract: S7 상세 이미지 편집기

**Date**: 2026-12-05 | **Branch**: `007-canvas-editor`

---

## 편집기 페이지

```
GET /seller/products/{productId}/editor?token={token}
```

Next.js Server Component로 처리. API 엔드포인트가 아님.

### 인증

S4 셀러 업로드 화면(`/seller/products/{id}/detail-image`)과 동일한 방식.

| 조건 | 결과 |
|------|------|
| `token` 불일치 (`!== SELLER_UPLOAD_TOKEN`) | `notFound()` → 404 |
| `productId` UUID 형식 아님 | `notFound()` → 404 |
| 상품 없음 | 오류 안내 + 홈 링크 |
| 정상 | 편집기 렌더링 |

### 진입 경로

S4 셀러 업로드 화면(`/seller/products/{id}/detail-image?token={token}`)에 "편집기로 만들기" 링크가 추가된다 (FR-002). 이 링크를 통해 `productId`와 `token`이 편집기에 전달된다.

```html
<!-- UploadForm.tsx에 추가될 링크 (FR-002) -->
<a href="/seller/products/{productId}/editor?token={token}">
  편집기로 만들기
</a>
```

---

## 내보내기 API (S4 재사용)

편집기는 별도 API를 만들지 않고 S4의 기존 엔드포인트를 그대로 사용한다.
상세 계약은 [`specs/004-detail-image/contracts/seller-upload-api.md`](../../004-detail-image/contracts/seller-upload-api.md)를 참조.

### 편집기에서의 차이점

| 항목 | S4 직접 업로드 | S7 편집기 내보내기 |
|------|--------------|-----------------|
| `contentType` | `image/jpeg` \| `image/png` \| `image/webp` | 항상 `image/png` |
| 파일 출처 | 셀러가 선택한 로컬 파일 | Konva `stage.toBlob({ pixelRatio: 2 })` 결과 |
| 세로 길이 | 최대 15000px | 캔버스 높이(최대 7500px) × pixelRatio 2 = 최대 15000px |
| `height_exceeded` 에러 | 셀러가 너무 큰 파일을 올렸을 때 | 발생 시 버그로 간주 (FR-031) |

### 재시도 흐름 (편집기 전용)

| 단계 | 실패 시 | 재시도 방법 |
|------|---------|------------|
| PNG 생성 (`stage.toBlob`) | `failureType: 'png_generation'` | 편집 상태 유지, "내보내기 다시 시도" → ①부터 |
| 전송 (`PUT signedUrl`) | `failureType: 'transfer'` | 보존된 `pngBlob` + 같은 `uploadId` → ②부터 |
| 처리 (`/process`) | `failureType: 'processing'` | 같은 `uploadId` → ④부터 |
| 파일 문제 (`height_exceeded`/`file_problem`) | `failureType: 'file_problem'` | 재시도 버튼 없음, 이유만 안내 |

실패 후 편집 변경 시: `pngBlob = null` → 다음 재시도는 ①부터 (오래된 PNG 업로드 방지, FR-032).

---

## 편집기 잠금 상태

내보내기 진행 중(`exportSession.stage` ∈ `{'generating', 'uploading', 'processing'}`)에는 다음이 모두 비활성화된다 (FR-035):

| 비활성화 대상 | 구현 |
|-------------|------|
| 툴바 버튼 전체 | `disabled={isLocked}` |
| 캔버스 조작 (선택·드래그·크기 조절) | Konva Stage `listening={!isLocked}` |
| 키보드 단축키 (방향키·Delete·Ctrl+Z·Ctrl+Shift+Z) | `keydown` 핸들러에서 `isLocked` 체크 |

`isLocked = exportSession !== null && exportSession.stage !== 'done' && exportSession.stage !== 'failed'`

내보내기 중 "내보내기" 버튼을 여러 번 눌러도 추가 실행 없음 (버튼 비활성화로 처리, FR-036).

---

## 완료 후 화면

내보내기 성공 (`stage === 'done'`) 시 (FR-033):

```
isDirty = false
exportSession = { stage: 'done', ... }
→ 편집기 잠금 해제
→ "상품 상세 화면 보기" 링크 표시 → /products/{productId}
→ beforeunload 이탈 경고 없음
```

---

## 접근성 계약

| 요소 | 요구사항 |
|------|---------|
| 툴바 버튼 | `<button>` 요소, `aria-label` 명시, `disabled` 상태 반영 |
| 상태 안내 | `<div role="status" aria-live="polite">` 단일 영역 |
| 내보내기 진행 | 같은 role="status" 영역에서 단계 갱신 |
| 완료/실패 포커스 | `useEffect`로 결과 메시지 또는 재시도 버튼으로 포커스 이동 |
| 캔버스 내부 | 스크린리더가 직접 읽지 못함 — 접근성 문서에 한계로 명시 (FR-027) |
