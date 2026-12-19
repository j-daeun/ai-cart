# Data Model: S7 상세 이미지 편집기

**Branch**: `007-canvas-editor` | **Date**: 2026-12-05

이 편집기는 신규 DB 테이블을 추가하지 않는다. 모든 편집 상태는 브라우저 메모리 안에만 존재하며, 내보낸 PNG가 S4 파이프라인을 통해 DB에 저장된다.

---

## 1. 편집기 상수

```typescript
// lib/canvas-editor/constants.ts

export const CANVAS_WIDTH          = 860   // px, 고정 (FR-003)
export const CANVAS_INITIAL_HEIGHT = 1200  // px (FR-004)
export const CANVAS_MIN_HEIGHT     = 400   // px (FR-004)
export const CANVAS_MAX_HEIGHT     = 7500  // px = S4 MAX_HEIGHT(15000) ÷ EXPORT_PIXEL_RATIO(2) (FR-004)
export const ELEMENT_MIN_SIZE      = 8     // px (FR-037)
export const HISTORY_MAX_STEPS     = 50    // 단계 (FR-016)
export const EXPORT_PIXEL_RATIO    = 2     // PNG 내보내기 해상도 배율 (FR-019)
```

---

## 2. 요소 (Element) 타입

```typescript
// lib/canvas-editor/types.ts

/** 모든 요소에 공통되는 필드 */
interface ElementBase {
  id: string           // crypto.randomUUID()
  x: number            // 캔버스 내 절대 위치 (px)
  y: number
  width: number        // 절대 픽셀값 (≥ ELEMENT_MIN_SIZE). 텍스트는 글상자 너비
  height: number       // 절대 픽셀값 (≥ ELEMENT_MIN_SIZE). 텍스트는 Konva auto 계산 후 갱신
  rotation: number     // 기본 0 (회전 기능은 이번 범위 밖)
  zIndex: number       // 겹침 순서. 낮을수록 뒤에 위치
}

/** 텍스트 요소 */
export interface TextElement extends ElementBase {
  type: 'text'
  content: string      // 텍스트 내용
  fontSize: number     // px
  color: string        // CSS 색상 hex (예: "#000000")
}

/** 이미지 요소 */
export interface ImageElement extends ElementBase {
  type: 'image'
  imageId: string      // imageStore의 키. 스냅샷에는 ID만 저장
  aspectRatio: number  // originalWidth / originalHeight (비율 잠금용)
}

/** 사각형 요소 */
export interface RectElement extends ElementBase {
  type: 'rect'
  color: string        // CSS 색상 hex (예: "#4A90E2")
}

export type CanvasElement = TextElement | ImageElement | RectElement
```

---

## 3. 캔버스 스냅샷 (히스토리 단위)

```typescript
export interface CanvasSnapshot {
  elements: CanvasElement[]  // 요소 배열 전체 (deepcopy)
  canvasHeight: number
}
```

이미지 objectURL은 스냅샷에 포함하지 않는다. `imageStore` Map에 별도 보관.

---

## 4. 내보내기 세션

```typescript
export type ExportStage =
  | 'generating'    // PNG 생성 중 (stage.toBlob)
  | 'uploading'     // Supabase Storage PUT 중
  | 'processing'    // S4 분할·변환 처리 중
  | 'done'          // 완료
  | 'failed'        // 실패

export type ExportFailureType =
  | 'png_generation'  // stage.toBlob 실패 (FR-028)
  | 'transfer'        // PUT 실패 (FR-029)
  | 'processing'      // process API 실패 (FR-030)
  | 'file_problem'    // height_exceeded / file_problem (FR-031)

export interface ExportSession {
  stage: ExportStage
  pngBlob: Blob | null       // 생성 완료 후 보관 (실패 후 편집 변경 시 null로)
  uploadId: string | null    // 발급 후 보관 (재시도 시 재사용)
  failureType: ExportFailureType | null
  errorHint: string | null   // 사용자에게 표시할 힌트 (예: "높이를 줄여 다시 시도")
}
```

---

## 5. Zustand 스토어 타입

```typescript
// lib/canvas-editor/store.ts

export interface EditorState {
  // 현재 캔버스
  elements: CanvasElement[]
  canvasHeight: number

  // 선택
  selectedId: string | null

  // 변경 여부 (이탈 경고 판단)
  isDirty: boolean

  // 히스토리
  history: {
    past: CanvasSnapshot[]    // oldest first. 최대 HISTORY_MAX_STEPS개
    future: CanvasSnapshot[]
  }

  // 내보내기
  exportSession: ExportSession | null
}
```

---

## 6. 이미지 저장소 (Zustand 외부)

```typescript
// lib/canvas-editor/imageStore.ts

/** imageId → objectURL 맵. 편집기 언마운트 시 revokeObjectURL 처리 */
const imageMap = new Map<string, string>()

export function addImage(imageId: string, objectUrl: string): void {
  imageMap.set(imageId, objectUrl)
}

export function getImageUrl(imageId: string): string | undefined {
  return imageMap.get(imageId)
}

export function removeImage(imageId: string): void {
  const url = imageMap.get(imageId)
  if (url) URL.revokeObjectURL(url)
  imageMap.delete(imageId)
}

export function clearImages(): void {
  for (const url of imageMap.values()) URL.revokeObjectURL(url)
  imageMap.clear()
}
```

---

## 7. 상태 전환 다이어그램

### 편집기 전체 (isDirty / exportSession)

```
초기: isDirty=false, exportSession=null
  편집 완료 동작 → isDirty=true
  내보내기 시작 → exportSession.stage='generating'
  내보내기 완료 → isDirty=false, exportSession.stage='done'
  내보내기 실패 → exportSession.stage='failed'
  실패 후 편집 → exportSession.pngBlob=null
```

### ExportSession 단계 전환

```
null
  → 내보내기 시작: { stage: 'generating', pngBlob: null, uploadId: null, ... }
    → toBlob 성공: { stage: 'uploading', pngBlob: Blob, ... }
      → PUT 성공: { stage: 'processing', uploadId: string, ... }
        → process 성공: { stage: 'done', ... }
        → process 실패(처리): { stage: 'failed', failureType: 'processing' }
        → process 실패(파일): { stage: 'failed', failureType: 'file_problem' }
      → PUT 실패: { stage: 'failed', failureType: 'transfer' }
        → 재시도: { stage: 'uploading', pngBlob: 보존된 Blob, uploadId: 보존된 ID }
    → toBlob 실패: { stage: 'failed', failureType: 'png_generation' }
      → 재시도: { stage: 'generating', pngBlob: null, ... }
```

---

## 8. DB 변경 없음 — S4 테이블 그대로 사용

편집기에서 내보낸 PNG는 S4와 동일한 흐름으로:
- `image_chunks` 테이블에 조각 메타데이터 저장
- `products.active_upload_id` 갱신

신규 테이블·컬럼·마이그레이션 없음.

---

## 9. 접근성 상태 텍스트 예시 (role="status" 갱신 내용)

| 이벤트 | 메시지 예시 |
|--------|------------|
| 요소 선택 | "텍스트 선택됨" |
| 요소 추가 | "텍스트 추가됨" |
| 요소 삭제 | "이미지 삭제됨" |
| 속성 변경 | "텍스트 색상 변경됨" |
| 겹침 순서 변경 | "앞으로 이동됨" |
| 실행 취소 | "취소됨" |
| 다시 실행 | "다시 실행됨" |
| 내보내기 — 이미지 만드는 중 | "이미지를 만드는 중입니다..." |
| 내보내기 — 올리는 중 | "이미지를 올리는 중입니다..." |
| 내보내기 — 처리 중 | "이미지를 처리하는 중입니다..." |
| 내보내기 — 완료 | "내보내기 완료! 상품 상세 화면에서 확인하세요." |
| 내보내기 — 실패 | "내보내기 실패. 다시 시도해주세요." |
