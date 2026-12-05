"use client";

/**
 * CanvasEditor — 편집기 루트 Client Component (ssr:false로 임포트)
 *
 * 최외곽 컨테이너: position:fixed inset:0 으로 루트 레이아웃 max-w-[480px] 탈출.
 * Konva Stage는 브라우저 환경에서만 작동하므로 이 컴포넌트는 반드시 ssr:false.
 */

import { useEffect, useRef, useState } from "react";
import { useEditorStore, isEditorLocked } from "@/lib/canvas-editor/store";
import { addImage, clearImages } from "@/lib/canvas-editor/imageStore";
import { CANVAS_WIDTH, CANVAS_MIN_HEIGHT, CANVAS_MAX_HEIGHT, CANVAS_INITIAL_HEIGHT } from "@/lib/canvas-editor/constants";
import type { ExportSession } from "@/lib/canvas-editor/types";
import EditorToolbar from "./EditorToolbar";
import KonvaStage from "./KonvaStage";
import PropertyPanel from "./PropertyPanel";
import CanvasResizeHandle from "./CanvasResizeHandle";
import ExportOverlay from "./ExportOverlay";
import { runExportPipeline } from "@/lib/canvas-editor/exportPipeline";

interface Props {
  productId: string;
  uploadToken: string;
}

export default function CanvasEditor({ productId, uploadToken }: Props) {
  const store = useEditorStore();
  const {
    elements,
    canvasHeight,
    selectedId,
    isDirty,
    exportSession,
    addElement,
    updateElement,
    deleteElement,
    setSelectedId,
    bringForward,
    sendBackward,
    bringToFront,
    sendToBack,
    undo,
    redo,
    canUndo,
    canRedo,
    setExportSession,
    updateExportStage,
    clearDirty,
    reset,
  } = store;

  const isLocked = isEditorLocked(exportSession);
  const stageRef = useRef<import("konva/lib/Stage").Stage | null>(null);
  const scrollWrapperRef = useRef<HTMLDivElement>(null);
  const canvasColumnRef = useRef<HTMLDivElement>(null);
  const [fontReady, setFontReady] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const resultRef = useRef<HTMLAnchorElement | null>(null);
  const retryRef = useRef<HTMLButtonElement | null>(null);

  // T007: Noto Sans KR 폰트 로딩 완료 후 편집기 렌더 (plan.md §Plan-Level Decisions)
  useEffect(() => {
    document.fonts.load('16px "Noto Sans KR"').then(() => setFontReady(true));
  }, []);

  // Cleanup on unmount: revoke all object URLs (U2 fix)
  useEffect(() => {
    reset();
    return () => {
      clearImages();
    };
  }, [reset]);

  // Fit canvas height to viewport once toolbar is rendered (no initial scroll)
  useEffect(() => {
    if (!fontReady) return;
    const wrapper = scrollWrapperRef.current;
    const column = canvasColumnRef.current;
    if (!wrapper || !column) return;

    // available = scroll wrapper's visible height (excludes overflow)
    const available = wrapper.clientHeight;
    // columnOverhead = everything in the canvas column except canvasHeight itself:
    //   border, margin collapse of resize handle, resize handle content, etc.
    // Measured directly from DOM so no guessing about box model quirks.
    const columnOverhead = column.offsetHeight - CANVAS_INITIAL_HEIGHT;
    const paddingHeight = 32; // 16px top + 16px bottom padding of centering div

    const fittedHeight = Math.max(
      CANVAS_MIN_HEIGHT,
      Math.min(CANVAS_MAX_HEIGHT, available - columnOverhead - paddingHeight)
    );
    useEditorStore.setState({ canvasHeight: fittedHeight });
  }, [fontReady]);

  // Leave warning (FR-023, US3)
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

  // Keyboard shortcuts (FR-018, FR-025, FR-015, FR-035)
  useEffect(() => {
    let arrowDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingArrowPush = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;
      // Skip shortcuts when focus is in an input/textarea (e.g. PropertyPanel fields)
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;

      // Ctrl+Z: undo
      if (e.key === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault();
        undo();
        setStatusMessage("취소됨");
        return;
      }

      // Ctrl+Shift+Z / Ctrl+Y: redo
      if (
        (e.key === "z" && (e.ctrlKey || e.metaKey) && e.shiftKey) ||
        (e.key === "y" && (e.ctrlKey || e.metaKey))
      ) {
        e.preventDefault();
        redo();
        setStatusMessage("다시 실행됨");
        return;
      }

      // Delete: delete selected element
      if (e.key === "Delete" && selectedId) {
        e.preventDefault();
        const el = elements.find((el) => el.id === selectedId);
        if (el) setStatusMessage(`${getElementTypeName(el.type)} 삭제됨`);
        deleteElement(selectedId);
        return;
      }

      // Arrow keys: move selected element 1px (FR-025)
      if (
        selectedId &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      ) {
        e.preventDefault();
        const el = elements.find((el) => el.id === selectedId);
        if (!el) return;

        let dx = 0;
        let dy = 0;
        if (e.key === "ArrowLeft") dx = -1;
        if (e.key === "ArrowRight") dx = 1;
        if (e.key === "ArrowUp") dy = -1;
        if (e.key === "ArrowDown") dy = 1;

        updateElement(selectedId, { x: el.x + dx, y: el.y + dy });
        pendingArrowPush = true;

        // 300ms debounce: keyup pushes history once per movement (U1 fix)
        if (arrowDebounceTimer) clearTimeout(arrowDebounceTimer);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (
        pendingArrowPush &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      ) {
        // Push history after 300ms of no arrow key activity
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
  }, [isLocked, selectedId, elements, undo, redo, deleteElement, updateElement, store]);

  // Focus result/retry after export state change (FR-034)
  useEffect(() => {
    if (exportSession?.stage === "done" && resultRef.current) {
      resultRef.current.focus();
    } else if (exportSession?.stage === "failed" && retryRef.current) {
      retryRef.current.focus();
    }
  }, [exportSession?.stage]);

  async function handleExport() {
    if (isLocked) return;
    if (elements.length === 0) {
      setStatusMessage("캔버스에 요소가 없습니다.");
      return;
    }
    if (!stageRef.current) return;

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

  return (
    // position:fixed inset:0 escapes root layout max-w-[480px] (I1 fix)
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
      {/* Status region for screen readers (FR-026, FR-034) */}
      <div role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </div>

      <EditorToolbar
        isLocked={isLocked}
        canUndo={canUndo()}
        canRedo={canRedo()}
        hasSelection={selectedId !== null}
        onAddText={() => {
          const id = crypto.randomUUID();
          addElement({
            id,
            type: "text",
            x: Math.round(CANVAS_WIDTH / 2 - 100),
            y: Math.round(canvasHeight / 2 - 20),
            width: 200,
            height: 30,
            rotation: 0,
            zIndex: elements.length,
            content: "텍스트 입력",
            fontSize: 24,
            color: "#000000",
          });
          setStatusMessage("텍스트 추가됨");
        }}
        onAddImage={() => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/jpeg,image/png,image/webp";
          input.onchange = (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            if (
              !["image/jpeg", "image/png", "image/webp"].includes(file.type)
            ) {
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
              const id = crypto.randomUUID();
              addElement({
                id,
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
        }}
        onAddRect={() => {
          const id = crypto.randomUUID();
          addElement({
            id,
            type: "rect",
            x: Math.round(CANVAS_WIDTH / 2 - 100),
            y: Math.round(canvasHeight / 2 - 50),
            width: 200,
            height: 100,
            rotation: 0,
            zIndex: elements.length,
            color: "#4A90E2",
          });
          setStatusMessage("사각형 추가됨");
        }}
        onDelete={() => {
          if (!selectedId) return;
          const el = elements.find((el) => el.id === selectedId);
          if (el) setStatusMessage(`${getElementTypeName(el.type)} 삭제됨`);
          deleteElement(selectedId);
        }}
        onBringForward={() => {
          if (selectedId) {
            bringForward(selectedId);
            setStatusMessage("앞으로 이동됨");
          }
        }}
        onSendBackward={() => {
          if (selectedId) {
            sendBackward(selectedId);
            setStatusMessage("뒤로 이동됨");
          }
        }}
        onBringToFront={() => {
          if (selectedId) {
            bringToFront(selectedId);
            setStatusMessage("맨 앞으로 이동됨");
          }
        }}
        onSendToBack={() => {
          if (selectedId) {
            sendToBack(selectedId);
            setStatusMessage("맨 뒤로 이동됨");
          }
        }}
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

      {/*
        Scroll area: min-height:0 필수 — flex item 기본값 auto는 콘텐츠 높이로
        팽창하여 뷰포트를 넘침. 0으로 설정해야 overflow:auto가 실제로 동작함.
        스크롤바는 이 full-width flex item의 오른쪽 끝 = 뷰포트 오른쪽 끝.
      */}
      <div
        ref={scrollWrapperRef}
        style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", background: "#f1f5f9" }}
      >
        <div style={{ display: "flex", justifyContent: "center", padding: "20px" }}>
          <div style={{ display: "flex", gap: "16px", alignItems: "flex-start" }}>
            <div ref={canvasColumnRef}>
              <KonvaStage
                stageRef={stageRef}
                elements={elements}
                canvasHeight={canvasHeight}
                selectedId={selectedId}
                isLocked={isLocked}
                onSelect={(id) => {
                  setSelectedId(id);
                  // Focus stage container so keyboard shortcuts work immediately (works for all element types)
                  stageRef.current?.container()?.focus();
                  if (id) {
                    const el = elements.find((e) => e.id === id);
                    if (el) setStatusMessage(`${getElementTypeName(el.type)} 선택됨`);
                  }
                }}
                onDragEnd={(id, x, y) => {
                  updateElement(id, { x, y });
                  store._pushHistory();
                }}
                onTransformEnd={(id, updates) => {
                  updateElement(id, updates);
                  store._pushHistory();
                }}
              />
              <CanvasResizeHandle
                canvasHeight={canvasHeight}
                isLocked={isLocked}
              />
            </div>

            {/* Always rendered with fixed width to prevent canvas from shifting */}
            <div style={{ visibility: selectedId ? "visible" : "hidden", width: 220 }}>
              <PropertyPanel
                element={elements.find((e) => e.id === selectedId) ?? null}
                onUpdate={(updates) => {
                  if (selectedId) {
                    updateElement(selectedId, updates);
                    store._pushHistory();
                    setStatusMessage("속성 변경됨");
                  }
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <ExportOverlay
        exportSession={exportSession}
        productId={productId}
        resultRef={resultRef}
        retryRef={retryRef}
        onRetry={handleExport}
      />
    </div>
  );
}

function getElementTypeName(type: string): string {
  switch (type) {
    case "text":
      return "텍스트";
    case "image":
      return "이미지";
    case "rect":
      return "사각형";
    default:
      return "요소";
  }
}

function getExportStatusMessage(session: ExportSession): string {
  switch (session.stage) {
    case "generating":
      return "이미지를 만드는 중입니다...";
    case "uploading":
      return "이미지를 올리는 중입니다...";
    case "processing":
      return "이미지를 처리하는 중입니다...";
    case "done":
      return "내보내기 완료! 상품 상세 화면에서 확인하세요.";
    case "failed":
      return "내보내기 실패. 다시 시도해주세요.";
  }
}
