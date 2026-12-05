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

  return (
    <aside style={panelStyle}>
      <PanelHeader>이미지</PanelHeader>
      <div style={{ padding: "12px 16px" }}>
        <p className="text-xs text-slate-400">편집할 속성이 없습니다.</p>
      </div>
    </aside>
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
    if (content !== element.content) onUpdate({ content });
  }

  function commitFontSize() {
    const n = parseInt(fontSize, 10);
    if (!isNaN(n) && n > 0 && n !== element.fontSize) onUpdate({ fontSize: n });
  }

  function commitColor(val: string) {
    if (val !== element.color) onUpdate({ color: val });
  }

  return (
    <aside style={panelStyle}>
      <PanelHeader>텍스트</PanelHeader>

      <div style={fieldGroupStyle}>
        <Field label="내용">
          <textarea
            id="text-content"
            value={content}
            rows={3}
            onChange={(e) => setContent(e.target.value)}
            onBlur={commitContent}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) e.currentTarget.blur();
            }}
            style={textareaStyle}
          />
        </Field>

        <Field label="글자 크기 (px)">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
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
              style={{ ...inputStyle, width: 72 }}
            />
            <span style={{ fontSize: 11, color: "#94a3b8" }}>px</span>
          </div>
        </Field>

        <Field label="색상">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <input
              id="text-color"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              onBlur={() => commitColor(color)}
              style={colorInputStyle}
            />
            <span style={{ fontSize: 12, fontFamily: "monospace", color: "#475569" }}>
              {color.toUpperCase()}
            </span>
          </div>
        </Field>
      </div>
    </aside>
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
    if (val !== element.color) onUpdate({ color: val });
  }

  return (
    <aside style={panelStyle}>
      <PanelHeader>사각형</PanelHeader>

      <div style={fieldGroupStyle}>
        <Field label="채우기 색상">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <input
              id="rect-color"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              onBlur={() => commitColor(color)}
              style={colorInputStyle}
            />
            <span style={{ fontSize: 12, fontFamily: "monospace", color: "#475569" }}>
              {color.toUpperCase()}
            </span>
          </div>
        </Field>
      </div>
    </aside>
  );
}

function PanelHeader({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        padding: "10px 16px",
        borderBottom: "1px solid #f1f5f9",
        display: "flex",
        alignItems: "center",
        gap: 6,
      }}
    >
      <span
        style={{
          width: 3,
          height: 14,
          borderRadius: 2,
          background: "#6366f1",
          display: "inline-block",
          flexShrink: 0,
        }}
      />
      <span style={{ fontSize: 12, fontWeight: 600, color: "#1e293b" }}>{children} 속성</span>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <label style={{ fontSize: 11, fontWeight: 500, color: "#64748b", letterSpacing: "0.02em" }}>
        {label}
      </label>
      {children}
    </div>
  );
}

// ── Shared styles ─────────────────────────────────────────────

const panelStyle: React.CSSProperties = {
  width: 220,
  borderLeft: "1px solid #e2e8f0",
  background: "#ffffff",
  display: "flex",
  flexDirection: "column",
  flexShrink: 0,
};

const fieldGroupStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 16,
  padding: "14px 16px",
};

const inputStyle: React.CSSProperties = {
  height: 30,
  padding: "0 8px",
  fontSize: 13,
  color: "#1e293b",
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  borderRadius: 5,
  outline: "none",
};

const textareaStyle: React.CSSProperties = {
  width: "100%",
  padding: "6px 8px",
  fontSize: 13,
  color: "#1e293b",
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  borderRadius: 5,
  outline: "none",
  resize: "vertical",
  lineHeight: 1.5,
};

const colorInputStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  padding: 2,
  border: "1px solid #e2e8f0",
  borderRadius: 6,
  cursor: "pointer",
  background: "white",
};
