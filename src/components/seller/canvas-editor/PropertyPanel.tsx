"use client";

/**
 * PropertyPanel — 선택된 요소의 속성 편집 패널
 *
 * T11: Hex 색상 직접 입력 (RGB 형식 거부 → Toast), 이미지 교체 버튼
 * T12: 텍스트 스타일 패널 (fontWeight 셀렉터, B/I/U/S 버튼, 편집 모드 연동)
 * S4: elements[] 배열 — 다중선택 시 텍스트·도형 패널 세로 쌓기, targetType별 onUpdate
 */

import { useState, useEffect, useRef } from "react";
import type { CanvasElement, TextSpan } from "@/lib/canvas-editor/types";

type TargetType = "text" | "shape" | "image";

interface Props {
  elements: CanvasElement[];
  isEditing: boolean;
  onUpdate: (updates: Partial<CanvasElement>, targetType: TargetType) => void;
  onShowToast: (message: string, type: "info" | "error" | "success") => void;
  onReplaceImage: (objectUrl: string) => void;
  onColorChangeInEditMode: (hex: string, savedRange: Range | null) => void;
}

function shapeTitle(type: string, count: number): string {
  if (count > 1) return "도형";
  switch (type) {
    case "rect": return "사각형";
    case "circle": return "원형";
    case "star": return "별";
    default: return "도형";
  }
}

export default function PropertyPanel({
  elements,
  isEditing,
  onUpdate,
  onShowToast,
  onReplaceImage,
  onColorChangeInEditMode,
}: Props) {
  if (elements.length === 0) return null;

  const textEls = elements.filter(
    (e): e is Extract<CanvasElement, { type: "text" }> => e.type === "text",
  );
  const shapeEls = elements.filter((e) =>
    e.type === "rect" || e.type === "circle" || e.type === "star",
  );
  const imageEls = elements.filter((e) => e.type === "image");

  if (textEls.length === 0 && shapeEls.length === 0 && imageEls.length === 0) {
    return null;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflowY: "auto" }}>
      {textEls.length > 0 && (
        <TextPanel
          element={textEls[0]}
          isEditing={isEditing}
          onUpdate={(updates) => onUpdate(updates, "text")}
          onShowToast={onShowToast}
          onColorChangeInEditMode={onColorChangeInEditMode}
        />
      )}
      {shapeEls.length > 0 && (
        <ShapeColorPanel
          title={shapeTitle(shapeEls[0].type, shapeEls.length)}
          colorId="shape-color"
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          color={(shapeEls[0] as any).color as string}
          onUpdate={(updates) => onUpdate(updates, "shape")}
          onShowToast={onShowToast}
        />
      )}
      {imageEls.length === 1 && (
        <ImagePanel onReplaceImage={onReplaceImage} />
      )}
    </div>
  );
}

// ----- Text panel -----

type StyleKey = "bold" | "italic" | "underline" | "strikethrough";

function TextPanel({
  element,
  isEditing,
  onUpdate,
  onShowToast,
  onColorChangeInEditMode,
}: {
  element: Extract<CanvasElement, { type: "text" }>;
  isEditing: boolean;
  onUpdate: (updates: Partial<CanvasElement>) => void;
  onShowToast: (message: string, type: "info" | "error" | "success") => void;
  onColorChangeInEditMode: (hex: string, savedRange: Range | null) => void;
}) {
  const [fontSize, setFontSize] = useState(String(element.fontSize));
  // Saves the contentEditable selection before hex input steals focus
  const savedSelectionRef = useRef<Range | null>(null);

  useEffect(() => {
    setFontSize(String(element.fontSize));
  }, [element.id, element.fontSize]);

  // Type-safe wrapper for TextElement updates
  function update(partial: Partial<{ spans: TextSpan[]; fontSize: number; fontWeight: "300" | "400" | "700"; align: "left" | "center" | "right"; color: string }>) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onUpdate(partial as any as Partial<CanvasElement>);
  }

  function commitFontSize() {
    const n = parseInt(fontSize, 10);
    if (!isNaN(n) && n > 0 && n !== element.fontSize) update({ fontSize: n });
  }

  function handleColorChange(hex: string) {
    if (isEditing) {
      // Delegate to CanvasEditor: it focuses the overlay, restores selection, and execCommand
      onColorChangeInEditMode(hex, savedSelectionRef.current);
      savedSelectionRef.current = null;
      return;
    }
    if (hex !== element.color) update({ color: hex });
  }

  function toggleStyle(key: StyleKey) {
    const isActive = element.spans.some((s) => s[key]);
    update({
      spans: element.spans.map((s) => ({
        ...s,
        [key]: !isActive ? true : undefined,
      })),
    });
  }

  const styleButtons: Array<{
    key: StyleKey;
    label: string;
    exec: string;
    labelStyle: React.CSSProperties;
  }> = [
    { key: "bold", label: "B", exec: "bold", labelStyle: { fontWeight: 700 } },
    { key: "italic", label: "I", exec: "italic", labelStyle: { fontStyle: "italic" } },
    {
      key: "underline",
      label: "U",
      exec: "underline",
      labelStyle: { textDecoration: "underline" },
    },
    {
      key: "strikethrough",
      label: "S",
      exec: "strikeThrough",
      labelStyle: { textDecoration: "line-through" },
    },
  ];

  return (
    <aside
      data-property-panel
      style={panelStyle}
      onMouseDown={(e) => {
        if (!isEditing) return;
        const target = e.target as HTMLElement;
        // Allow hex text input to receive focus (save selection first so we can restore it later)
        if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "text") {
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0) {
            savedSelectionRef.current = sel.getRangeAt(0).cloneRange();
          }
          return; // allow focus — CanvasEditor.onBlur detects this and keeps editingId alive
        }
        // All other controls (select, number input, color picker, buttons):
        // prevent focus from moving away from contentEditable.
        e.preventDefault();
      }}
    >
      <PanelHeader>텍스트</PanelHeader>

      <div style={fieldGroupStyle}>
        {/* Font weight */}
        <Field label="굵기">
          <select
            id="text-fontweight"
            value={element.fontWeight}
            onChange={(e) =>
              update({ fontWeight: e.target.value as "300" | "400" | "700" })
            }
            style={selectStyle}
          >
            <option value="300">가늘게</option>
            <option value="400">보통</option>
            <option value="700">굵게</option>
          </select>
        </Field>

        {/* Style toggle buttons (B / I / U / S) */}
        <Field label="스타일">
          <div style={{ display: "flex", gap: 4 }}>
            {styleButtons.map(({ key, label, exec, labelStyle }) => {
              const isActive = element.spans.some((s) => s[key]);
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={label}
                  aria-pressed={isActive}
                  style={{
                    ...styleButtonBase,
                    background: isActive ? "#e0e7ff" : "white",
                    color: isActive ? "#4338ca" : "#374151",
                    ...labelStyle,
                  }}
                  // onMouseDown with preventDefault keeps contentEditable focused during editing
                  onMouseDown={(e) => {
                    if (isEditing) {
                      e.preventDefault();
                      document.execCommand(exec);
                    }
                  }}
                  onClick={() => {
                    if (!isEditing) {
                      toggleStyle(key);
                    }
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </Field>

        {/* Alignment buttons (L / C / R) */}
        <Field label="정렬">
          <div style={{ display: "flex", gap: 4 }}>
            {(["left", "center", "right"] as const).map((alignValue) => {
              const label = alignValue === "left" ? "L" : alignValue === "center" ? "C" : "R";
              const isActive = (element.align ?? "left") === alignValue;
              return (
                <button
                  key={alignValue}
                  type="button"
                  aria-label={label}
                  aria-pressed={isActive}
                  style={{
                    ...styleButtonBase,
                    background: isActive ? "#e0e7ff" : "white",
                    color: isActive ? "#4338ca" : "#374151",
                  }}
                  onClick={() => update({ align: alignValue })}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </Field>

        {/* Font size */}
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

        {/* Color */}
        <Field label="색상">
          <HexColorField
            id="text-color"
            value={element.color}
            onChange={handleColorChange}
            onError={(msg) => onShowToast(msg, "error")}
          />
        </Field>
      </div>
    </aside>
  );
}

// ----- Image panel -----

function ImagePanel({ onReplaceImage }: { onReplaceImage: (url: string) => void }) {
  function handleReplace() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp";
    input.onchange = (ev) => {
      const file = (ev.target as HTMLInputElement).files?.[0];
      if (!file) return;
      onReplaceImage(URL.createObjectURL(file));
    };
    input.click();
  }

  return (
    <aside style={panelStyle}>
      <PanelHeader>이미지</PanelHeader>
      <div style={fieldGroupStyle}>
        <button
          type="button"
          aria-label="이미지 교체"
          onClick={handleReplace}
          style={secondaryButtonStyle}
        >
          이미지 교체
        </button>
      </div>
    </aside>
  );
}

// ----- Shared shape color panel (rect / circle / star) -----

function ShapeColorPanel({
  title,
  colorId,
  color,
  onUpdate,
  onShowToast,
}: {
  title: string;
  colorId: string;
  color: string;
  onUpdate: (updates: Partial<CanvasElement>) => void;
  onShowToast: (message: string, type: "info" | "error" | "success") => void;
}) {
  function handleColorChange(hex: string) {
    if (hex !== color)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onUpdate({ color: hex } as any as Partial<CanvasElement>);
  }

  return (
    <aside style={panelStyle}>
      <PanelHeader>{title}</PanelHeader>
      <div style={fieldGroupStyle}>
        <Field label="채우기 색상">
          <HexColorField
            id={colorId}
            value={color}
            onChange={handleColorChange}
            onError={(msg) => onShowToast(msg, "error")}
          />
        </Field>
      </div>
    </aside>
  );
}

// ----- HexColorField -----

function HexColorField({
  id,
  value,
  onChange,
  onError,
}: {
  id: string;
  value: string; // "#RRGGBB"
  onChange: (hex: string) => void;
  onError: (message: string) => void;
}) {
  const [hexText, setHexText] = useState(value.replace(/^#/, "").toUpperCase());

  useEffect(() => {
    setHexText(value.replace(/^#/, "").toUpperCase());
  }, [value]);

  function commitHex() {
    const raw = hexText.trim();
    if (/^rgb/i.test(raw)) {
      onError("RGB 형식은 지원하지 않습니다. HEX 코드(예: FF0000)로 입력해주세요.");
      setHexText(value.replace(/^#/, "").toUpperCase());
      return;
    }
    const clean = raw.replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      onChange(`#${clean.toUpperCase()}`);
    } else {
      setHexText(value.replace(/^#/, "").toUpperCase());
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="color-swatch-full"
        style={colorInputStyle}
        aria-label="색상 선택기"
      />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          border: "1px solid #e2e8f0",
          borderRadius: 5,
          overflow: "hidden",
          background: "#f8fafc",
          height: 30,
        }}
      >
        <span
          style={{
            padding: "0 5px 0 8px",
            color: "#94a3b8",
            fontSize: 13,
            fontFamily: "monospace",
            userSelect: "none",
          }}
        >
          #
        </span>
        <input
          id={id}
          type="text"
          value={hexText}
          maxLength={6}
          placeholder="000000"
          onChange={(e) => setHexText(e.target.value.toUpperCase())}
          onBlur={commitHex}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // prevent Enter keypress from reaching contentEditable after blur
              e.currentTarget.blur();
            }
          }}
          style={{
            height: "100%",
            padding: "0 8px 0 0",
            fontSize: 13,
            fontFamily: "monospace",
            color: "#1e293b",
            background: "transparent",
            border: "none",
            outline: "none",
            width: 68,
          }}
        />
      </div>
    </div>
  );
}

// ----- Shared sub-components -----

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
      <span style={{ fontSize: 12, fontWeight: 600, color: "#1e293b" }}>
        {children} 속성
      </span>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <label
        style={{
          fontSize: 11,
          fontWeight: 500,
          color: "#64748b",
          letterSpacing: "0.02em",
        }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

// ----- Styles ─────────────────────────────────────────────────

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

const selectStyle: React.CSSProperties = {
  height: 30,
  padding: "0 8px",
  fontSize: 13,
  color: "#1e293b",
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  borderRadius: 5,
  outline: "none",
  width: "100%",
  cursor: "pointer",
};

const colorInputStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  padding: 0,
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
  background: "white",
  flexShrink: 0,
};

const styleButtonBase: React.CSSProperties = {
  width: 30,
  height: 30,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 13,
  border: "1px solid #e2e8f0",
  borderRadius: 5,
  cursor: "pointer",
  transition: "background 0.1s",
  flexShrink: 0,
};

const secondaryButtonStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: 32,
  padding: "0 12px",
  fontSize: 12,
  fontWeight: 500,
  color: "#374151",
  background: "#f8fafc",
  border: "1px solid #e2e8f0",
  borderRadius: 6,
  cursor: "pointer",
  width: "100%",
};
