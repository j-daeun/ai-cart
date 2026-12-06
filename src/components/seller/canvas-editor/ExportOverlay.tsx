"use client";

/**
 * ExportOverlay — 내보내기 진행 상태 오버레이 (FR-028~034)
 * 완료 시 포커스 → 상품 상세 링크 (resultRef)
 * 실패 시 포커스 → 재시도 버튼 (retryRef)
 */

import type { ExportSession } from "@/lib/canvas-editor/types";

interface Props {
  exportSession: ExportSession | null;
  productId: string;
  resultRef: React.MutableRefObject<HTMLAnchorElement | null>;
  retryRef: React.MutableRefObject<HTMLButtonElement | null>;
  onRetry: () => void;
}

export default function ExportOverlay({
  exportSession,
  productId,
  resultRef,
  retryRef,
  onRetry,
}: Props) {
  if (!exportSession) return null;

  const { stage, failureType, errorHint } = exportSession;

  if (stage === "done") {
    return (
      <div
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          background: "#ecfdf5",
          border: "1px solid #6ee7b7",
          borderRadius: 8,
          padding: "16px 20px",
          zIndex: 60,
          maxWidth: 320,
        }}
      >
        <p className="text-sm text-green-800 font-medium mb-2">
          내보내기 완료!
        </p>
        <a
          ref={resultRef}
          href={`/products/${productId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block px-4 py-2 bg-green-600 text-white text-sm rounded focus:outline-none focus:ring-2 focus:ring-green-500 hover:bg-green-700"
        >
          상품 상세 화면 보기 ↗
        </a>
      </div>
    );
  }

  if (stage === "failed") {
    const hasRetry = failureType !== "file_problem";

    return (
      <div
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          background: "#fef2f2",
          border: "1px solid #fca5a5",
          borderRadius: 8,
          padding: "16px 20px",
          zIndex: 60,
          maxWidth: 320,
        }}
      >
        <p className="text-sm text-red-800 font-medium mb-1">내보내기 실패</p>
        {errorHint && (
          <p className="text-xs text-red-700 mb-2">{errorHint}</p>
        )}
        {hasRetry && (
          <button
            ref={retryRef}
            type="button"
            onClick={onRetry}
            className="px-4 py-2 bg-red-600 text-white text-sm rounded focus:outline-none focus:ring-2 focus:ring-red-500 hover:bg-red-700"
          >
            {failureType === "png_generation"
              ? "내보내기 다시 시도"
              : failureType === "transfer"
                ? "다시 올리기"
                : "다시 처리"}
          </button>
        )}
      </div>
    );
  }

  // In-progress stages: generating, uploading, processing
  const stageLabel = {
    generating: "이미지를 만드는 중...",
    uploading: "올리는 중...",
    processing: "처리 중...",
  }[stage as "generating" | "uploading" | "processing"];

  return (
    <div
      style={{
        position: "fixed",
        bottom: 24,
        right: 24,
        background: "#eff6ff",
        border: "1px solid #93c5fd",
        borderRadius: 8,
        padding: "16px 20px",
        zIndex: 60,
        maxWidth: 320,
        display: "flex",
        alignItems: "center",
        gap: 12,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          width: 16,
          height: 16,
          border: "2px solid #3b82f6",
          borderTopColor: "transparent",
          borderRadius: "50%",
          animation: "spin 0.8s linear infinite",
        }}
      />
      <span className="text-sm text-blue-800">{stageLabel}</span>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
