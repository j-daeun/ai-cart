# Implementation Plan: S7 상세 이미지 편집기

**Branch**: `007-canvas-editor` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/007-canvas-editor/spec.md`

## Summary

셀러가 텍스트·이미지·사각형 요소를 자유롭게 배치해 상세 이미지를 만드는 캔버스 편집기를 구현한다.
편집 화면과 내보낸 PNG가 항상 같은 방식으로 그려지도록 Konva(react-konva)를 사용하고,
드래그·크기 조절 중엔 Konva가 직접 움직이고 dragend/transformend에서만 Zustand 상태에 반영해 성능을 보장한다.
실행 취소는 불변 스냅샷(최대 50단계), 내보내기는 S4 업로드·분할 파이프라인을 재사용한다.

**구현 방식 (K11 선정안)**: Konva (react-konva) + dragend/transformend-only 상태 반영 + 불변 스냅샷 히스토리 + S4 파이프라인 재사용

## Technical Context

**Language/Version**: TypeScript 6, Node.js ≥22

**Primary Dependencies**:
- 기존: Next.js 15 (App Router), Zustand 5, TanStack Query 5, Vitest, Playwright + axe-core/playwright
- 신규 추가 (승인 필요): `konva` ^9, `react-konva` ^18

**Storage**: Supabase PostgreSQL + Supabase Storage (S4 파이프라인 그대로 재사용, 신규 테이블·API 없음)

**Testing**: Vitest (단위 — 히스토리 연산, 요소 타입 판별, 클램핑 계산), Playwright + axe-core/playwright (E2E + 접근성)

**Target Platform**: Vercel (서버 함수는 S4 API 재사용만), 모바일 크롬 우선 / iOS 사파리 핵심 흐름 확인

**Project Type**: Next.js App Router 웹 서비스 (편집기 Client Component는 `dynamic(..., { ssr: false })`로 임포트)

**Performance Goals**:
- 요소 50개 상태로 5초 드래그 시 프레임 간격 p95 ≤33ms, 100ms 초과 프레임 0개 (SC-001)
- 편집 화면과 내보낸 PNG 픽셀 차이 ≤1% (SC-002)

**Constraints**:
- Konva canvas는 SSR 불가 → 편집기 Client Component를 `dynamic(() => ..., { ssr: false })`로 임포트
- 이미지 파일은 내보내기 전까지 브라우저 안에서만 처리 (objectURL, 외부 주소 없음)
- 편집 상태는 저장하지 않음 (내보낸 이미지가 결과물)
- 편집기 진입 경로: S4 셀러 업로드 화면의 "편집기로 만들기" 링크

**Scale/Scope**: 셀러 단수 사용 (포트폴리오). 캔버스 요소 수십~100개 규모.

## Constitution Check

| 게이트 | 판단 | 근거 |
|--------|------|------|
| 기본 검사 (타입·테스트·E2E) | ✅ | Vitest 단위 + Playwright E2E (SC-003~005) |
| 성능 목표 (Core Web Vitals / 드래그 성능) | ✅ | SC-001: p95 ≤33ms, SC-002: 픽셀 차이 ≤1% |
| 접근성 (키보드, 스크린리더) | ✅ | SC-005: axe 위반 0건, FR-024~027. 캔버스 내부 스크린리더 한계는 FR-027에 명시 |
| 보안 (서비스 키 노출 없음) | ✅ | 편집기는 클라이언트 전용 편집. 내보내기 API는 S4 재사용. SELLER_UPLOAD_TOKEN은 서버·환경변수에서만 사용 |
| 범위 준수 | ✅ | spec.md 범위 외 없음. 신규 API 라우트 없음 |
| FE 몫 중심 | ✅ | 서버 작업 없음 (S4 API 재사용). 편집기 자체가 FE 작업 |

## Plan-Level Decisions

| 항목 | 확정값 | 이유 |
|------|--------|------|
| 캔버스 폰트 | Noto Sans KR (next/font/google) | 한국어 가장 보편적인 웹폰트. Next.js 내장 지원으로 CSS variable로 편집기에 주입, Konva Text에도 동일 fontFamily 적용 |
| 폰트 로딩 대기 | `document.fonts.load('16px "Noto Sans KR"')` | 편집기 초기화 시 Konva Stage 마운트 전 폰트 로딩 완료 확인. 화면-PNG 어긋남의 가장 흔한 원인 차단 (K11) |
| 편집기 인증 방식 | URL 쿼리 파라미터 `?token={SELLER_UPLOAD_TOKEN}` | S4와 동일. Server Component에서 token 비교, 불일치·UUID 형식 오류 시 `notFound()` |
| 이탈 경고 구현 | `beforeunload` 이벤트 등록 | 브라우저 새로고침·닫기·뒤로가기에서 동작. 편집기 성공 완료 후 dirty=false → 경고 없음 |
| 이미지 파일 임시 저장 | `Map<imageId, objectURL>` (모듈 수준 싱글턴) | Zustand 스냅샷 외부에 보관. 스냅샷에는 imageId만 저장 → 스냅샷 가볍게 유지 (K11) |
| 캔버스 높이 조절 수단 | 하단 드래그 그립 + 숫자 입력 필드 | 직관적 조작과 정밀 입력 모두 지원. 그립은 canvas 하단 경계에 배치 |
| 텍스트 높이 계산 | Konva Text 노드의 `height()` auto | Konva가 fontSize·width·줄바꿈을 기준으로 자동 계산. 별도 DOM 측정 불필요 |
| 요소 최소 크기 클램핑 | Transformer `boundBoxFunc`에서 8px 이하 차단 | `newBox.width < 8` / `newBox.height < 8` 체크. 텍스트 높이는 auto이므로 너비만 체크 |
| 요소 추가 위치 | 캔버스 중앙 | 겹침 없이 항상 보이는 위치로 추가. 이후 드래그로 이동 |
| 텍스트 초기값 | "텍스트 입력", fontSize 24, color "#000000" | 추가 즉시 편집 가능한 상태. 속성 패널에서 변경 |
| 사각형 초기값 | 200×100px, color "#4A90E2" | 눈에 보이는 기본 크기와 색상 |
| 이미지 초기 크기 | 원본 종횡비 유지, max 400px | 작은 이미지는 원본 크기, 큰 이미지는 400px에 맞춰 비율 축소 |

## Project Structure

### Documentation (this feature)

```text
specs/007-canvas-editor/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   └── editor-route.md  # Phase 1 output
└── tasks.md             # Phase 2 output (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── app/
│   └── seller/
│       └── products/
│           └── [id]/
│               └── editor/
│                   └── page.tsx                    # (신규) 편집기 Server Component 래퍼 (인증 + dynamic import)
├── components/
│   └── seller/
│       └── canvas-editor/
│           ├── CanvasEditor.tsx                    # (신규) 편집기 루트 Client Component (ssr: false로 임포트)
│           ├── EditorToolbar.tsx                   # (신규) 툴바 (추가·삭제·겹침 순서·실행 취소/다시 실행·내보내기)
│           ├── KonvaStage.tsx                      # (신규) Konva Stage + Layer + 요소별 노드 + Transformer
│           ├── PropertyPanel.tsx                   # (신규) 선택된 요소의 속성 편집 패널
│           ├── CanvasResizeHandle.tsx               # (신규) 캔버스 하단 높이 조절 그립
│           └── ExportOverlay.tsx                   # (신규) 내보내기 진행 상태 오버레이 + 잠금
├── lib/
│   └── canvas-editor/
│       ├── store.ts                                # (신규) Zustand 편집기 상태 (elements, canvasHeight, history, exportSession)
│       ├── imageStore.ts                           # (신규) imageId → objectURL Map (Zustand 외부)
│       ├── history.ts                              # (신규) 스냅샷 push/undo/redo 헬퍼 (순수 함수)
│       ├── exportPipeline.ts                       # (신규) PNG 생성 → S4 업로드 흐름
│       └── types.ts                                # (신규) CanvasElement, CanvasSnapshot, ExportSession 타입
└── (수정 대상 기존 파일)
    └── components/
        └── seller/
            └── detail-image/
                └── UploadForm.tsx                  # (수정) "편집기로 만들기" 링크 추가 (FR-002)
```

**Structure Decision**: Next.js App Router 단일 프로젝트. 편집기는 `components/seller/canvas-editor/` 아래 모은다. S4 API 라우트는 그대로 재사용, 신규 API 없음.

## Implementation Design

### 1. 편집기 인증 (Server Component)

```
GET /seller/products/{id}/editor?token={token}
  token !== SELLER_UPLOAD_TOKEN → notFound()
  id UUID 형식 아님 → notFound()
  상품 없음 → 오류 안내
  정상 → CanvasEditor(productId, uploadToken)를 ssr: false 동적 임포트로 렌더
```

CanvasEditor는 별도 파일에서 `export default`로 내보내고,
page.tsx에서 `const CanvasEditor = dynamic(() => import('@/components/seller/canvas-editor/CanvasEditor'), { ssr: false })`로 임포트한다.

### 2. Zustand 상태 구조

```
EditorStore {
  // 현재 캔버스 상태
  elements: CanvasElement[]       // zIndex 오름차순 정렬
  canvasHeight: number            // 초기 CANVAS_INITIAL_HEIGHT(1200)

  // UI 상태
  selectedId: string | null
  isDirty: boolean

  // 히스토리
  history: {
    past: CanvasSnapshot[]        // 최대 50개 (oldest first)
    future: CanvasSnapshot[]
  }

  // 내보내기
  exportSession: ExportSession | null
}

CanvasSnapshot = { elements: CanvasElement[], canvasHeight: number }
```

편집기 상수 (한 곳에 위치):
```typescript
// lib/canvas-editor/constants.ts
export const CANVAS_WIDTH = 860
export const CANVAS_INITIAL_HEIGHT = 1200
export const CANVAS_MIN_HEIGHT = 400
export const CANVAS_MAX_HEIGHT = 7500   // 15000px ÷ pixelRatio 2
export const ELEMENT_MIN_SIZE = 8
export const HISTORY_MAX_STEPS = 50
export const EXPORT_PIXEL_RATIO = 2
```

### 3. dragend/transformend 상태 반영 패턴

Konva 이벤트 흐름:
```
dragstart → (Konva가 직접 움직임, React 렌더링 없음)
dragend → 실제 위치 읽기 → Zustand 갱신 + 히스토리 푸시

transformstart → (Konva가 직접 변환, React 렌더링 없음)
transformend:
  newWidth  = Math.max(ELEMENT_MIN_SIZE, Math.round(node.width() * node.scaleX()))
  newHeight = Math.max(ELEMENT_MIN_SIZE, Math.round(node.height() * node.scaleY()))
  node.scale({ x: 1, y: 1 })
  node.width(newWidth)
  node.height(newHeight)
  → Zustand 갱신 (절대값으로) + 히스토리 푸시
  텍스트: width만 갱신, height는 Konva Text auto
```

### 4. 히스토리 (불변 스냅샷)

```
상수: HISTORY_MAX_STEPS = 50

pushHistory(currentSnapshot, nextSnapshot):
  past = [...past.slice(-(HISTORY_MAX_STEPS - 1)), currentSnapshot]
  future = []
  → current = nextSnapshot 적용

undo():
  if past.length === 0: return
  future = [current, ...future]
  current = past[past.length - 1]
  past = past.slice(0, -1)

redo():
  if future.length === 0: return
  past = [...past, current]
  current = future[0]
  future = future.slice(1)
```

스냅샷: `{ elements: CanvasElement[], canvasHeight: number }` — 이미지는 imageId만 저장. imageStore(objectURL Map)는 스냅샷에 포함하지 않는다.

### 5. 내보내기 흐름 (S4 파이프라인 재사용)

```
① stage.toBlob({ pixelRatio: EXPORT_PIXEL_RATIO, mimeType: 'image/png' })
   실패 (exception) → PNG 생성 실패 (FR-028)

② POST /api/seller/products/{id}/detail-image
   Body: { token, contentType: 'image/png', uploadId: session.uploadId ?? undefined }
   ← { uploadId, signedUrl }

③ PUT signedUrl (pngBlob)
   실패 → 전송 실패 (FR-029): pngBlob 보존, 같은 uploadId 유지

④ POST /api/seller/products/{id}/detail-image/process
   Body: { token, uploadId, contentType: 'image/png' }
   성공 → 편집 상태 초기화, isDirty = false, 상품 상세 링크 표시 (FR-033)
   code=height_exceeded/file_problem → 파일 문제 (FR-031): 버그로 간주, 재시도 없음
   code=processing_error/storage_error/db_error → 처리 실패 (FR-030)
```

ExportSession 상태 전환:
```
null → { stage: 'generating', pngBlob: null, uploadId: null, ... }
  → { stage: 'uploading', pngBlob: Blob, uploadId: null, ... }
  → { stage: 'processing', pngBlob: Blob, uploadId: string, ... }
  → { stage: 'done', ... }   또는   { stage: 'failed', failureType, errorHint }
```

실패 후 편집 변경 시: `pngBlob = null` (다음 재시도는 ①부터 재시작, FR-032).

### 6. Transformer 요소별 설정

| 요소 | enabledAnchors | keepRatio | boundBoxFunc |
|------|---------------|-----------|--------------|
| 사각형 | 8개 모두 | false | width/height ≥ 8px |
| 이미지 | top-left, top-right, bottom-left, bottom-right | true | width/height ≥ 8px |
| 텍스트 | middle-left, middle-right | false | width ≥ 8px, height = oldBox.height (불변) |

### 7. 접근성

- 툴바 버튼: 모두 `<button>` 요소, `aria-label` 명시, `disabled` prop으로 상태 반영
- 상태 변화 안내: `<div role="status" aria-live="polite">` 단일 영역, 요소 선택·추가·삭제·속성 변경·순서 변경·내보내기 단계 모두 이 영역에 갱신 (FR-026, FR-034)
- 완료/실패 시 포커스 이동: `useEffect` + `ref.current?.focus()` (FR-034)
- 캔버스 내부 요소 스크린리더 한계: 접근성 문서에 명시 (FR-027)

## 비교 대안 (나중에, 선택)

DOM + CSS 절대 위치 방식 (내보낼 때 html-to-image 사용). 텍스트 편집이 쉬운 반면 폰트·외부 이미지 처리로 화면과 PNG가 어긋날 수 있어 K11에서 기각.
