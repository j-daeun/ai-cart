"use client";

/**
 * EditorToolbar — 편집기 상단 툴바 (개편)
 * 왼쪽: 상품명 + 상세 보기 링크
 * 오른쪽: 되돌리기 / 다시실행 / 저장
 * 요소 추가·삭제·겹침 순서 버튼은 LeftPanel / ContextMenu 로 이동.
 */

interface Props {
  isLocked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  productName: string;
  productId: string;
  onUndo: () => void;
  onRedo: () => void;
  onExport: () => void;
}

export default function EditorToolbar({
  isLocked,
  canUndo,
  canRedo,
  productName,
  productId,
  onUndo,
  onRedo,
  onExport,
}: Props) {
  return (
    <div
      role="toolbar"
      aria-label="편집기 도구"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 16px",
        height: 52,
        borderBottom: "1px solid #e2e8f0",
        background: "#ffffff",
        boxShadow: "0 1px 3px 0 rgb(0 0 0 / 0.04)",
        flexShrink: 0,
      }}
    >
      {/* 사이트 로고 */}
      <span
        style={{
          fontSize: 14,
          fontWeight: 700,
          color: "#6366f1",
          letterSpacing: "-0.02em",
          flexShrink: 0,
          marginRight: 4,
        }}
      >
        AI Cart
      </span>

      {/* 구분선 */}
      <div style={{ width: 1, height: 18, background: "#e2e8f0", flexShrink: 0 }} />

      {/* 상품명 + 상세 보기 */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "#1e293b",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: 200,
          }}
          title={productName}
        >
          {productName}
        </span>
        <a
          href={`/products/${productId}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="상품 상세 새 탭에서 보기"
          style={{
            fontSize: 11,
            color: "#6366f1",
            textDecoration: "none",
            border: "1px solid #e0e7ff",
            borderRadius: 4,
            padding: "2px 7px",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLAnchorElement).style.background = "#eef2ff";
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLAnchorElement).style.background = "none";
          }}
        >
          상세 보기 ↗
        </a>
      </div>

      {/* 스페이서 */}
      <div style={{ flex: 1 }} />

      {/* 되돌리기 / 다시실행 */}
      <BtnGroup>
        <GroupBtn
          label="되돌리기 (Ctrl+Z)"
          disabled={isLocked || !canUndo}
          onClick={onUndo}
        >
          ↩ 되돌리기
        </GroupBtn>
        <GroupBtn
          label="다시실행 (Ctrl+Shift+Z)"
          disabled={isLocked || !canRedo}
          onClick={onRedo}
          last
        >
          ↪ 다시실행
        </GroupBtn>
      </BtnGroup>

      {/* 저장 */}
      <button
        type="button"
        aria-label="저장"
        disabled={isLocked}
        onClick={onExport}
        className="px-4 py-1.5 text-sm font-semibold rounded-md bg-indigo-600 text-white
                   hover:bg-indigo-700 active:bg-indigo-800
                   focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:ring-offset-1
                   disabled:opacity-40 disabled:cursor-not-allowed
                   transition-colors duration-100"
      >
        저장
      </button>
    </div>
  );
}

function BtnGroup({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        borderRadius: 6,
        border: "1px solid #e2e8f0",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {children}
    </div>
  );
}

function GroupBtn({
  label,
  disabled,
  onClick,
  last = false,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        padding: "4px 10px",
        fontSize: 12,
        fontWeight: 500,
        color: "#374151",
        background: "white",
        border: "none",
        borderRight: last ? "none" : "1px solid #e2e8f0",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.4 : 1,
        whiteSpace: "nowrap",
        lineHeight: "20px",
        transition: "background 0.1s",
      }}
      onMouseEnter={(e) => {
        if (!disabled)
          (e.currentTarget as HTMLButtonElement).style.background = "#f8fafc";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = "white";
      }}
    >
      {children}
    </button>
  );
}
