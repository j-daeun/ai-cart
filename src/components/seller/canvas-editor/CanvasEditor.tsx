"use client";

/**
 * CanvasEditor — 편집기 루트 Client Component (ssr:false로 임포트)
 *
 * T13 개편:
 * - LeftPanel 추가 (텍스트·이미지·도형 추가 허브)
 * - PropertyPanel을 스크롤 영역 밖(오른쪽)으로 이동
 * - ContextMenu(우클릭 메뉴), Toast, 인라인 텍스트 편집 오버레이 추가
 *
 * S3 다중선택:
 * - selectedIds: string[] (store), clipboard ref
 * - Ctrl+C/V/D, Shift+클릭 토글, onMultiDragEnd, onMarqueeEnd
 */

import { useEffect, useRef, useState } from "react";
import { useEditorStore, isEditorLocked } from "@/lib/canvas-editor/store";
import { addImage, clearImages, getImageUrl } from "@/lib/canvas-editor/imageStore";
import {
  CANVAS_WIDTH,
  CANVAS_MIN_HEIGHT,
  CANVAS_MAX_HEIGHT,
  CANVAS_INITIAL_HEIGHT,
  TEXT_LINE_HEIGHT_RATIO,
} from "@/lib/canvas-editor/constants";
import type { CanvasElement, TextSpan } from "@/lib/canvas-editor/types";
import type { ExportSession } from "@/lib/canvas-editor/types";
import EditorToolbar from "./EditorToolbar";
import KonvaStage from "./KonvaStage";
import PropertyPanel from "./PropertyPanel";
import LeftPanel from "./LeftPanel";
import ContextMenu from "./ContextMenu";
import Toast, { type ToastItem } from "./Toast";
import CanvasResizeHandle from "./CanvasResizeHandle";
import ExportOverlay from "./ExportOverlay";
import { runExportPipeline } from "@/lib/canvas-editor/exportPipeline";
import {
  serializeCanvasState,
  deserializeCanvasState,
  type PersistedCanvasState,
} from "@/lib/canvas-editor/canvasStatePersistence";

interface Props {
  productId: string;
  uploadToken: string;
  productName: string;
}

// ----- Span ↔ HTML helpers for inline editing -----

function spansToHtml(spans: TextSpan[]): string {
  return spans
    .map((s) => {
      let text = s.text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\n/g, "<br>");
      if (s.strikethrough) text = `<s>${text}</s>`;
      if (s.underline) text = `<u>${text}</u>`;
      if (s.italic) text = `<em>${text}</em>`;
      if (s.bold) text = `<strong>${text}</strong>`;
      if (s.color) text = `<font color="${s.color}">${text}</font>`;
      return text;
    })
    .join("");
}

/** Normalize a CSS color value to uppercase hex (#RRGGBB). */
function normalizeColor(value: string): string {
  const rgbMatch = value.trim().match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1]).toString(16).padStart(2, "0");
    const g = parseInt(rgbMatch[2]).toString(16).padStart(2, "0");
    const b = parseInt(rgbMatch[3]).toString(16).padStart(2, "0");
    return `#${r}${g}${b}`.toUpperCase();
  }
  const hex = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex.toUpperCase();
  return value;
}

function htmlToSpans(html: string): TextSpan[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, "text/html");
  const result: TextSpan[] = [];

  function walk(node: Node, style: Omit<TextSpan, "text">) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      if (text) result.push({ text, ...style });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (tag === "br") {
      result.push({ text: "\n" });
      return;
    }

    const newStyle = { ...style };
    if (tag === "strong" || tag === "b") newStyle.bold = true;
    if (tag === "em" || tag === "i") newStyle.italic = true;
    if (tag === "u") newStyle.underline = true;
    if (tag === "s" || tag === "del" || tag === "strike") newStyle.strikethrough = true;
    if (tag === "font") {
      const color = el.getAttribute("color");
      if (color) newStyle.color = normalizeColor(color);
    }
    if (tag === "span") {
      const styleStr = el.getAttribute("style") ?? "";
      const colorMatch = styleStr.match(/color:\s*([^;]+)/i);
      if (colorMatch) newStyle.color = normalizeColor(colorMatch[1]);
    }

    // Block elements (div/p) start a new paragraph
    const isBlock = tag === "div" || tag === "p";
    if (isBlock && result.length > 0) {
      result.push({ text: "\n" });
    }

    node.childNodes.forEach((child) => walk(child, newStyle));
  }

  doc.querySelector("div")?.childNodes.forEach((child) => walk(child, {}));
  return result.length > 0 ? result : [{ text: "" }];
}

// ----- Paste helper -----

function buildPastedElements(src: CanvasElement[], offsetPx = 20): CanvasElement[] {
  return src.map((el) => {
    const newId = crypto.randomUUID();
    if (el.type === "image") {
      // Create independent imageStore entry so deleting original doesn't break copy
      const url = getImageUrl(el.imageId);
      const newImageId = crypto.randomUUID();
      if (url) addImage(newImageId, url);
      return { ...el, id: newId, x: el.x + offsetPx, y: el.y + offsetPx, imageId: newImageId } as CanvasElement;
    }
    return { ...el, id: newId, x: el.x + offsetPx, y: el.y + offsetPx };
  });
}

// ----- Main component -----

export default function CanvasEditor({ productId, uploadToken, productName }: Props) {
  const store = useEditorStore();
  const {
    elements,
    canvasHeight,
    selectedIds,
    isDirty,
    exportSession,
    addElement,
    addElements,
    updateElement,
    deleteElement,
    deleteElements,
    setSelectedIds,
    bringForward,
    sendBackward,
    bringToFront,
    sendToBack,
    undo,
    redo,
    canUndo,
    canRedo,
    setExportSession,
    clearDirty,
    reset,
    replaceElementImage,
  } = store;

  const isLocked = isEditorLocked(exportSession);
  const stageRef = useRef<import("konva/lib/Stage").Stage | null>(null);
  const scrollWrapperRef = useRef<HTMLDivElement>(null);
  const canvasColumnRef = useRef<HTMLDivElement>(null);
  const editOverlayRef = useRef<HTMLDivElement | null>(null);

  const [fontReady, setFontReady] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Clipboard stored in ref to avoid stale closures in keyboard handler
  const clipboardRef = useRef<CanvasElement[] | null>(null);

  const resultRef = useRef<HTMLAnchorElement | null>(null);
  const retryRef = useRef<HTMLButtonElement | null>(null);

  // Derived: currently selected element objects
  const selectedElements = elements.filter((e) => selectedIds.includes(e.id));

  // Toast helper (auto-dismiss after 3s)
  function showToast(message: string, type: ToastItem["type"] = "info") {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(
      () => setToasts((prev) => prev.filter((t) => t.id !== id)),
      3000,
    );
  }

  // Font loading (Noto Sans KR must be ready before canvas renders)
  useEffect(() => {
    document.fonts.load('16px "Noto Sans KR"').then(() => setFontReady(true));
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    reset();
    return () => {
      clearImages();
    };
  }, [reset]);

  // Fit canvas height to viewport once toolbar is rendered
  useEffect(() => {
    if (!fontReady) return;
    const wrapper = scrollWrapperRef.current;
    const column = canvasColumnRef.current;
    if (!wrapper || !column) return;

    const available = wrapper.clientHeight;
    const columnOverhead = column.offsetHeight - CANVAS_INITIAL_HEIGHT;
    const paddingHeight = 32; // 16px top + 16px bottom padding of centering div

    const fittedHeight = Math.max(
      CANVAS_MIN_HEIGHT,
      Math.min(CANVAS_MAX_HEIGHT, available - columnOverhead - paddingHeight),
    );
    useEditorStore.setState({ canvasHeight: fittedHeight });
  }, [fontReady]);

  // Load persisted canvas state from DB (runs after font + viewport-fit)
  useEffect(() => {
    if (!fontReady) return;
    let cancelled = false;

    async function loadCanvasState() {
      try {
        const res = await fetch(
          `/api/seller/products/${productId}/canvas?token=${encodeURIComponent(uploadToken)}`,
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as (PersistedCanvasState & { empty?: boolean }) | { empty: true };
        if ("empty" in data && data.empty) return;
        if (cancelled) return;
        const state = data as PersistedCanvasState;
        const { elements: loadedElements, canvasHeight: loadedHeight } =
          deserializeCanvasState(state);
        useEditorStore.setState({
          elements: loadedElements,
          canvasHeight: loadedHeight,
          isDirty: false,
        });
      } catch {
        // ignore — start with blank canvas
      }
    }

    loadCanvasState();
    return () => {
      cancelled = true;
    };
  }, [fontReady, productId, uploadToken]);

  // Leave warning
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      const shouldWarn =
        isDirty || (exportSession !== null && isEditorLocked(exportSession));
      if (shouldWarn) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty, exportSession]);

  // Keyboard shortcuts
  useEffect(() => {
    let arrowDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingArrowPush = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;
      // Skip when focus is in a form field or inline text editor
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
      if (editingId !== null) return; // contentEditable overlay active

      if (e.key === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault();
        undo();
        setStatusMessage("취소됨");
        return;
      }
      if (
        (e.key === "z" && (e.ctrlKey || e.metaKey) && e.shiftKey) ||
        (e.key === "y" && (e.ctrlKey || e.metaKey))
      ) {
        e.preventDefault();
        redo();
        setStatusMessage("다시 실행됨");
        return;
      }

      // Ctrl+C: copy selected elements
      if (e.key === "c" && (e.ctrlKey || e.metaKey) && selectedIds.length > 0) {
        // Let browser default for text; only intercept when canvas has focus
        const active2 = document.activeElement;
        if (active2 === stageRef.current?.container()) {
          e.preventDefault();
          clipboardRef.current = elements.filter((el) => selectedIds.includes(el.id));
          setStatusMessage("복사됨");
          return;
        }
      }
      // Ctrl+V: paste
      if (e.key === "v" && (e.ctrlKey || e.metaKey) && clipboardRef.current && clipboardRef.current.length > 0) {
        const active2 = document.activeElement;
        if (active2 === stageRef.current?.container()) {
          e.preventDefault();
          const newEls = buildPastedElements(clipboardRef.current);
          addElements(newEls);
          setStatusMessage("붙여넣기됨");
          return;
        }
      }
      // Ctrl+D: duplicate
      if (e.key === "d" && (e.ctrlKey || e.metaKey) && selectedIds.length > 0) {
        e.preventDefault();
        const src = elements.filter((el) => selectedIds.includes(el.id));
        const newEls = buildPastedElements(src);
        addElements(newEls);
        setStatusMessage("복제됨");
        return;
      }

      if (e.key === "Delete" && selectedIds.length > 0) {
        e.preventDefault();
        if (selectedIds.length === 1) {
          const el = elements.find((el) => el.id === selectedIds[0]);
          if (el) setStatusMessage(`${getElementTypeName(el.type)} 삭제됨`);
        } else {
          setStatusMessage(`${selectedIds.length}개 요소 삭제됨`);
        }
        deleteElements(selectedIds);
        return;
      }
      if (
        selectedIds.length > 0 &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      ) {
        e.preventDefault();
        let dx = 0, dy = 0;
        if (e.key === "ArrowLeft") dx = -1;
        if (e.key === "ArrowRight") dx = 1;
        if (e.key === "ArrowUp") dy = -1;
        if (e.key === "ArrowDown") dy = 1;

        for (const id of selectedIds) {
          const el = elements.find((el) => el.id === id);
          if (el) updateElement(id, { x: el.x + dx, y: el.y + dy });
        }
        pendingArrowPush = true;
        if (arrowDebounceTimer) clearTimeout(arrowDebounceTimer);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (
        pendingArrowPush &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      ) {
        arrowDebounceTimer = setTimeout(() => {
          if (pendingArrowPush) {
            store._pushHistory();
            pendingArrowPush = false;
          }
        }, 300);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      if (arrowDebounceTimer) clearTimeout(arrowDebounceTimer);
    };
  }, [isLocked, selectedIds, editingId, elements, undo, redo, deleteElements, updateElement, addElements, store]);

  // Initialize contentEditable overlay when editing starts
  useEffect(() => {
    if (!editingId || !editOverlayRef.current) return;
    const el = elements.find((e) => e.id === editingId);
    if (!el || el.type !== "text") return;

    editOverlayRef.current.innerHTML = spansToHtml(el.spans);
    editOverlayRef.current.focus();

    // Move cursor to end
    if (editOverlayRef.current.childNodes.length > 0) {
      const range = document.createRange();
      range.selectNodeContents(editOverlayRef.current);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    // Intentionally omitting elements from deps — only init once per editingId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  // Focus result/retry after export state change
  useEffect(() => {
    if (exportSession?.stage === "done" && resultRef.current) {
      resultRef.current.focus();
    } else if (exportSession?.stage === "failed" && retryRef.current) {
      retryRef.current.focus();
    }
  }, [exportSession?.stage]);

  // ----- Element add handlers -----

  function handleAddTitle() {
    if (isLocked) return;
    addElement({
      id: crypto.randomUUID(),
      type: "text",
      x: Math.round(CANVAS_WIDTH / 2 - 150),
      y: Math.round(canvasHeight / 2 - 25),
      width: 300,
      height: 50,
      rotation: 0,
      zIndex: elements.length,
      spans: [{ text: "제목을 입력하세요" }],
      fontSize: 36,
      fontWeight: "700",
      color: "#000000",
    });
    setStatusMessage("타이틀 텍스트 추가됨");
  }

  function handleAddBody() {
    if (isLocked) return;
    addElement({
      id: crypto.randomUUID(),
      type: "text",
      x: Math.round(CANVAS_WIDTH / 2 - 150),
      y: Math.round(canvasHeight / 2 - 11),
      width: 300,
      height: 22,
      rotation: 0,
      zIndex: elements.length,
      spans: [{ text: "내용을 입력하세요" }],
      fontSize: 16,
      fontWeight: "400",
      color: "#000000",
    });
    setStatusMessage("설명글 텍스트 추가됨");
  }

  function handleAddImage() {
    if (isLocked) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp";
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setStatusMessage("JPEG, PNG, WebP 파일만 추가할 수 있습니다.");
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const imageId = crypto.randomUUID();
        addImage(imageId, objectUrl);
        const aspectRatio = img.naturalWidth / img.naturalHeight;
        const maxSize = 400;
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (w > maxSize || h > maxSize) {
          if (w > h) {
            w = maxSize;
            h = Math.round(maxSize / aspectRatio);
          } else {
            h = maxSize;
            w = Math.round(maxSize * aspectRatio);
          }
        }
        addElement({
          id: crypto.randomUUID(),
          type: "image",
          x: Math.round(CANVAS_WIDTH / 2 - w / 2),
          y: Math.round(canvasHeight / 2 - h / 2),
          width: w,
          height: h,
          rotation: 0,
          zIndex: elements.length,
          imageId,
          aspectRatio,
        });
        setStatusMessage("이미지 추가됨");
      };
      img.src = objectUrl;
    };
    input.click();
  }

  function handleAddRect() {
    if (isLocked) return;
    addElement({
      id: crypto.randomUUID(),
      type: "rect",
      x: Math.round(CANVAS_WIDTH / 2 - 100),
      y: Math.round(canvasHeight / 2 - 50),
      width: 200,
      height: 100,
      rotation: 0,
      zIndex: elements.length,
      color: "#9ca3af",
    });
    setStatusMessage("사각형 추가됨");
  }

  function handleAddCircle() {
    if (isLocked) return;
    addElement({
      id: crypto.randomUUID(),
      type: "circle",
      x: Math.round(CANVAS_WIDTH / 2 - 50),
      y: Math.round(canvasHeight / 2 - 50),
      width: 100,
      height: 100,
      rotation: 0,
      zIndex: elements.length,
      color: "#9ca3af",
    });
    setStatusMessage("원형 추가됨");
  }

  function handleAddStar() {
    if (isLocked) return;
    addElement({
      id: crypto.randomUUID(),
      type: "star",
      x: Math.round(CANVAS_WIDTH / 2 - 50),
      y: Math.round(canvasHeight / 2 - 50),
      width: 100,
      height: 100,
      rotation: 0,
      zIndex: elements.length,
      numPoints: 5,
      innerRadiusRatio: 0.4,
      color: "#9ca3af",
    });
    setStatusMessage("별 추가됨");
  }

  // ----- Export -----

  async function handleExport() {
    if (isLocked) return;
    if (elements.length === 0) {
      setStatusMessage("캔버스에 요소가 없습니다.");
      return;
    }
    if (!stageRef.current) return;

    // Save canvas state to DB so the editor can be resumed later.
    // Non-fatal: a failure shows a toast but does not abort the PNG export.
    try {
      const state = await serializeCanvasState(elements, canvasHeight);
      const res = await fetch(`/api/seller/products/${productId}/canvas`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: uploadToken, state }),
      });
      if (!res.ok) {
        showToast("캔버스 상태 저장 실패. PNG는 계속 내보냅니다.", "error");
      }
    } catch {
      showToast("캔버스 상태 저장 실패. PNG는 계속 내보냅니다.", "error");
    }

    // Deselect all before capture so Transformer handles don't appear in the PNG.
    // Two rAF ticks: first lets React re-render + react-konva reconcile,
    // second lets Konva redraw the layer without the transformer.
    setSelectedIds([]);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    await runExportPipeline({
      stage: stageRef.current,
      productId,
      uploadToken,
      existingSession: exportSession,
      onSessionUpdate: (session: ExportSession) => {
        setExportSession(session);
        setStatusMessage(getExportStatusMessage(session));
      },
      onDone: () => {
        clearDirty();
        setStatusMessage("내보내기 완료! 상품 상세 화면에서 확인하세요.");
      },
    });
  }

  // ----- Loading guard -----

  if (!fontReady) {
    return (
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "white",
          zIndex: 50,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span>편집기 불러오는 중...</span>
      </div>
    );
  }

  // ----- Inline edit overlay position -----
  const editingElement = editingId
    ? (elements.find((e) => e.id === editingId) ?? null)
    : null;
  const stageRect = editingElement
    ? stageRef.current?.container()?.getBoundingClientRect() ?? null
    : null;

  // ----- Render -----

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: "white",
        zIndex: 50,
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Screen-reader status region */}
      <div role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </div>

      <EditorToolbar
        isLocked={isLocked}
        canUndo={canUndo()}
        canRedo={canRedo()}
        productName={productName}
        productId={productId}
        onUndo={() => {
          undo();
          setStatusMessage("취소됨");
        }}
        onRedo={() => {
          redo();
          setStatusMessage("다시 실행됨");
        }}
        onExport={handleExport}
      />

      {/* Main area: LeftPanel | Scroll(canvas) | PropertyPanel */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "row",
        }}
      >
        <LeftPanel
          isOpen={leftPanelOpen}
          onToggle={() => setLeftPanelOpen((v) => !v)}
          isLocked={isLocked}
          onAddTitle={handleAddTitle}
          onAddBody={handleAddBody}
          onAddImage={handleAddImage}
          onAddRect={handleAddRect}
          onAddCircle={handleAddCircle}
          onAddStar={handleAddStar}
        />

        {/*
          Scroll area: minHeight:0 필수.
          overflowX:hidden prevents horizontal scroll from PropertyPanel offset.
        */}
        <div
          ref={scrollWrapperRef}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            overflowX: "hidden",
            background: "#f1f5f9",
          }}
        >
          <div
            style={{ display: "flex", justifyContent: "center", padding: "16px" }}
          >
            <div ref={canvasColumnRef}>
              <KonvaStage
                stageRef={stageRef}
                elements={elements}
                canvasHeight={canvasHeight}
                selectedIds={selectedIds}
                isLocked={isLocked}
                editingId={editingId}
                onSelect={(id, shiftKey) => {
                  setContextMenu(null);
                  if (id === null) {
                    setSelectedIds([]);
                    return;
                  }
                  if (shiftKey) {
                    // Toggle selection
                    setSelectedIds(
                      selectedIds.includes(id)
                        ? selectedIds.filter((i) => i !== id)
                        : [...selectedIds, id],
                    );
                  } else {
                    setSelectedIds([id]);
                  }
                  stageRef.current?.container()?.focus();
                  const el = elements.find((e) => e.id === id);
                  if (el) setStatusMessage(`${getElementTypeName(el.type)} 선택됨`);
                }}
                onDragEnd={(id, x, y) => {
                  // Push BEFORE update so undo restores the pre-drag position
                  store._pushHistory();
                  updateElement(id, { x, y });
                }}
                onTransformEnd={(id, updates) => {
                  // Single-select: push history before update (pre-transform state).
                  // Multi-select: history is already pushed via onMultiTransformStart.
                  if (selectedIds.length <= 1) store._pushHistory();
                  updateElement(id, updates);
                }}
                onMultiTransformStart={() => store._pushHistory()}
                onContextMenu={(id, x, y) => {
                  if (!selectedIds.includes(id)) setSelectedIds([id]);
                  setContextMenu({ id, x, y });
                }}
                onStartEdit={(id) => {
                  setEditingId(id);
                  setSelectedIds([id]);
                }}
                onMultiDragEnd={(ids, dx, dy) => {
                  store._pushHistory();
                  for (const id of ids) {
                    const el = elements.find((e) => e.id === id);
                    if (el) {
                      updateElement(id, {
                        x: Math.round(el.x + dx),
                        y: Math.round(el.y + dy),
                      });
                    }
                  }
                }}
                onMarqueeEnd={(ids) => {
                  setSelectedIds(ids);
                }}
              />
              <CanvasResizeHandle
                canvasHeight={canvasHeight}
                isLocked={isLocked}
              />
            </div>
          </div>
        </div>

        {/* PropertyPanel: always takes 220px; hidden when no selection */}
        <div
          style={{
            visibility: selectedIds.length > 0 ? "visible" : "hidden",
            width: 220,
            flexShrink: 0,
          }}
        >
          <PropertyPanel
            elements={selectedElements}
            isEditing={editingId !== null && selectedIds.includes(editingId)}
            onUpdate={(updates, targetType) => {
              const eligibleIds = selectedElements
                .filter((el) => {
                  if (targetType === "text") return el.type === "text";
                  if (targetType === "shape") return ["rect", "circle", "star"].includes(el.type);
                  if (targetType === "image") return el.type === "image";
                  return false;
                })
                .map((el) => el.id);
              for (const id of eligibleIds) {
                updateElement(id, updates);
              }
              store._pushHistory();
              setStatusMessage("속성 변경됨");
            }}
            onShowToast={(msg, type) => showToast(msg, type)}
            onColorChangeInEditMode={(hex, range) => {
              if (!editOverlayRef.current) return;
              editOverlayRef.current.focus();
              if (range) {
                const sel = window.getSelection();
                sel?.removeAllRanges();
                sel?.addRange(range);
              }
              document.execCommand("foreColor", false, hex);
            }}
            onReplaceImage={(objectUrl) => {
              const imageEl = selectedElements.find((el) => el.type === "image");
              if (!imageEl || imageEl.type !== "image") return;
              const img = new Image();
              img.onload = () => {
                const newAspectRatio = img.naturalWidth / img.naturalHeight;
                const newHeight = Math.round(imageEl.width / newAspectRatio);
                replaceElementImage(imageEl.id, objectUrl, { height: newHeight, aspectRatio: newAspectRatio });
                setStatusMessage("이미지 교체됨");
              };
              img.src = objectUrl;
            }}
          />
        </div>
      </div>

      {/* Context menu (position:fixed via ContextMenu component) */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onDelete={() => {
            const targetIds = selectedIds.includes(contextMenu.id)
              ? selectedIds
              : [contextMenu.id];
            if (targetIds.length === 1) {
              const el = elements.find((e) => e.id === targetIds[0]);
              if (el) setStatusMessage(`${getElementTypeName(el.type)} 삭제됨`);
            } else {
              setStatusMessage(`${targetIds.length}개 요소 삭제됨`);
            }
            deleteElements(targetIds);
          }}
          onDuplicate={() => {
            const srcIds = selectedIds.includes(contextMenu.id)
              ? selectedIds
              : [contextMenu.id];
            const src = elements.filter((e) => srcIds.includes(e.id));
            const newEls = buildPastedElements(src);
            addElements(newEls);
            setStatusMessage("복제됨");
          }}
          onBringForward={() => {
            bringForward(contextMenu.id);
            setStatusMessage("앞으로 이동됨");
          }}
          onSendBackward={() => {
            sendBackward(contextMenu.id);
            setStatusMessage("뒤로 이동됨");
          }}
          onBringToFront={() => {
            bringToFront(contextMenu.id);
            setStatusMessage("맨 앞으로 이동됨");
          }}
          onSendToBack={() => {
            sendToBack(contextMenu.id);
            setStatusMessage("맨 뒤로 이동됨");
          }}
        />
      )}

      <ExportOverlay
        exportSession={exportSession}
        productId={productId}
        resultRef={resultRef}
        retryRef={retryRef}
        onRetry={handleExport}
      />

      <Toast
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {/* Inline text edit overlay (contentEditable) */}
      {editingElement?.type === "text" && stageRect && (
        <div
          key={editingId}
          ref={editOverlayRef}
          contentEditable
          suppressContentEditableWarning
          aria-label="텍스트 인라인 편집"
          style={{
            position: "fixed",
            left: stageRect.left + editingElement.x,
            top: stageRect.top + editingElement.y,
            width: editingElement.width,
            minHeight: editingElement.fontSize * TEXT_LINE_HEIGHT_RATIO,
            fontSize: editingElement.fontSize,
            fontFamily: '"Noto Sans KR", sans-serif',
            fontWeight: editingElement.fontWeight,
            color: editingElement.color,
            lineHeight: TEXT_LINE_HEIGHT_RATIO,
            textAlign: editingElement.align ?? "left",
            outline: "2px solid #6366f1",
            background: "rgba(255,255,255,0.97)",
            padding: 0,
            margin: 0,
            zIndex: 60,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            boxSizing: "border-box",
          }}
          onBlur={(e) => {
            // Keep edit mode alive when focus moves to the property panel hex input
            const rt = e.relatedTarget as HTMLElement | null;
            if (
              rt?.tagName === "INPUT" &&
              (rt as HTMLInputElement).type === "text" &&
              !!rt.closest("[data-property-panel]")
            ) {
              return;
            }
            const html = e.currentTarget.innerHTML;
            const newSpans = htmlToSpans(html);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            updateElement(editingId as string, { spans: newSpans } as any);
            store._pushHistory();
            setEditingId(null);
            setStatusMessage("텍스트 편집됨");
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.blur();
            }
          }}
        />
      )}
    </div>
  );
}

function getElementTypeName(type: string): string {
  switch (type) {
    case "text": return "텍스트";
    case "image": return "이미지";
    case "rect": return "사각형";
    case "circle": return "원형";
    case "star": return "별";
    default: return "요소";
  }
}

function getExportStatusMessage(session: ExportSession): string {
  switch (session.stage) {
    case "generating": return "이미지를 만드는 중입니다...";
    case "uploading": return "이미지를 올리는 중입니다...";
    case "processing": return "이미지를 처리하는 중입니다...";
    case "done": return "내보내기 완료! 상품 상세 화면에서 확인하세요.";
    case "failed": return "내보내기 실패. 다시 시도해주세요.";
  }
}
