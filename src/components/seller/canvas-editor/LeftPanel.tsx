"use client";

/**
 * LeftPanel — 요소 추가 허브 (텍스트/이미지/도형 섹션)
 * isOpen=true 일 때 180px, false 일 때 36px 로 접힘.
 */

interface Props {
  isOpen: boolean;
  onToggle: () => void;
  isLocked: boolean;
  onAddTitle: () => void;
  onAddBody: () => void;
  onAddImage: () => void;
  onAddRect: () => void;
  onAddCircle: () => void;
  onAddStar: () => void;
}

const PANEL_WIDTH = 180;
const COLLAPSED_WIDTH = 36;

export default function LeftPanel({
  isOpen,
  onToggle,
  isLocked,
  onAddTitle,
  onAddBody,
  onAddImage,
  onAddRect,
  onAddCircle,
  onAddStar,
}: Props) {
  return (
    <div
      style={{
        width: isOpen ? PANEL_WIDTH : COLLAPSED_WIDTH,
        flexShrink: 0,
        background: "#ffffff",
        borderRight: "1px solid #e2e8f0",
        display: "flex",
        flexDirection: "column",
        transition: "width 0.15s ease",
        overflow: "hidden",
        userSelect: "none",
      }}
    >
      {/* Toggle button */}
      <button
        type="button"
        aria-label={isOpen ? "패널 접기" : "패널 열기"}
        onClick={onToggle}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: isOpen ? "flex-end" : "center",
          height: 36,
          padding: "0 8px",
          border: "none",
          borderBottom: "1px solid #f1f5f9",
          background: "none",
          cursor: "pointer",
          color: "#64748b",
          fontSize: 14,
          flexShrink: 0,
        }}
      >
        {isOpen ? "◀" : "▶"}
      </button>

      {/* Content — hidden when collapsed */}
      {isOpen && (
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
          <Section title="텍스트">
            <PanelItem
              label="타이틀"
              description="큰 제목 텍스트"
              disabled={isLocked}
              onClick={onAddTitle}
              preview={<span style={{ fontSize: 15, fontWeight: 700 }}>제목</span>}
            />
            <PanelItem
              label="설명글"
              description="본문 텍스트"
              disabled={isLocked}
              onClick={onAddBody}
              preview={<span style={{ fontSize: 11 }}>내용</span>}
            />
          </Section>

          <Section title="이미지">
            <PanelItem
              label="이미지 추가"
              description="JPG, PNG, WebP"
              disabled={isLocked}
              onClick={onAddImage}
              preview={<span style={{ fontSize: 16 }}>🖼</span>}
            />
          </Section>

          <Section title="도형">
            <PanelItem
              label="사각형"
              disabled={isLocked}
              onClick={onAddRect}
              noBg
              preview={
                <div
                  style={{
                    width: 20,
                    height: 14,
                    background: "#9ca3af",
                  }}
                />
              }
            />
            <PanelItem
              label="원형"
              disabled={isLocked}
              onClick={onAddCircle}
              noBg
              preview={
                <div
                  style={{
                    width: 16,
                    height: 16,
                    background: "#9ca3af",
                    borderRadius: "50%",
                  }}
                />
              }
            />
            <PanelItem
              label="별"
              disabled={isLocked}
              onClick={onAddStar}
              noBg
              preview={<span style={{ fontSize: 16, lineHeight: 1, color: "#9ca3af" }}>★</span>}
            />
          </Section>
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 4 }}>
      <div
        style={{
          padding: "6px 12px 4px",
          fontSize: 10,
          fontWeight: 600,
          color: "#94a3b8",
          letterSpacing: "0.08em",
          textTransform: "uppercase",
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

function PanelItem({
  label,
  description,
  disabled,
  onClick,
  preview,
  noBg = false,
}: {
  label: string;
  description?: string;
  disabled: boolean;
  onClick: () => void;
  preview?: React.ReactNode;
  noBg?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        padding: "7px 12px",
        border: "none",
        background: "none",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.4 : 1,
        textAlign: "left",
      }}
      onMouseEnter={(e) => {
        if (!disabled)
          (e.currentTarget as HTMLButtonElement).style.background = "#f8fafc";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = "none";
      }}
    >
      {preview && (
        <div
          style={{
            width: 28,
            height: 28,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: noBg ? "transparent" : "#f1f5f9",
            borderRadius: noBg ? 0 : 6,
            flexShrink: 0,
          }}
        >
          {preview}
        </div>
      )}
      <div>
        <div style={{ fontSize: 12, fontWeight: 500, color: "#1e293b", lineHeight: "16px" }}>
          {label}
        </div>
        {description && (
          <div style={{ fontSize: 10, color: "#94a3b8", lineHeight: "14px" }}>
            {description}
          </div>
        )}
      </div>
    </button>
  );
}
