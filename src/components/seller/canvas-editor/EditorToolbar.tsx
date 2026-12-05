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
  const selDisabled = isLocked || !hasSelection;

  return (
    <div
      role="toolbar"
      aria-label="편집기 도구"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "0 16px",
        height: 52,
        borderBottom: "1px solid #e2e8f0",
        background: "#ffffff",
        boxShadow: "0 1px 3px 0 rgb(0 0 0 / 0.04)",
        flexShrink: 0,
      }}
    >
      {/* 요소 추가 */}
      <BtnGroup>
        <GroupBtn label="텍스트 추가" disabled={addDisabled} onClick={onAddText}>
          T&nbsp;&nbsp;텍스트
        </GroupBtn>
        <GroupBtn label="이미지 추가" disabled={addDisabled} onClick={onAddImage}>
          이미지
        </GroupBtn>
        <GroupBtn label="사각형 추가" disabled={addDisabled} onClick={onAddRect} last>
          사각형
        </GroupBtn>
      </BtnGroup>

      <Divider />

      {/* 삭제 */}
      <BtnGroup>
        <GroupBtn label="선택 요소 삭제" disabled={selDisabled} onClick={onDelete} last danger>
          삭제
        </GroupBtn>
      </BtnGroup>

      <Divider />

      {/* Z-order */}
      <BtnGroup>
        <GroupBtn label="앞으로 (한 단계)" disabled={selDisabled} onClick={onBringForward}>
          앞으로
        </GroupBtn>
        <GroupBtn label="뒤로 (한 단계)" disabled={selDisabled} onClick={onSendBackward}>
          뒤로
        </GroupBtn>
        <GroupBtn label="맨 앞으로" disabled={selDisabled} onClick={onBringToFront}>
          맨앞
        </GroupBtn>
        <GroupBtn label="맨 뒤로" disabled={selDisabled} onClick={onSendToBack} last>
          맨뒤
        </GroupBtn>
      </BtnGroup>

      <Divider />

      {/* 히스토리 */}
      <BtnGroup>
        <GroupBtn label="실행 취소 (Ctrl+Z)" disabled={isLocked || !canUndo} onClick={onUndo}>
          ↩ 취소
        </GroupBtn>
        <GroupBtn label="다시 실행 (Ctrl+Y)" disabled={isLocked || !canRedo} onClick={onRedo} last>
          ↪ 다시
        </GroupBtn>
      </BtnGroup>

      {/* 스페이서 */}
      <div style={{ flex: 1 }} />

      {/* 내보내기 */}
      <button
        type="button"
        aria-label="내보내기"
        disabled={isLocked}
        onClick={onExport}
        className="px-4 py-1.5 text-sm font-semibold rounded-md bg-indigo-600 text-white
                   hover:bg-indigo-700 active:bg-indigo-800
                   focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:ring-offset-1
                   disabled:opacity-40 disabled:cursor-not-allowed
                   transition-colors duration-100"
      >
        내보내기 →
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
  danger = false,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  last?: boolean;
  danger?: boolean;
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
        color: danger ? "#dc2626" : "#374151",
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
        if (!disabled) (e.currentTarget as HTMLButtonElement).style.background = "#f8fafc";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = "white";
      }}
    >
      {children}
    </button>
  );
}

function Divider() {
  return (
    <div
      aria-hidden="true"
      style={{ width: 1, height: 20, background: "#e2e8f0", flexShrink: 0 }}
    />
  );
}
