"use client";

/**
 * Toast — 화면 상단 중앙 알림 컴포넌트
 * 토스트 목록은 CanvasEditor에서 state로 관리, 3초 후 자동 제거.
 */

export interface ToastItem {
  id: string;
  message: string;
  type: "info" | "error" | "success";
}

interface Props {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const colorMap = {
  info: { bg: "#1e293b", border: "#334155", text: "#f1f5f9" },
  error: { bg: "#450a0a", border: "#dc2626", text: "#fecaca" },
  success: { bg: "#052e16", border: "#16a34a", text: "#bbf7d0" },
};

export default function Toast({ toasts, onDismiss }: Props) {
  if (toasts.length === 0) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 64,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 300,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        pointerEvents: "none",
      }}
    >
      {toasts.map((toast) => {
        const colors = colorMap[toast.type];
        return (
          <div
            key={toast.id}
            role="alert"
            aria-live="assertive"
            style={{
              background: colors.bg,
              border: `1px solid ${colors.border}`,
              borderRadius: 8,
              padding: "10px 16px",
              color: colors.text,
              fontSize: 13,
              fontWeight: 500,
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
              display: "flex",
              alignItems: "center",
              gap: 8,
              pointerEvents: "auto",
              maxWidth: 400,
              lineHeight: 1.4,
            }}
          >
            <span style={{ flex: 1 }}>{toast.message}</span>
            <button
              type="button"
              aria-label="알림 닫기"
              onClick={() => onDismiss(toast.id)}
              style={{
                background: "none",
                border: "none",
                color: colors.text,
                cursor: "pointer",
                fontSize: 14,
                padding: "0 2px",
                opacity: 0.7,
                flexShrink: 0,
              }}
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
