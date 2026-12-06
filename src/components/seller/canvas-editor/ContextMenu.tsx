"use client";

/**
 * ContextMenu — 요소 우클릭 메뉴
 * 삭제, 겹침 순서(앞으로/뒤로/맨앞/맨뒤) 액션 제공.
 * 외부 클릭·ESC 시 닫힘.
 */

import { useEffect, useRef } from "react";

interface Props {
  x: number;
  y: number;
  onClose: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
}

export default function ContextMenu({
  x,
  y,
  onClose,
  onDelete,
  onDuplicate,
  onBringForward,
  onSendBackward,
  onBringToFront,
  onSendToBack,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  // Keep menu inside viewport
  const menuWidth = 160;
  const menuHeight = 200;
  const adjustedX = Math.min(x, window.innerWidth - menuWidth - 8);
  const adjustedY = Math.min(y, window.innerHeight - menuHeight - 8);

  function item(label: string, onClick: () => void, danger = false) {
    return (
      <button
        type="button"
        onClick={() => { onClick(); onClose(); }}
        style={{
          display: "block",
          width: "100%",
          padding: "7px 14px",
          fontSize: 13,
          textAlign: "left",
          background: "none",
          border: "none",
          cursor: "pointer",
          color: danger ? "#dc2626" : "#1e293b",
          fontWeight: danger ? 600 : 400,
          borderRadius: 4,
          lineHeight: "18px",
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.background = danger ? "#fef2f2" : "#f8fafc";
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.background = "none";
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="요소 메뉴"
      style={{
        position: "fixed",
        top: adjustedY,
        left: adjustedX,
        width: menuWidth,
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 8,
        boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
        zIndex: 200,
        padding: "4px 0",
      }}
    >
      {item("삭제", onDelete, true)}
      {item("복제", onDuplicate)}
      <div style={{ height: 1, background: "#f1f5f9", margin: "4px 0" }} />
      {item("앞으로 한 단계", onBringForward)}
      {item("뒤로 한 단계", onSendBackward)}
      {item("맨 앞으로", onBringToFront)}
      {item("맨 뒤로", onSendToBack)}
    </div>
  );
}
