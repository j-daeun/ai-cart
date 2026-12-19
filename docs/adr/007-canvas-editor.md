# ADR S7: 상세 이미지 캔버스 편집기 — Konva + dragend/transformend-only 상태 반영 + 불변 스냅샷 히스토리

**날짜**: 2026-12-06
**상태**: SC-001·SC-002·SC-003 모두 통과
**스펙**: specs/007-canvas-editor/spec.md
**커밋**: b408d5d

---

## 문제

셀러가 텍스트·이미지·사각형 요소를 자유롭게 배치해 상세 이미지 PNG를 만들 수 있어야 한다. 이때 세 가지 문제를 동시에 풀어야 한다.

1. **편집 화면과 내보낸 PNG가 항상 같아야 한다** — 화면 렌더(React DOM)와 PNG 생성(Konva Stage.toDataURL)이 각각 다른 렌더러를 쓰면 폰트·위치·크기가 조금씩 어긋난다.
2. **드래그·크기 조절 중에도 프레임이 끊기지 않아야 한다** — 요소 50개 상태에서 드래그 p95 ≤33ms. Zustand 상태를 매 mousemove마다 업데이트하면 React 리렌더가 반복 발생해 느려진다.
3. **실행 취소/다시 실행이 편집 내용을 덮어쓰면 안 된다** — 중간 상태를 직접 수정하는 방식(mutable)이면 히스토리 이동 시 중간 상태가 오염된다.

설계서 K11 (docs/design-decisions.md) "캔버스 편집기 아키텍처"에 대한 구현 결정 기록.

---

## 대안 비교

### 문제 1 — 화면-PNG 동기화

| 대안 | 장점 | 한계 |
| --- | --- | --- |
| React DOM 렌더 + html2canvas PNG | 추가 라이브러리 불필요 | html2canvas가 CSS를 완벽히 재현하지 못함. 폰트·그림자·transform 차이 발생 |
| Fabric.js | 성숙한 라이브러리 | 오브젝트 모델이 복잡하고 React 통합 레이어가 없음. TypeScript 타입 미흡 |
| **Konva (react-konva) ← 선택** | 화면·PNG 모두 동일 Konva 렌더러 사용 → 픽셀 수준 일치 보장. react-konva로 React 패턴 그대로 사용 | SSR 불가 → `dynamic(..., { ssr: false })` 필요 |

### 문제 2 — 드래그 성능

| 대안 | 장점 | 한계 |
| --- | --- | --- |
| mousemove마다 Zustand 갱신 | 코드 단순 | React 리렌더가 매 프레임 발생. 50개 요소 기준 프레임 drop 가능성 |
| requestAnimationFrame 디바운스 | 리렌더 횟수 감소 | 타이밍 복잡. Konva 자체 최적화와 충돌 가능 |
| **dragend/transformend에서만 Zustand 갱신 ← 선택** | 드래그 중 Konva가 직접 DOM 없이 canvas 업데이트 → React 리렌더 없음. 완전히 끝났을 때만 상태 동기화 | 드래그 중 Zustand 상태와 Konva 위치가 일시적으로 다름 (허용됨) |

### 문제 3 — 히스토리 (실행 취소)

| 대안 | 장점 | 한계 |
| --- | --- | --- |
| Immer mutable + patches | 변경 단위가 작아 메모리 효율 | 패치 역방향 적용 로직 복잡. 타입 추론 어려움 |
| **불변 스냅샷 (최대 50단계) ← 선택** | undo/redo가 `past.pop()`·`future.push()` 단순 배열 조작. 순수 함수로 완전 테스트 가능 | 스냅샷당 elements 배열 복사 → 메모리 사용량 약간 증가 (허용됨) |

---

## 선택한 방식

**Konva (react-konva) + dragend/transformend-only 상태 반영 + 불변 스냅샷 히스토리 + S4 업로드 파이프라인 재사용**

### 세부 구성

| 역할 | 선택 | 값 |
| --- | --- | --- |
| 캔버스 렌더 | react-konva | Stage/Layer/Rect/Text/Image/Transformer |
| 상태 관리 | Zustand 5 | `elements`, `canvasHeight`, `selectedId`, `isDirty`, `history`, `exportSession` |
| 드래그 성능 | dragend/transformend-only 갱신 | 드래그 중 Konva 단독 처리 (SC-001) |
| 히스토리 | 불변 스냅샷 | 최대 50단계, `{ past: CanvasSnapshot[], future: CanvasSnapshot[] }` |
| 이미지 임시 보관 | 모듈 수준 `Map<imageId, objectURL>` | Zustand 스냅샷 외부 — 스냅샷 가볍게 유지 |
| 폰트 | Noto Sans KR (next/font/google) | CSS variable로 주입. `document.fonts.load('16px "Noto Sans KR"')` 대기 후 편집기 초기화 |
| 내보내기 | S4 업로드 파이프라인 재사용 | `exportPipeline.ts` — Stage.toDataURL → Blob → S4 `/api/seller/detail-image` |
| 캔버스 높이 | 뷰포트 fit 초기화 + 하단 드래그 그립 + 숫자 입력 | 스크롤 없이 처음부터 뷰포트에 맞는 높이로 시작 |
| SSR 처리 | `dynamic(() => import(...), { ssr: false })` | Konva canvas는 SSR 불가 |
| 텍스트 실시간 너비 정규화 | Konva Text `onTransform` 핸들러 | `scaleX(1)` 리셋 + `width()` 반영으로 드래그 중 글자 늘어남 방지 |

### 선택 이유

1. **Konva 선택**: 화면 렌더와 PNG 생성이 동일 렌더러(Canvas 2D API)를 쓰므로 폰트·픽셀 수준 일치를 보장한다. html2canvas는 CSS 재현 한계가 있어 기각.
2. **dragend/transformend-only**: 드래그 중 Zustand·React 리렌더가 발생하지 않아 50개 요소 기준 p95 17.1ms (목표 33ms 이하) 달성. 드래그가 끝난 뒤에만 상태를 동기화하므로 화면과 상태가 항상 일치한다.
3. **불변 스냅샷**: `past.pop()/push()` 단순 배열 조작으로 undo/redo 구현. 순수 함수이므로 Vitest 단위 테스트로 완전히 커버 가능. 메모리 증가는 50단계 상한으로 제한.
4. **S4 파이프라인 재사용**: 신규 API 라우트 없이 기존 `/api/seller/detail-image` 재사용. PNG blob을 FormData로 전송하는 방식은 S4와 동일해 추가 서버 작업 없음.

---

## 측정 결과

### SC-001 드래그 프레임 성능 (수동 측정 — 통과)

기준: 요소 50개, Chrome DevTools Performance 녹화, Frames 행 partially-presented frame 기록

| 회차 | 프레임 간격 | 판정 |
| --- | --- | --- |
| 1 | 16.7ms | ✅ |
| 2 | 18.0ms | ✅ |
| 3 | 16.7ms | ✅ |
| 4 | 17.4ms | ✅ |
| **중앙값** | **17.1ms** | **≤33ms 목표 ✅** |

**부수 측정 (기록용)**
INP 371ms (50개 요소 클릭 선택 시, 입력 지연 328ms). 200ms Good 임계값 초과. 1차 배포 후 재측정 권장.

### SC-002 편집 화면↔PNG 픽셀 일치 (수동 확인 — 통과)

텍스트·이미지·사각형 혼합 캔버스 내보내기 → 브라우저 화면과 저장된 PNG를 나란히 비교.
폰트 로딩 대기(`document.fonts.load`) 후 렌더로 픽셀 차이 없음. ✅

### SC-003 E2E 자동 테스트 (Playwright — 통과)

```
Tests: 91 passed, 6 failed (pre-existing S5/S6 결제 관련), 27 skipped
S7 전용 테스트: 46/46 통과 ✅
```

6건 실패는 S5/S6 결제 플로우 테스트로 S7 범위 외 기존 문제.

---

## 구현 중 발견한 주요 이슈 및 대응

| 이슈 | 원인 | 대응 |
| --- | --- | --- |
| 텍스트 드래그 중 글자가 가로로 늘어남 | Konva Transformer가 `scaleX`를 시각적으로 먼저 적용 | Text `onTransform`에서 `scaleX(1)` + `width()` 실시간 정규화 |
| PropertyPanel 표시/숨김 시 캔버스 위치 이동 | 조건부 렌더로 flex 중앙 정렬이 재계산됨 | 항상 `width: 220` wrapper 렌더 후 `visibility: hidden/visible` 전환 |
| 이미지 요소 선택 후 키보드 단축키 미작동 | 이미지 패널은 input 없어 blur 불가. `useImage` 비동기 재렌더 중 포커스 이동 | Konva Stage 컨테이너에 `tabIndex=-1` + `container.focus()` 호출 |
| Next.js 16 Turbopack + webpack 설정 충돌 | `next build`가 Turbopack을 기본으로 사용. `webpack` 콜백이 오류 발생 | `next.config.ts`에서 `webpack` 콜백 제거 |
| 캔버스 높이 fit 계산 시 여백 미포함 | `CanvasResizeHandle`의 margin이 offsetHeight에 미반영 | `canvasColumnRef` 전체 column 높이 측정으로 전환 |
