"use client";

/**
 * EditorToolbar — 편집기 툴바 (FR-024, contracts/editor-route.md §접근성 계약)
 * 모든 버튼: <button>, aria-label 명시, disabled 상태 반영
 */

interface Props {
  isLocked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  onAddText: () => void;
  onAddImage: () => void;
  onAddRect: () => void;
  onDelete: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExport: () => void;
}

export default function EditorToolbar({
  isLocked,
  canUndo,
  canRedo,
  hasSelection,
  onAddText,
  onAddImage,
  onAddRect,
  onDelete,
  onBringForward,
  onSendBackward,
  onBringToFront,
  onSendToBack,
  onUndo,
  onRedo,
  onExport,
}: Props) {
  const addDisabled = isLocked;
  const selectionDisabled = isLocked || !hasSelection;

  return (
    <div
      role="toolbar"
      aria-label="편집기 도구"
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        padding: "12px 16px",
        borderBottom: "1px solid #e5e7eb",
        background: "#f9fafb",
      }}
    >
      {/* Add elements */}
      <ToolbarButton
        label="텍스트 추가"
        disabled={addDisabled}
        onClick={onAddText}
      >
        텍스트
      </ToolbarButton>
      <ToolbarButton
        label="이미지 추가"
        disabled={addDisabled}
        onClick={onAddImage}
      >
        이미지
      </ToolbarButton>
      <ToolbarButton
        label="사각형 추가"
        disabled={addDisabled}
        onClick={onAddRect}
      >
        사각형
      </ToolbarButton>

      <ToolbarSeparator />

      {/* Selection actions */}
      <ToolbarButton
        label="선택 요소 삭제"
        disabled={selectionDisabled}
        onClick={onDelete}
      >
        삭제
      </ToolbarButton>

      <ToolbarSeparator />

      {/* Z-order */}
      <ToolbarButton
        label="앞으로 (한 단계 위)"
        disabled={selectionDisabled}
        onClick={onBringForward}
      >
        앞으로
      </ToolbarButton>
      <ToolbarButton
        label="뒤로 (한 단계 아래)"
        disabled={selectionDisabled}
        onClick={onSendBackward}
      >
        뒤로
      </ToolbarButton>
      <ToolbarButton
        label="맨 앞으로"
        disabled={selectionDisabled}
        onClick={onBringToFront}
      >
        맨 앞
      </ToolbarButton>
      <ToolbarButton
        label="맨 뒤로"
        disabled={selectionDisabled}
        onClick={onSendToBack}
      >
        맨 뒤
      </ToolbarButton>

      <ToolbarSeparator />

      {/* Undo/redo */}
      <ToolbarButton
        label="실행 취소 (Ctrl+Z)"
        disabled={isLocked || !canUndo}
        onClick={onUndo}
      >
        실행 취소
      </ToolbarButton>
      <ToolbarButton
        label="다시 실행 (Ctrl+Shift+Z)"
        disabled={isLocked || !canRedo}
        onClick={onRedo}
      >
        다시 실행
      </ToolbarButton>

      <ToolbarSeparator />

      {/* Export */}
      <ToolbarButton
        label="내보내기"
        disabled={isLocked}
        onClick={onExport}
        variant="primary"
      >
        내보내기
      </ToolbarButton>
    </div>
  );
}

function ToolbarButton({
  label,
  disabled,
  onClick,
  variant = "default",
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  variant?: "default" | "primary";
  children: React.ReactNode;
}) {
  const base =
    "px-3 py-1.5 text-sm rounded font-medium focus:outline-none focus:ring-2 focus:ring-offset-1";
  const styles =
    variant === "primary"
      ? `${base} bg-indigo-600 text-white hover:bg-indigo-700 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed`
      : `${base} bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 focus:ring-gray-400 disabled:opacity-50 disabled:cursor-not-allowed`;

  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={onClick}
      className={styles}
    >
      {children}
    </button>
  );
}

function ToolbarSeparator() {
  return (
    <div
      aria-hidden="true"
      style={{ width: 1, background: "#d1d5db", margin: "0 4px" }}
    />
  );
}
