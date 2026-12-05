# Research: S7 상세 이미지 편집기 (Phase 0)

**Branch**: `007-canvas-editor` | **Date**: 2026-12-05

## 1. Konva / react-konva 선택

**Decision**: `konva` ^9 + `react-konva` ^18

**Rationale** (K11 선정안):
- 편집 화면과 내보내기가 같은 Konva 그리기 경로를 사용 → 화면-PNG 어긋남 원천 차단
- Transformer(크기 조절 핸들), 겹침 순서, `stage.toBlob()` 내보내기 기본 제공
- React 컴포넌트로 사용 (`<Stage>`, `<Layer>`, `<Rect>`, `<Text>`, `<Image>`, `<Transformer>`)
- Vercel 번들: 편집기 페이지에서만 `dynamic(..., { ssr: false })`로 로드 → 구매자 화면 JS 크기에 영향 없음

**Alternatives considered**:
| 대안 | 기각 이유 |
|------|-----------|
| DOM + CSS 절대 위치 + html-to-image | 폰트·외부 이미지 처리 단계에서 화면-PNG 어긋남 발생 |
| SVG | 요소가 많아지면 성능 저하, 내보낼 때 별도 PNG 변환 필요 |
| Canvas 2D 직접 구현 | 선택·핸들·충돌 판정을 모두 직접 만들어야 함. 범위가 너무 큼 |
| Fabric.js | 자체 객체 모델이라 React Zustand와 상태가 이중으로 생기기 쉬움 |

---

## 2. dragend/transformend-only 상태 반영

**Decision**: 드래그·크기 조절 중엔 Konva가 직접 움직이고, 이벤트 완료 시에만 Zustand 상태 갱신

**Rationale**:
- `dragmove` / `transform` 이벤트마다 React 상태를 갱신하면 요소 50개 × 60fps = 3,000번/초의 렌더링 발생 → p95 프레임 간격 초과 (SC-001 위반)
- `dragend` / `transformend` 에서만 갱신하면 드래그 중 React 렌더링 완전히 없음
- 드래그 중엔 Konva 내부 위치와 Zustand 위치가 잠시 다르지만, 완료 후 동기화되므로 문제없음

**Scale normalization after transform** (FR-038):
```
transformend 콜백에서:
  const node = e.target
  const newWidth  = Math.max(8, Math.round(node.width() * node.scaleX()))
  const newHeight = Math.max(8, Math.round(node.height() * node.scaleY()))
  node.scale({ x: 1, y: 1 })   // scale을 1로 리셋
  node.size({ width: newWidth, height: newHeight })
  → Zustand에 절대 픽셀값 저장
```
이렇게 하면 state.element.width/height가 항상 절대 픽셀값 → undo/redo로 되돌려도 화면과 일치.

---

## 3. 불변 스냅샷 히스토리

**Decision**: `CanvasSnapshot[]` 배열로 과거·미래를 각각 보관. 최대 50단계.

**Rationale**:
- 명령 패턴(되돌리기 로직을 동작마다 따로 구현)은 하나라도 틀리면 상태가 어긋남
- 불변 스냅샷은 구현이 단순하고 정확. 요소 수십~100개 규모이므로 메모리 문제없음 (K11)
- 이미지는 objectURL을 스냅샷에 넣지 않고 imageId 참조만 보관 → 스냅샷 가볍게 유지

**히스토리 항목 정의**: 완료된 동작 하나가 1단계
- 추가 (요소 추가 완료)
- 삭제 (요소 삭제)
- dragend (드래그 완료)
- transformend (크기 조절 완료)
- 속성 변경 확정 (입력 필드 blur 또는 Enter 확정)
- 겹침 순서 변경
- 캔버스 높이 변경 완료

---

## 4. 웹폰트 로딩 (Konva 텍스트 어긋남 방지)

**Decision**: Noto Sans KR을 `next/font/google`로 로드, 편집기 초기화 시 `document.fonts.load()` 대기

**Rationale**:
- 폰트가 로딩되기 전에 Konva Stage를 마운트하면, 시스템 폰트로 텍스트가 그려졌다가 나중에 웹폰트로 교체되면서 텍스트 크기·줄바꿈이 달라짐 → 화면-PNG 어긋남 (K11에서 "폰트 로딩 완료를 기다림"으로 차단)
- Noto Sans KR: 한국어 가장 보편적인 웹폰트, Next.js `next/font/google` 지원
- CSS variable로 주입: `--font-noto-sans-kr: 'Noto Sans KR', sans-serif`

**폰트 로딩 대기 패턴** (편집기 Client Component 초기화):
```typescript
const [fontReady, setFontReady] = useState(false)

useEffect(() => {
  document.fonts.load('16px "Noto Sans KR"').then(() => setFontReady(true))
}, [])

if (!fontReady) return <div>로딩 중...</div>
```

Stage는 `fontReady`가 true일 때만 렌더링.

---

## 5. 텍스트 높이 자동 계산 (Konva Text)

**Decision**: Konva Text 노드의 자동 높이 계산 사용. `height` 속성을 고정하지 않는다.

**Rationale**:
- Konva `<Text>` 컴포넌트는 `width`를 지정하면 그 너비 안에서 줄바꿈을 계산하고 `height()`를 자동으로 결정함
- `height` 속성을 명시하지 않으면 자동으로 계산됨 (`wrap="word"` 기본값)
- Zustand 상태의 `TextElement.height`는 Konva가 계산한 실제 높이를 `transformend` / 텍스트 변경 시에 읽어 갱신

**텍스트 변경 시 높이 갱신**:
```typescript
// 속성 패널에서 content 또는 fontSize 변경 후
const textNode = stageRef.current?.findOne(`#${element.id}`)
const autoHeight = textNode?.height() ?? element.height
// Zustand에 { ...element, content, fontSize, height: autoHeight } 저장
```

---

## 6. 이탈 경고 (Next.js App Router)

**Decision**: `window.beforeunload` 이벤트 등록

**Rationale**:
- Next.js App Router에는 `router.beforeEach` 같은 내장 경로 가드가 없음
- `window.addEventListener('beforeunload', handler)`는 브라우저 새로고침·닫기·뒤로가기에서 동작 — 이 경로가 편집기에서 가장 위험한 이탈 경로
- 편집기 완료 후 표시되는 "상품 상세 보기" 링크를 누를 때는 이미 `isDirty = false`이고 `exportSession.stage === 'done'`이므로 경고 없음
- 내보내기 진행 중에도 `isDirty` 대신 `exportSession !== null` 조건으로 경고를 등록해 처리

**구현 패턴**:
```typescript
useEffect(() => {
  const handleBeforeUnload = (e: BeforeUnloadEvent) => {
    if (isDirty || (exportSession && exportSession.stage !== 'done')) {
      e.preventDefault()
    }
  }
  window.addEventListener('beforeunload', handleBeforeUnload)
  return () => window.removeEventListener('beforeunload', handleBeforeUnload)
}, [isDirty, exportSession])
```

---

## 7. S4 파이프라인 재사용 (내보내기)

**Decision**: 신규 API 없이 `/api/seller/products/{id}/detail-image`와 `{id}/detail-image/process`를 그대로 사용

**Rationale**:
- S4 API는 `contentType: 'image/png'`을 이미 지원 (ALLOWED_TYPES에 image/png 포함)
- uploadId 패턴: 편집기에서도 같은 ID로 재시도 → 서버 중복 처리 (FR-036)
- 편집기에서 내보낸 PNG는 사전 검증(최대 높이 7500px × pixelRatio 2 = 15000px)으로 `height_exceeded` 에러가 나오지 않아야 함 — 나오면 버그 (FR-031)

**픽셀 비율 계산**:
- 캔버스 최대 높이 7500px × pixelRatio 2 = 내보낸 PNG 최대 높이 15000px
- S4의 `MAX_HEIGHT = 15000px` 제한과 정확히 맞음

---

## 8. 편집기 페이지 번들 크기 영향

**Decision**: `dynamic(() => import('...'), { ssr: false })`로 편집기 전체를 lazy load

**Rationale**:
- Konva는 ~200KB(gzip 기준), react-konva는 ~20KB
- 구매자가 방문하는 `/products/[id]` 페이지 번들에 편집기 코드가 포함되지 않아야 함
- Server Component `page.tsx`에서 `dynamic` 임포트하면 편집기 번들이 자동으로 별도 청크로 분리됨

---

## 9. iOS Safari 호환성

**Decision**: Konva Stage는 HTML5 Canvas 기반으로 iOS Safari 지원. 단, iOS에서 `<input type="color">` 색상 선택기가 다르게 동작할 수 있음.

**Rationale**:
- Konva는 HTML5 Canvas API를 사용하며 iOS Safari에서 동작
- 색상 선택 (`<input type="color">`)은 iOS Safari에서 네이티브 UI로 표시됨 — 기능 동작에 문제없음
- 파일 선택 (`<input type="file">`)은 iOS에서 카메라 롤 접근으로 연결됨 — 허용된 형식(JPEG/PNG/WebP) 범위 내에서 동작
