"use client";

/**
 * CanvasResizeHandle — 캔버스 하단 드래그 그립 + 숫자 입력 필드 (FR-004, FR-005)
 * CANVAS_MIN_HEIGHT~CANVAS_MAX_HEIGHT 범위 클램핑
 */

import { useState, useRef } from "react";
import {
  CANVAS_WIDTH,
  CANVAS_MIN_HEIGHT,
  CANVAS_MAX_HEIGHT,
} from "@/lib/canvas-editor/constants";
import { useEditorStore } from "@/lib/canvas-editor/store";

interface Props {
  canvasHeight: number;
  isLocked: boolean;
}

export default function CanvasResizeHandle({ canvasHeight, isLocked }: Props) {
  const { setCanvasHeight, elements } = useEditorStore();
  const [inputValue, setInputValue] = useState(String(canvasHeight));
  const dragStartY = useRef<number | null>(null);
  const dragStartHeight = useRef<number>(canvasHeight);

  function clamp(h: number) {
    return Math.max(CANVAS_MIN_HEIGHT, Math.min(CANVAS_MAX_HEIGHT, h));
  }

  function checkElementsOutside(newHeight: number): boolean {
    return elements.some((el) => el.y + el.height > newHeight);
  }

  function applyHeight(newHeight: number) {
    const clamped = clamp(newHeight);
    if (checkElementsOutside(clamped)) {
      // Warn user but allow (FR-005)
      if (
        !window.confirm(
          `일부 요소가 캔버스 밖으로 나갑니다. 높이를 ${clamped}px로 줄이시겠습니까?`,
        )
      ) {
        setInputValue(String(canvasHeight));
        return;
      }
    }
    setCanvasHeight(clamped);
    setInputValue(String(clamped));
  }

  function handleMouseDown(e: React.MouseEvent) {
    if (isLocked) return;
    dragStartY.current = e.clientY;
    dragStartHeight.current = canvasHeight;

    function handleMouseMove(ev: MouseEvent) {
      if (dragStartY.current === null) return;
      const delta = ev.clientY - dragStartY.current;
      const newH = clamp(dragStartHeight.current + delta);
      setInputValue(String(newH));
      useEditorStore.setState({ canvasHeight: newH });
    }

    function handleMouseUp() {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      // Commit to history
      setCanvasHeight(clamp(dragStartHeight.current + (dragStartY.current ?? 0)));
      dragStartY.current = null;
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }

  return (
    <div
      style={{
        width: CANVAS_WIDTH,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        marginTop: 4,
      }}
    >
      {/* Drag grip */}
      <div
        role="separator"
        aria-label="캔버스 높이 조절 그립"
        onMouseDown={handleMouseDown}
        style={{
          width: "100%",
          height: 8,
          background: "#e5e7eb",
          cursor: isLocked ? "not-allowed" : "ns-resize",
          borderRadius: 4,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span style={{ fontSize: 10, color: "#9ca3af", letterSpacing: 4 }}>
          ···
        </span>
      </div>

      {/* Numeric input */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <label htmlFor="canvas-height-input" className="text-xs text-gray-500">
          높이 (px)
        </label>
        <input
          id="canvas-height-input"
          type="number"
          min={CANVAS_MIN_HEIGHT}
          max={CANVAS_MAX_HEIGHT}
          value={inputValue}
          disabled={isLocked}
          onChange={(e) => setInputValue(e.target.value)}
          onBlur={() => {
            const n = parseInt(inputValue, 10);
            if (!isNaN(n)) applyHeight(n);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="w-24 border border-gray-300 rounded px-2 py-0.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
        />
        <span className="text-xs text-gray-400">
          ({CANVAS_MIN_HEIGHT}~{CANVAS_MAX_HEIGHT})
        </span>
      </div>
    </div>
  );
}
