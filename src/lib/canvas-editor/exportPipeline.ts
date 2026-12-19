/**
 * Export pipeline — PNG 생성 → S4 업로드·분할 파이프라인 재사용 (FR-019~021, FR-028~033)
 * contracts/editor-route.md §재시도 흐름 참조
 */

import type Konva from "konva";
import { EXPORT_PIXEL_RATIO } from "./constants";
import type { ExportSession } from "./types";

interface RunExportOptions {
  stage: Konva.Stage;
  productId: string;
  uploadToken: string;
  existingSession: ExportSession | null;
  onSessionUpdate: (session: ExportSession) => void;
  onDone: () => void;
}

export async function runExportPipeline({
  stage,
  productId,
  uploadToken,
  existingSession,
  onSessionUpdate,
  onDone,
}: RunExportOptions): Promise<void> {
  // Determine retry start point
  let pngBlob: Blob | null = existingSession?.pngBlob ?? null;
  let uploadId: string | null = existingSession?.uploadId ?? null;
  const retryFrom = existingSession?.failureType ?? null;

  // ① PNG generation (skip if retrying from transfer/processing with existing blob)
  if (retryFrom === null || retryFrom === "png_generation" || pngBlob === null) {
    onSessionUpdate({
      stage: "generating",
      pngBlob: null,
      uploadId,
      failureType: null,
      errorHint: null,
    });

    try {
      // Konva v10: toBlob() returns Promise<Blob> directly
      pngBlob = await stage.toBlob({
        pixelRatio: EXPORT_PIXEL_RATIO,
        mimeType: "image/png",
      });
    } catch (err) {
      onSessionUpdate({
        stage: "failed",
        pngBlob: null,
        uploadId,
        failureType: "png_generation",
        errorHint: `PNG 생성 실패: ${(err as Error).message}`,
      });
      return;
    }
  }

  // ② Request signed URL (skip if retrying from processing with existing uploadId)
  if (retryFrom !== "processing") {
    onSessionUpdate({
      stage: "uploading",
      pngBlob,
      uploadId,
      failureType: null,
      errorHint: null,
    });

    let signedUrl: string;

    try {
      const res = await fetch(
        `/api/seller/products/${productId}/detail-image`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: uploadToken,
            contentType: "image/png",
            uploadId: uploadId ?? undefined,
          }),
        },
      );

      if (!res.ok) {
        const data = (await res.json()) as { code?: string };
        onSessionUpdate({
          stage: "failed",
          pngBlob,
          uploadId,
          failureType: "transfer",
          errorHint: `업로드 준비 실패 (${data.code ?? res.status})`,
        });
        return;
      }

      const data = (await res.json()) as { uploadId: string; signedUrl: string };
      uploadId = data.uploadId;
      signedUrl = data.signedUrl;
    } catch (err) {
      onSessionUpdate({
        stage: "failed",
        pngBlob,
        uploadId,
        failureType: "transfer",
        errorHint: (err as Error).message,
      });
      return;
    }

    // ③ PUT to Supabase Storage
    try {
      const putRes = await fetch(signedUrl, {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: pngBlob,
      });

      if (!putRes.ok) {
        onSessionUpdate({
          stage: "failed",
          pngBlob, // preserve for retry (FR-029)
          uploadId,
          failureType: "transfer",
          errorHint: `파일 전송 실패 (${putRes.status})`,
        });
        return;
      }
    } catch (err) {
      onSessionUpdate({
        stage: "failed",
        pngBlob,
        uploadId,
        failureType: "transfer",
        errorHint: (err as Error).message,
      });
      return;
    }
  }

  // ④ Process (split/convert)
  onSessionUpdate({
    stage: "processing",
    pngBlob,
    uploadId,
    failureType: null,
    errorHint: null,
  });

  try {
    const res = await fetch(
      `/api/seller/products/${productId}/detail-image/process`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: uploadToken,
          uploadId,
          contentType: "image/png",
        }),
      },
    );

    const data = (await res.json()) as { code?: string };

    if (!res.ok) {
      const code = data.code ?? "processing_error";

      if (code === "height_exceeded" || code === "file_problem") {
        // File problem: no retry (FR-031)
        onSessionUpdate({
          stage: "failed",
          pngBlob: null,
          uploadId,
          failureType: "file_problem",
          errorHint:
            code === "height_exceeded"
              ? "이미지 높이가 너무 큽니다. 버그로 간주합니다."
              : "파일 형식이 올바르지 않거나 손상되었습니다.",
        });
        return;
      }

      onSessionUpdate({
        stage: "failed",
        pngBlob,
        uploadId,
        failureType: "processing",
        errorHint: `처리 실패 (${code})`,
      });
      return;
    }

    // Success
    onSessionUpdate({
      stage: "done",
      pngBlob: null,
      uploadId,
      failureType: null,
      errorHint: null,
    });
    onDone();
  } catch (err) {
    onSessionUpdate({
      stage: "failed",
      pngBlob,
      uploadId,
      failureType: "processing",
      errorHint: (err as Error).message,
    });
  }
}
