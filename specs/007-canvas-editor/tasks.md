# Tasks: S7 상세 이미지 편집기

**Input**: Design documents from `specs/007-canvas-editor/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/editor-route.md, quickstart.md

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: 다른 파일, 완료되지 않은 태스크에 의존하지 않아 병렬 실행 가능
- **[Story]**: 해당 태스크가 속한 사용자 스토리 (US1~US4)

---

## Phase 1: Setup (공유 기반)

**Purpose**: 라이브러리 설치, 타입·상수 정의, 편집기 상태 기반 구축

- [x] T001 Install konva, react-konva: `npm install konva react-konva` (plan.md Technical Context 신규 의존성)
- [x] T002 [P] Create `src/lib/canvas-editor/constants.ts` — CANVAS_WIDTH=860, CANVAS_INITIAL_HEIGHT=1200, CANVAS_MIN_HEIGHT=400, CANVAS_MAX_HEIGHT=7500, ELEMENT_MIN_SIZE=8, HISTORY_MAX_STEPS=50, EXPORT_PIXEL_RATIO=2 (data-model.md §1)
- [x] T003 [P] Create `src/lib/canvas-editor/types.ts` — ElementBase, TextElement, ImageElement, RectElement, CanvasElement, CanvasSnapshot, ExportStage, ExportFailureType, ExportSession (data-model.md §2~5)
- [x] T004 [P] Create `src/lib/canvas-editor/imageStore.ts` — Map<imageId, objectURL>, addImage / getImageUrl / removeImage / clearImages (data-model.md §6)
- [x] T005 [P] Create `src/lib/canvas-editor/history.ts` — 순수 함수 pushHistory(past, current, next): past 슬라이스 최대 HISTORY_MAX_STEPS-1개 유지, future 초기화 / undo(past, current, future): past 마지막 → current, 나머지 future 앞으로 / redo(past, current, future): future 첫 → current, past 뒤로 (data-model.md §4)
- [x] T006 Create `src/lib/canvas-editor/store.ts` — Zustand EditorStore (elements, canvasHeight, selectedId, isDirty, history, exportSession) + 뼈대 액션 정의 (data-model.md §5, depends on T002, T003, T004, T005)
- [x] T007 [P] Add Noto Sans KR font to `src/app/layout.tsx` via `next/font/google` — CSS variable `--font-noto-sans-kr` 설정 (plan.md Plan-Level Decisions §캔버스 폰트)

---

## Phase 2: Foundational (편집기 진입·기본 렌더링)

**Purpose**: 편집기 페이지 인증, Client Component 뼈대, Konva Stage 기본 렌더링 — 모든 사용자 스토리의 전제

**⚠️ CRITICAL**: 이 페이즈 완료 전에는 어떤 사용자 스토리 작업도 시작할 수 없다

- [x] T008 Create `src/app/seller/products/[id]/editor/page.tsx` — Server Component; token 불일치·UUID 형식 오류 시 `notFound()`, 상품 없음 시 오류 안내; 정상 시 `dynamic(() => import('.../CanvasEditor'), { ssr: false })`로 렌더 (contracts/editor-route.md §편집기 페이지)
- [x] T009 Add "편집기로 만들기" link to `src/components/seller/detail-image/UploadForm.tsx` — `/seller/products/{productId}/editor?token={uploadToken}` 링크 추가 (FR-002)
- [x] T010 Create `src/components/seller/canvas-editor/CanvasEditor.tsx` — Client Component; 최외곽 컨테이너는 `position: fixed; inset: 0; background: white; z-index: 50; overflow-y: auto`로 루트 레이아웃의 `max-w-[480px]` 제약을 탈출 (860px 캔버스 필요); `document.fonts.load('16px "Noto Sans KR"')` 대기 후 편집기 렌더; store 초기화; 언마운트 시 `clearImages()` 호출 (objectURL 메모리 정리) (plan.md §Implementation Design 1, research.md §4, data-model.md §6)
- [x] T011 Create `src/components/seller/canvas-editor/KonvaStage.tsx` — Konva Stage(width=CANVAS_WIDTH, height=canvasHeight) + Layer; 빈 캔버스 렌더 (plan.md §Project Structure)

**Checkpoint**: 편집기 페이지 진입 가능, 빈 캔버스 표시

---

## Phase 3: User Story 1 — 셀러가 편집기에서 상세 이미지를 직접 만든다 (필수/MVP)

**Goal**: 텍스트·이미지·사각형 요소 추가·편집·드래그·크기 조절·겹침 순서·삭제, 내보내기 완성

**Independent Test**: `quickstart.md §시나리오 7` — 텍스트·이미지·사각형을 1개씩 추가, 위치/크기 조절, 내보내기 실행, 상품 상세 화면에 이미지 표시 확인

### Implementation

- [x] T012 [P] [US1] Create `src/components/seller/canvas-editor/EditorToolbar.tsx` — 버튼 UI 골격: 텍스트 추가·이미지 추가·사각형 추가·삭제·앞으로·뒤로·맨 앞·맨 뒤·실행 취소·다시 실행·내보내기; `disabled` prop 연결 (plan.md §Project Structure)
- [x] T013 [P] [US1] Implement element rendering in `src/components/seller/canvas-editor/KonvaStage.tsx` — elements 배열을 zIndex 순으로 Konva Rect/Text/Image 노드로 렌더; fontFamily="Noto Sans KR"; Transformer 컴포넌트 추가 (FR-006~008, plan.md §6)
- [x] T014 [US1] Implement element selection in `src/components/seller/canvas-editor/KonvaStage.tsx` + `src/lib/canvas-editor/store.ts` — 요소 클릭 시 selectedId 갱신, 빈 영역 클릭 시 null; Transformer가 선택된 요소에 붙음 (FR-009)
- [x] T015 [US1] Implement drag in `src/components/seller/canvas-editor/KonvaStage.tsx` + `src/lib/canvas-editor/store.ts` — `draggable={true}` 설정; `onDragEnd`에서 `node.x(), node.y()` 읽어 Zustand 갱신 + pushHistory 호출; isDirty=true (FR-010, plan.md §3)
- [x] T016 [US1] Implement Transformer per element type in `src/components/seller/canvas-editor/KonvaStage.tsx` + `src/lib/canvas-editor/store.ts` — 사각형: enabledAnchors 8개 keepRatio=false; 이미지: 모서리 4개 keepRatio=true; 텍스트: middle-left·middle-right keepRatio=false boundBoxFunc으로 height 불변; `onTransformEnd`에서 scale 정규화(절대값으로 환산, node.scale({x:1,y:1}) 리셋) + min(ELEMENT_MIN_SIZE) 클램핑 + Zustand 갱신 + pushHistory; isDirty=true (FR-011, FR-037, FR-038, plan.md §6)
- [x] T017 [US1] Implement element add actions in `src/lib/canvas-editor/store.ts` + `src/components/seller/canvas-editor/EditorToolbar.tsx` — 텍스트: content="텍스트 입력" fontSize=24 color="#000000"; 사각형: 200×100 color="#4A90E2"; 이미지: file input → objectURL → imageStore 등록 → ImageElement 추가; 모두 캔버스 중앙에 추가 + pushHistory + isDirty=true (FR-006, FR-007, FR-008, plan.md §Plan-Level Decisions)
- [x] T018 [US1] Implement element delete (toolbar button) in `src/lib/canvas-editor/store.ts` + `src/components/seller/canvas-editor/EditorToolbar.tsx` — 선택 요소 제거 + imageStore.removeImage (이미지 요소일 경우) + pushHistory + isDirty=true (FR-015 toolbar path)
- [x] T019 [P] [US1] Create `src/components/seller/canvas-editor/PropertyPanel.tsx` — selectedId가 TextElement이면 content·fontSize·color 편집 input 표시; RectElement이면 color 편집; 각 필드 blur/Enter 확정 시 Zustand 갱신 + pushHistory + isDirty=true (FR-012, FR-013)
- [x] T020 [US1] Implement z-order change actions in `src/lib/canvas-editor/store.ts` + `src/components/seller/canvas-editor/EditorToolbar.tsx` — bringForward / sendBackward / bringToFront / sendToBack: zIndex 재계산 + pushHistory + isDirty=true (FR-014)
- [x] T021 [US1] Create `src/components/seller/canvas-editor/CanvasResizeHandle.tsx` — 캔버스 하단 드래그 그립(onMouseDown/onMouseMove/onMouseUp) + 숫자 입력 필드; CANVAS_MIN_HEIGHT~CANVAS_MAX_HEIGHT 범위 클램핑; 높이 축소로 요소가 캔버스 밖으로 나가면 경고 안내; 변경 완료 시 store 갱신 + pushHistory + isDirty=true (FR-004, FR-005)
- [x] T022 [US1] Create `src/lib/canvas-editor/exportPipeline.ts` — `stage.toBlob({ pixelRatio: EXPORT_PIXEL_RATIO, mimeType: 'image/png' })` → POST `/api/seller/products/{id}/detail-image` → PUT signedUrl → POST `/api/seller/products/{id}/detail-image/process`; ExportSession 단계별 상태 갱신 콜백; pngBlob 보존(전송 실패 재시도용); uploadId 보존(처리 실패 재시도용) (FR-019~021, FR-028~033, contracts/editor-route.md §재시도 흐름)
- [x] T023 [US1] Create `src/components/seller/canvas-editor/ExportOverlay.tsx` — `exportSession.stage ∈ {'generating','uploading','processing'}` 시 오버레이 표시; role="status" 단계 메시지 갱신; 완료 시 포커스 → 상품 상세 링크; 실패 시 포커스 → 재시도 버튼; 재시도 버튼: PNG 생성 실패(①부터), 전송 실패(②부터), 처리 실패(④부터), 파일 문제(재시도 없음) (FR-028~034, data-model.md §9)
- [x] T024 [US1] Integrate export in `src/components/seller/canvas-editor/CanvasEditor.tsx` — EditorToolbar 내보내기 버튼 → exportPipeline 호출; isLocked 계산 → Toolbar disabled + KonvaStage listening={false} + keydown 차단; 빈 캔버스 체크(FR-022); isDirty=false + exportSession 성공 처리 (FR-035, FR-036, plan.md §Implementation Design 7)

### E2E Tests

- [x] T025 [P] [US1] Create `tests/e2e/s7-entry.spec.ts` — 편집기 진입: 토큰 정상·불일치, 초기 캔버스(860×1200), 요소 0개, 실행 취소·다시 실행 비활성 (spec.md US1 Scenario 1, FR-001~004)
- [x] T026 [P] [US1] Create `tests/e2e/s7-edit.spec.ts` — 텍스트·이미지·사각형 추가, 드래그 위치 반영, 속성 패널 편집·즉시 반영, 겹침 순서 변경 (spec.md US1 Scenarios 2~9)
- [x] T027 [P] [US1] Create `tests/e2e/s7-resize.spec.ts` — 이미지 모서리 드래그→비율 유지, 텍스트 너비 변경→줄바꿈·글자 크기 불변, 크기 조절→실행 취소→원래 크기, 최소 크기(8px) 미만 불가 (SC-003 ⑦⑧⑨⑩)
- [x] T028 [P] [US1] Create `tests/e2e/s7-export.spec.ts` — 내보내기 E2E: 진행 단계 role="status" 갱신, 편집기 잠금(버튼·단축키·드래그 비동작), 연타해도 업로드 1회, 완료 후 잠금 해제·상세 링크 표시, S4 파이프라인 거쳐 상품 상세에 이미지 표시 (SC-004, SC-003 ④⑤⑥)
- [x] T029 [US1] Create `tests/e2e/s7-export-errors.spec.ts` — PNG 생성 실패 주입→편집 상태 유지·재시도 성공, 전송 실패 주입→기존 PNG 재사용·조각 1세트 생성, 실패 후 편집 변경→재시도 시 새 PNG 사용, 처리 실패 재시도 (SC-003 ①②③)

**Checkpoint**: US1 완성 — 편집기 전체 흐름(추가·편집·내보내기)이 독립적으로 동작·검증됨

---

## Phase 4: User Story 2 — 셀러가 편집 내용을 취소하거나 다시 실행한다 (필수)

**Goal**: Ctrl+Z / Ctrl+Shift+Z + 툴바 버튼으로 최대 50단계 되돌리기·다시 실행

**Independent Test**: `quickstart.md §시나리오 4` — 요소 추가·이동·삭제 후 Ctrl+Z 단계별 복원, Ctrl+Shift+Z 단계별 복원

### Implementation

- [x] T030 [US2] Add undo/redo actions to `src/lib/canvas-editor/store.ts` — `undo()`: history.ts undo 호출 → elements/canvasHeight 적용; `redo()`: history.ts redo 호출 → 적용; 취소/다시 실행 가능 여부 계산(past.length>0, future.length>0) (FR-016, FR-017, plan.md §4)
- [x] T031 [US2] Implement undo/redo UI in `src/components/seller/canvas-editor/EditorToolbar.tsx` + keydown handlers in `src/components/seller/canvas-editor/CanvasEditor.tsx` — 실행 취소·다시 실행 버튼: `disabled={!canUndo}`/`disabled={!canRedo}`; Ctrl+Z → undo(); Ctrl+Shift+Z → redo(); isLocked 중엔 단축키 차단 (FR-016~018, FR-035)

### E2E Tests

- [x] T032 [US2] Create `tests/e2e/s7-undo-redo.spec.ts` — 단계별 취소(3개 동작→3번 Ctrl+Z→빈 캔버스), Ctrl+Shift+Z 복원, 50단계 초과 시 가장 오래된 단계 버려짐, 취소 후 새 편집→다시 실행 목록 초기화 (spec.md US2 Scenarios 1~5, SC-003)

**Checkpoint**: US1+US2 완성 — 되돌리기가 모든 편집 동작에서 정상 동작

---

## Phase 5: User Story 3 — 셀러가 편집 내용을 잃지 않도록 경고를 받는다 (보조)

**Goal**: 편집 중 이탈 시 `beforeunload` 경고, 내보내기 완료 후 경고 없음

**Independent Test**: `quickstart.md §시나리오 6` — 요소 추가 후 새로고침 시 경고 표시, 경고 취소 시 편집기 유지

### Implementation

- [x] T033 [US3] Implement `beforeunload` leave warning in `src/components/seller/canvas-editor/CanvasEditor.tsx` — `isDirty || (exportSession && stage not in {done,failed})` 시 `e.preventDefault()`; isDirty=false + exportSession.stage='done' 시 경고 없음 (FR-023, research.md §6)

### E2E Tests

- [x] T034 [US3] Create `tests/e2e/s7-leave-warning.spec.ts` — 편집 내용 있을 때 새로고침 경고 표시, 초기 빈 상태·내보내기 완료 후 경고 없음 (spec.md US3 Scenarios 1~3)

**Checkpoint**: US1+US2+US3 완성 — 의도치 않은 편집 내용 손실 방지

---

## Phase 6: User Story 4 — 키보드로 편집기를 조작한다 (보조)

**Goal**: 모든 툴바 버튼 키보드 조작, 방향키 요소 이동, Delete 삭제, 스크린리더 상태 안내

**Independent Test**: `quickstart.md §시나리오 9` — Tab으로 모든 버튼 포커스, Enter/Space 활성화, axe 위반 0건

### Implementation

- [x] T035 [P] [US4] Add `aria-label` to all toolbar buttons + `aria-disabled` state in `src/components/seller/canvas-editor/EditorToolbar.tsx` — 각 버튼에 의미 있는 aria-label; `disabled` 상태를 `aria-disabled`로도 표현 (FR-024)
- [x] T036 [P] [US4] Add `role="status"` region + all state change messages in `src/components/seller/canvas-editor/CanvasEditor.tsx` — 단일 `<div role="status" aria-live="polite">` 영역; 요소 선택·추가·삭제·속성 변경·순서 변경·실행 취소·다시 실행·내보내기 단계별 메시지 갱신 (FR-026, FR-034, data-model.md §9)
- [x] T037 [US4] Implement arrow key element movement in `src/components/seller/canvas-editor/CanvasEditor.tsx` keydown handler — selectedId 있고 isLocked=false 시: ArrowLeft→x-1, ArrowRight→x+1, ArrowUp→y-1, ArrowDown→y+1; Zustand 갱신; 키다운마다 위치만 갱신, keyup 후 300ms debounce로 pushHistory 1단계 (연속 이동을 1단계로 취소 가능) (FR-025)
- [x] T038 [US4] Implement Delete key element deletion in `src/components/seller/canvas-editor/CanvasEditor.tsx` keydown handler — selectedId 있고 isLocked=false 시 Delete → 삭제 + pushHistory + isDirty=true (FR-015 keyboard path)
- [x] T039 [US4] Create `docs/canvas-editor-accessibility.md` — Konva canvas 내 요소는 스크린리더가 직접 읽지 못하는 알려진 한계 명시, 대안(role="status" 상태 안내) 설명 (FR-027)

### E2E Tests

- [x] T040 [US4] Create `tests/e2e/s7-accessibility.spec.ts` — Tab 이동으로 모든 툴바 버튼 포커스, Enter/Space 활성화, 방향키 1px 이동, Delete 삭제, role="status" 메시지 갱신, axe-core 접근성 위반 0건 (spec.md US4 Scenarios 1~5, SC-005)

**Checkpoint**: US1+US2+US3+US4 완성 — 키보드 완전 조작 가능

---

## Final Phase: Polish & Cross-Cutting

**Purpose**: 단위 테스트, 화면-PNG 픽셀 차이 E2E, 전체 검증 실행

- [x] T041 [P] Create `tests/unit/canvas-editor/history.test.ts` — pushHistory 50단계 경계(51번째 추가 시 가장 오래된 단계 제거), undo/redo 첫·마지막 단계 경계, 취소 후 새 동작 시 future 초기화, 빈 past에서 undo 무동작 (spec.md FR-016 Scenario 3~4)
- [x] T042 [P] Create `tests/e2e/s7-pixel-diff.spec.ts` — 텍스트·이미지·사각형 고정 배치 → 편집기 화면 스크린샷 vs `stage.toBlob({ pixelRatio: 2 })` PNG 픽셀 차이 비율 ≤1% 검증 (SC-002)
- [x] T043 Run full verification: `npx tsc --noEmit` + `npm run test` + `npm run build` + `npm run test:e2e` — 모든 검사 통과 확인

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 즉시 시작 가능
- **Foundational (Phase 2)**: Phase 1 완료 후 → 모든 US 차단
- **US1 (Phase 3)**: Phase 2 완료 후 시작
- **US2 (Phase 4)**: US1 구현 완료 후 (store actions에 pushHistory 포함된 상태)
- **US3 (Phase 5)**: Phase 2 완료 후 독립 가능 (isDirty만 필요). 실용적으로는 US1 이후
- **US4 (Phase 6)**: Phase 2 완료 후 독립 가능. 실용적으로는 US1~US3 이후
- **Polish (Final)**: 모든 US 완료 후

### User Story Dependencies

- **US1**: Phase 2 완료 후 — 의존 US 없음
- **US2**: US1 완료 후 — store actions에서 pushHistory가 쌓인 상태 필요
- **US3**: Phase 2 완료 후 — isDirty만 필요, 독립적
- **US4**: Phase 2 완료 후 — 독립적 (접근성은 별도 레이어)

### Within Each Phase

- 같은 Phase에서 [P] 태스크는 병렬 실행 가능
- T013(렌더링)은 T014(선택) 전에 완료 필요
- T014(선택)는 T015(드래그)·T016(크기조절)·T018(삭제)·T020(z-order) 전에 필요
- T022(exportPipeline)는 T023(ExportOverlay) 전에 필요
- T023(ExportOverlay)는 T024(CanvasEditor 통합) 전에 필요

---

## Parallel Example: Phase 3 US1

```text
# 병렬 시작 가능 태스크 (다른 파일, 의존성 없음):
T012: EditorToolbar.tsx 뼈대
T013: KonvaStage element 렌더링

# T013 완료 후 순차:
T014: 요소 선택 → T015: 드래그 → T016: 크기 조절
T014 완료 후 병렬:
  T017: 요소 추가 액션
  T018: 요소 삭제 (toolbar)
  T019: PropertyPanel.tsx
  T020: z-order 액션

# T017~T020 완료 후:
T021: CanvasResizeHandle.tsx
T022: exportPipeline.ts → T023: ExportOverlay.tsx → T024: CanvasEditor 통합

# 구현 완료 후 E2E 병렬:
T025, T026, T027, T028 (서로 다른 파일)
T029 (T028 이후)
```

---

## Implementation Strategy

### MVP First (US1만)

1. Phase 1 Setup 완료
2. Phase 2 Foundational 완료
3. Phase 3 US1 완료
4. **검증**: `tests/e2e/s7-export.spec.ts` 통과, 상품 상세 화면에 편집된 이미지 표시 확인

### Incremental Delivery

1. Setup + Foundational → 편집기 페이지 진입 가능
2. US1 → 편집·내보내기 E2E 통과 (MVP!)
3. US2 → 실행 취소·다시 실행 E2E 통과
4. US3 → 이탈 경고 E2E 통과
5. US4 → 키보드 접근성 + axe E2E 통과
6. Polish → 단위 테스트·픽셀 차이·전체 검증

---

## Notes

- [P] 태스크 = 다른 파일, 의존 없음 → 병렬 가능
- [Story] 레이블은 사용자 스토리 추적용
- 커밋 형식: `[S7] T0xx 한국어 요약`
- 금지: `any`, `@ts-ignore`, 테스트 skip/only, 타임아웃 증가, spec.md 수용 기준 완화
- 측정(SC-001)은 체크포인트 B에서 별도 진행 (기준 환경 측정, 에이전트 실행 불가)
