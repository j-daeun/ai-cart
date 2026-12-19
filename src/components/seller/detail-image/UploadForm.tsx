"use client";

/**
 * src/components/seller/detail-image/UploadForm.tsx
 *
 * 셀러 상세 이미지 업로드 Client Component.
 *
 * 상태 머신: idle → validating → requesting_url → uploading → processing → done
 *                                                              ↘ transfer_error  → 다시 올리기
 *                                                                       ↘ processing_error → 다시 처리
 *                             ↘ file_error → 다른 파일 선택
 *
 * data-model.md §8 UploadStatus 참조.
 */

import { useState, useRef } from "react";

// ---------------------------------------------------------------------------
// 타입
// ---------------------------------------------------------------------------

type UploadStatus =
  | "idle"
  | "validating"
  | "file_error"
  | "requesting_url"
  | "uploading"
  | "transfer_error"
  | "processing"
  | "processing_error"
  | "done";

type UploadState = {
  status: UploadStatus;
  uploadId: string | null;
  file: File | null;
  errorMessage: string | null;
  errorCode: string | null;
};

const INITIAL_STATE: UploadState = {
  status: "idle",
  uploadId: null,
  file: null,
  errorMessage: null,
  errorCode: null,
};

// ---------------------------------------------------------------------------
// 상수
// ---------------------------------------------------------------------------

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB
const MAX_HEIGHT = 15000; // px
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

// ---------------------------------------------------------------------------
// 헬퍼
// ---------------------------------------------------------------------------

function getStatusText(state: UploadState): string {
  switch (state.status) {
    case "idle":
      return "파일을 선택하세요.";
    case "validating":
      return "파일 검사 중...";
    case "file_error":
      return state.errorMessage ?? "파일을 다시 확인해 주세요.";
    case "requesting_url":
      return "업로드 준비 중...";
    case "uploading":
      return "파일 전송 중...";
    case "transfer_error":
      return `전송 실패: ${state.errorMessage ?? ""}`;
    case "processing":
      return "이미지 처리 중...";
    case "processing_error":
      return `처리 실패: ${state.errorMessage ?? ""}`;
    case "done":
      return "업로드 완료!";
  }
}

// ---------------------------------------------------------------------------
// 컴포넌트
// ---------------------------------------------------------------------------

interface Props {
  productId: string;
  uploadToken: string | undefined;
}

export default function UploadForm({ productId, uploadToken }: Props) {
  const [state, setState] = useState<UploadState>(INITIAL_STATE);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 파일 선택 핸들러
  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setState({ ...INITIAL_STATE, status: "validating", file });

    // 클라이언트 검증: MIME 타입
    if (!ALLOWED_TYPES.has(file.type)) {
      setState({
        status: "file_error",
        file,
        uploadId: null,
        errorMessage: "JPEG, PNG, WebP 파일만 업로드할 수 있습니다.",
        errorCode: "file_type",
      });
      return;
    }

    // 클라이언트 검증: 파일 크기
    if (file.size > MAX_FILE_SIZE) {
      setState({
        status: "file_error",
        file,
        uploadId: null,
        errorMessage: "파일 크기가 20MB를 초과합니다.",
        errorCode: "file_size",
      });
      return;
    }

    // 클라이언트 검증: 세로 길이
    const height = await getImageHeight(file);
    if (height > MAX_HEIGHT) {
      setState({
        status: "file_error",
        file,
        uploadId: null,
        errorMessage: `이미지 세로 길이(${height}px)가 15,000px를 초과합니다.`,
        errorCode: "height_exceeded",
      });
      return;
    }

    // 검증 통과 → 업로드 시작
    await startUpload(file, null);
  }

  // 세로 길이 측정
  function getImageHeight(file: File): Promise<number> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img.naturalHeight);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0); // 오류 시 0 반환 → 서버에서 file_problem으로 처리
      };
      img.src = url;
    });
  }

  // 업로드 플로우: 서명된 URL 발급 → PUT → 처리 요청
  async function startUpload(file: File, existingUploadId: string | null) {
    // Step 1: 서명된 URL 발급
    setState((prev) => ({
      ...prev,
      status: "requesting_url",
      file,
      uploadId: existingUploadId,
    }));

    let uploadId: string;
    let signedUrl: string;

    try {
      const res = await fetch(
        `/api/seller/products/${productId}/detail-image`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: uploadToken,
            contentType: file.type,
            uploadId: existingUploadId ?? undefined,
          }),
        }
      );

      if (!res.ok) {
        const data = (await res.json()) as { code?: string };
        setState((prev) => ({
          ...prev,
          status: "file_error",
          errorMessage: `업로드 준비 실패 (${data.code ?? res.status})`,
          errorCode: data.code ?? null,
        }));
        return;
      }

      const data = (await res.json()) as {
        uploadId: string;
        signedUrl: string;
      };
      uploadId = data.uploadId;
      signedUrl = data.signedUrl;
    } catch (err) {
      setState((prev) => ({
        ...prev,
        status: "transfer_error",
        uploadId: existingUploadId,
        errorMessage: (err as Error).message,
        errorCode: "network_error",
      }));
      return;
    }

    // Step 2: Supabase Storage에 직접 PUT 전송
    setState((prev) => ({
      ...prev,
      status: "uploading",
      uploadId,
    }));

    try {
      const putRes = await fetch(signedUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });

      if (!putRes.ok) {
        setState((prev) => ({
          ...prev,
          status: "transfer_error",
          uploadId,
          file,
          errorMessage: `파일 전송 실패 (${putRes.status})`,
          errorCode: "upload_failed",
        }));
        return;
      }
    } catch (err) {
      setState((prev) => ({
        ...prev,
        status: "transfer_error",
        uploadId,
        file,
        errorMessage: (err as Error).message,
        errorCode: "network_error",
      }));
      return;
    }

    // Step 3: 처리 요청
    setState((prev) => ({ ...prev, status: "processing" }));
    await requestProcess(file, uploadId);
  }

  async function requestProcess(file: File, uploadId: string) {
    try {
      const res = await fetch(
        `/api/seller/products/${productId}/detail-image/process`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: uploadToken,
            uploadId,
            contentType: file.type,
          }),
        }
      );

      const data = (await res.json()) as { code?: string };

      if (!res.ok) {
        const code = data.code ?? "processing_error";

        // 파일 자체 문제 → 다른 파일 선택
        if (
          code === "height_exceeded" ||
          code === "file_problem"
        ) {
          setState((prev) => ({
            ...prev,
            status: "file_error",
            uploadId,
            errorMessage:
              code === "height_exceeded"
                ? "이미지 세로 길이가 너무 깁니다."
                : "파일 형식이 올바르지 않거나 손상되었습니다.",
            errorCode: code,
          }));
          return;
        }

        // 처리·저장 실패 → 다시 처리 가능
        setState((prev) => ({
          ...prev,
          status: "processing_error",
          uploadId,
          file,
          errorMessage: `처리 실패 (${code})`,
          errorCode: code,
        }));
        return;
      }

      setState({
        status: "done",
        uploadId,
        file: null,
        errorMessage: null,
        errorCode: null,
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        status: "processing_error",
        uploadId,
        file,
        errorMessage: (err as Error).message,
        errorCode: "network_error",
      }));
    }
  }

  // "다시 올리기" 핸들러 (전송 실패 시)
  async function handleRetryUpload() {
    if (!state.file) return;
    await startUpload(state.file, state.uploadId);
  }

  // "다시 처리" 핸들러 (처리 실패 시)
  async function handleRetryProcess() {
    if (!state.file || !state.uploadId) return;
    setState((prev) => ({ ...prev, status: "processing" }));
    await requestProcess(state.file, state.uploadId);
  }

  const isLoading = [
    "validating",
    "requesting_url",
    "uploading",
    "processing",
  ].includes(state.status);

  return (
    <div>
      {/* 편집기로 만들기 링크 (FR-002, contracts/editor-route.md) */}
      <div className="mb-6">
        <a
          href={`/seller/products/${productId}/editor?token=${uploadToken ?? ""}`}
          className="inline-block px-4 py-2 bg-indigo-600 text-white rounded font-medium hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          편집기로 만들기
        </a>
      </div>

      {/* 파일 선택 영역 (FR-010: 키보드 조작 가능) */}
      <div className="mb-4">
        <label
          htmlFor="detail-image-input"
          className="block mb-2 font-medium cursor-pointer"
        >
          상세 이미지 선택
        </label>
        <input
          ref={fileInputRef}
          id="detail-image-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          disabled={isLoading}
          className="block"
        />
      </div>

      {/* 상태 안내 (FR-011: role=status aria-live=polite) */}
      <div role="status" aria-live="polite" className="mb-4 text-sm">
        {getStatusText(state)}
      </div>

      {/* 액션 버튼 — 상태별 분기 */}
      {state.status === "transfer_error" && state.file && (
        <button
          type="button"
          onClick={handleRetryUpload}
          className="px-4 py-2 bg-blue-600 text-white rounded"
        >
          다시 올리기
        </button>
      )}

      {state.status === "processing_error" && state.file && state.uploadId && (
        <button
          type="button"
          onClick={handleRetryProcess}
          className="px-4 py-2 bg-blue-600 text-white rounded"
        >
          다시 처리
        </button>
      )}

      {state.status === "file_error" && (
        <label
          htmlFor="detail-image-input-retry"
          className="inline-block px-4 py-2 bg-gray-200 rounded cursor-pointer"
        >
          다른 파일 선택
          <input
            id="detail-image-input-retry"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
      )}
    </div>
  );
}
