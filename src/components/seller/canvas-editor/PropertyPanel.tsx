"use client";

/**
 * PropertyPanel — 선택된 요소의 속성 편집 패널 (FR-012, FR-013)
 * 각 필드 blur/Enter 확정 시 Zustand 갱신 + pushHistory
 */

import { useState, useEffect } from "react";
import type { CanvasElement } from "@/lib/canvas-editor/types";

interface Props {
  element: CanvasElement | null;
  onUpdate: (updates: Partial<CanvasElement>) => void;
}

export default function PropertyPanel({ element, onUpdate }: Props) {
  if (!element) return null;

  if (element.type === "text") {
    return <TextPanel element={element} onUpdate={onUpdate} />;
  }

  if (element.type === "rect") {
    return <RectPanel element={element} onUpdate={onUpdate} />;
  }

  // Image elements have no editable properties in this panel
  return (
    <div style={{ padding: 16, minWidth: 200 }}>
      <p className="text-sm text-gray-500">이미지 요소는 편집할 속성이 없습니다.</p>
    </div>
  );
}

function TextPanel({
  element,
  onUpdate,
}: {
  element: Extract<CanvasElement, { type: "text" }>;
  onUpdate: (updates: Partial<CanvasElement>) => void;
}) {
  const [content, setContent] = useState(element.content);
  const [fontSize, setFontSize] = useState(String(element.fontSize));
  const [color, setColor] = useState(element.color);

  useEffect(() => {
    setContent(element.content);
    setFontSize(String(element.fontSize));
    setColor(element.color);
  }, [element.id, element.content, element.fontSize, element.color]);

  function commitContent() {
    if (content !== element.content) {
      onUpdate({ content });
    }
  }

  function commitFontSize() {
    const n = parseInt(fontSize, 10);
    if (!isNaN(n) && n > 0 && n !== element.fontSize) {
      onUpdate({ fontSize: n });
    }
  }

  function commitColor(val: string) {
    if (val !== element.color) {
      onUpdate({ color: val });
    }
  }

  return (
    <div
      style={{ padding: 16, minWidth: 200, borderLeft: "1px solid #e5e7eb" }}
    >
      <h3 className="text-sm font-semibold mb-3">텍스트 속성</h3>

      <div className="mb-3">
        <label htmlFor="text-content" className="block text-xs text-gray-600 mb-1">
          내용
        </label>
        <textarea
          id="text-content"
          value={content}
          rows={3}
          onChange={(e) => setContent(e.target.value)}
          onBlur={commitContent}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.currentTarget.blur();
            }
          }}
          className="w-full border border-gray-300 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      <div className="mb-3">
        <label htmlFor="text-fontsize" className="block text-xs text-gray-600 mb-1">
          글자 크기 (px)
        </label>
        <input
          id="text-fontsize"
          type="number"
          min={1}
          value={fontSize}
          onChange={(e) => setFontSize(e.target.value)}
          onBlur={commitFontSize}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="w-full border border-gray-300 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      <div className="mb-3">
        <label htmlFor="text-color" className="block text-xs text-gray-600 mb-1">
          색상
        </label>
        <div className="flex items-center gap-2">
          <input
            id="text-color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            onBlur={() => commitColor(color)}
            className="w-10 h-8 border border-gray-300 rounded cursor-pointer"
          />
          <span className="text-sm font-mono text-gray-500">{color}</span>
        </div>
      </div>
    </div>
  );
}

function RectPanel({
  element,
  onUpdate,
}: {
  element: Extract<CanvasElement, { type: "rect" }>;
  onUpdate: (updates: Partial<CanvasElement>) => void;
}) {
  const [color, setColor] = useState(element.color);

  useEffect(() => {
    setColor(element.color);
  }, [element.id, element.color]);

  function commitColor(val: string) {
    if (val !== element.color) {
      onUpdate({ color: val });
    }
  }

  return (
    <div
      style={{ padding: 16, minWidth: 200, borderLeft: "1px solid #e5e7eb" }}
    >
      <h3 className="text-sm font-semibold mb-3">사각형 속성</h3>

      <div className="mb-3">
        <label htmlFor="rect-color" className="block text-xs text-gray-600 mb-1">
          색상
        </label>
        <div className="flex items-center gap-2">
          <input
            id="rect-color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            onBlur={() => commitColor(color)}
            className="w-10 h-8 border border-gray-300 rounded cursor-pointer"
          />
          <span className="text-sm font-mono text-gray-500">{color}</span>
        </div>
      </div>
    </div>
  );
}
