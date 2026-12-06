# Canvas Editor (S7) — 개발 로그

> **목적**: 캔버스 편집기의 완료된 작업, 버그 수정, 계획 중인 기능을 추적하는 영구 기록.
> Claude의 플랜 파일(`~/.claude/plans/cozy-honking-galaxy.md`)과 역할 분리:
> - **이 파일**: 커밋 추적, 사람이 읽는 변경 이력 (요약)
> - **플랜 파일**: 세션 단위 상세 구현 계획 (구현 중 Claude가 관리)

---

## 완료된 작업

### 초기 빌드 (T1–T16)

| 태스크 | 내용 |
|--------|------|
| T1 | `types.ts`: TextSpan, CircleElement, StarElement 추가. `constants.ts`: TEXT_LINE_HEIGHT_RATIO |
| T2 | `store.ts`: addCircle, addStar, replaceElementImage 액션 추가 |
| T3 | `Toast.tsx`: 상단 중앙 토스트 컴포넌트 (3초 자동 소멸) |
| T4 | `ContextMenu.tsx`: 삭제·앞뒤·맨앞뒤 우클릭 메뉴 |
| T5 | `LeftPanel.tsx`: 텍스트/이미지/도형 추가 허브 (접기·펼치기) |
| T6 | `EditorToolbar.tsx`: 상품명·상세보기 링크·되돌리기·다시실행·저장 레이아웃으로 개편 |
| T7 | `KonvaStage.tsx`: Circle(Ellipse)·Star 도형 노드 추가 |
| T8 | `KonvaStage.tsx`: 우클릭 → ContextMenu 연결 |
| T9 | `KonvaStage.tsx`: Rich text 렌더링 — `layoutSpans()` 함수, Span 배열 → Konva Text 그룹 |
| T10 | `KonvaStage.tsx`: 더블클릭 인라인 편집 (`editingId` props, Group visible 토글) |
| T11 | `PropertyPanel.tsx`: HexColorField (Hex 직접 입력, RGB 거부 → Toast), 이미지 교체 버튼 |
| T12 | `PropertyPanel.tsx`: 텍스트 스타일 패널 (fontWeight 셀렉터, B/I/U/S 버튼, 편집모드 연동) |
| T13 | `CanvasEditor.tsx`: LeftPanel·PropertyPanel·Toast·ContentEditable overlay 통합 레이아웃 |
| T14 | `page.tsx`: productName prop 전달 |
| T15 | E2E 테스트 셀렉터 업데이트 (버튼명·위치 변경 반영) |
| T16 | tsc + unit test + build 최종 검증 |

### 버그 수정 (Post-build)

| 번호 | 파일 | 내용 |
|------|------|------|
| Bug1 | `KonvaStage.tsx` | 텍스트 요소 클릭/드래그 불가 — 투명 배경 Rect에 `hitFunc` 추가 |
| Bug2 | `CanvasEditor.tsx` | 드래그 후 되돌리기 위치 불복원 — `_pushHistory()` 순서 교정 (드래그 전 스냅샷) |

### 개선 (Post-build)

| 번호 | 파일 | 내용 |
|------|------|------|
| Imp1 | `EditorToolbar.tsx` | 상단바 'AI Cart' 로고 + 구분선 추가 |
| Imp2 | `LeftPanel.tsx`, `CanvasEditor.tsx` | 도형 미리보기 색상 회색(#9ca3af), 배경박스 제거 |
| Imp3 | `LeftPanel.tsx` | 사각형 미리보기 border-radius 제거 |
| Imp4 | `PropertyPanel.tsx`, `globals.css` | 색상 컬러피커 액자 프레임 제거 (pseudo-element CSS) |

---

## 진행 중 / 계획됨

### 텍스트 편집 버그 수정 + 정렬 기능

| 항목 | 대상 파일 | 내용 |
|------|-----------|------|
| Bug — 서식 차이 | `KonvaStage.tsx` | `element.fontWeight`가 Konva Text 렌더링에 미반영 → `fontStyle` 계산 수정 |
| Bug — 패널 클릭 blur | `PropertyPanel.tsx` | B/I/U/S 외 나머지 컨트롤 클릭 시 편집 모드 이탈 → `<aside onMouseDown>` blur 방지 |
| Imp — 텍스트 정렬 | `types.ts`, `KonvaStage.tsx`, `CanvasEditor.tsx`, `PropertyPanel.tsx` | `align?: 'left' \| 'center' \| 'right'` 추가, L/C/R 버튼 |

### 복사·붙여넣기·복제·다중선택·마킹선택

선택 모델을 `selectedId: string | null` → `selectedIds: string[]`로 변경하는 것이 핵심.

| 항목 | 대상 파일 | 내용 |
|------|-----------|------|
| 선택 모델 변경 | `store.ts` | `selectedIds: string[]`, `addElements`, `deleteElements` 추가 |
| Ctrl+C / Ctrl+V | `CanvasEditor.tsx` | clipboard local state, 이미지 복사 시 새 imageId 생성 |
| Ctrl+D / 우클릭 복제 | `CanvasEditor.tsx`, `ContextMenu.tsx` | `pasteElements()` 헬퍼, ContextMenu에 "복제" 항목 추가 |
| Shift+클릭 다중선택 | `KonvaStage.tsx`, `CanvasEditor.tsx` | `onSelect(id, shiftKey)`, 토글 로직 |
| 다중선택 함께 드래그 | `KonvaStage.tsx` | `onDragMove` Konva imperativeAPI로 실시간 위치 동기, `onMultiDragEnd` |
| 마킹(marquee) 선택 | `KonvaStage.tsx` | Stage 빈 영역 드래그 → 점선 Rect → mouseup 시 교차 요소 다중선택 |
| 다중선택 속성 패널 | `PropertyPanel.tsx`, `CanvasEditor.tsx` | `elements[]` 배열 처리, 타입별 패널 쌓기, `targetType` 필터 업데이트 |

---

## 아키텍처 결정 사항

| 결정 | 이유 |
|------|------|
| Konva Group + 여러 Text 노드로 Rich text 렌더링 | Konva Text 단일 스타일 한계 → Span 배열 직접 레이아웃 |
| `layoutSpans()` — canvas 2D measureText로 너비 측정 | CSS 렌더링과 동일한 폰트 메트릭 사용 가능 |
| contentEditable overlay (편집 모드) | textarea는 Noto Sans KR 렌더링 불일치; contentEditable이 Konva와 동일한 폰트 환경 |
| `selectedId` → `selectedIds` store 레벨 변경 | undo/redo snapshot에 선택 상태 미포함 (기존 동작 유지), store 집중화 |
| 다중 드래그: DragMove imperativeAPI | React 상태 업데이트 없이 60fps 실시간 동기; dragEnd에서만 commit |
| Marquee: `marqueeJustCompleted` ref로 onClick 충돌 방지 | mouseUp 후 onClick이 선택 해제하는 것을 방지하는 단순한 패턴 |

---

## 파일 구조 (canvas-editor 관련)

```
src/
  lib/canvas-editor/
    types.ts          — CanvasElement, TextSpan, ExportSession 타입
    store.ts          — Zustand 에디터 스토어
    history.ts        — undo/redo push/pop 헬퍼
    imageStore.ts     — Object URL 맵, addImage/removeImage/replaceImage
    constants.ts      — CANVAS_WIDTH, TEXT_LINE_HEIGHT_RATIO 등
    exportPipeline.ts — Konva toBlob → Supabase Storage → S4 처리 파이프라인

  components/seller/canvas-editor/
    CanvasEditor.tsx  — 편집기 루트 클라이언트 컴포넌트
    KonvaStage.tsx    — Konva Stage + 모든 ElementNode + 레이아웃 헬퍼
    EditorToolbar.tsx — 상단바 (로고·상품명·되돌리기·저장)
    LeftPanel.tsx     — 요소 추가 허브 (텍스트·이미지·도형)
    PropertyPanel.tsx — 선택 요소 속성 편집 우측 패널
    ContextMenu.tsx   — 우클릭 메뉴 (삭제·복제·앞뒤순서)
    Toast.tsx         — 상단 토스트 알림
    ExportOverlay.tsx — 저장 진행 오버레이
    CanvasResizeHandle.tsx — 캔버스 높이 조절 핸들

  app/seller/products/[id]/editor/
    page.tsx          — /seller/products/:id/editor 라우트
```
