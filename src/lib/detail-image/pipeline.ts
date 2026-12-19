/**
 * src/lib/detail-image/pipeline.ts
 *
 * 긴 상세 이미지 분할·변환 파이프라인. 서버 전용 (API 라우트·스크립트에서만 호출).
 *
 * 흐름: Storage 다운로드 → sharp metadata → 높이 검증 → 조각 분할 → WebP 변환 → Storage 업로드
 *
 * PipelineError 코드 구분:
 *   - file_problem:       metadata() 오류 · MIME 불일치 (파일 자체 문제 → "다른 파일 선택")
 *   - height_exceeded:    세로 길이 > 15000px → "다른 파일 선택"
 *   - processing_error:   extract() · webp() 중 오류 → "다시 처리"
 *   - storage_error:      Storage 업로드 실패 → "다시 처리" (500)
 */

import sharp, { type Metadata } from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";

export const CHUNK_HEIGHT = 1200; // 조각당 최대 높이 (px)
const MAX_HEIGHT = 15000; // 허용 최대 세로 길이 (px)
const WEBP_QUALITY = 80;
const BUCKET = "product-images";
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

// ---------------------------------------------------------------------------
// PipelineError
// ---------------------------------------------------------------------------

export type PipelineErrorCode =
  | "height_exceeded"
  | "file_problem"
  | "processing_error"
  | "storage_error";

export class PipelineError extends Error {
  constructor(
    public readonly code: PipelineErrorCode,
    message?: string
  ) {
    super(message ?? code);
    this.name = "PipelineError";
  }
}

// ---------------------------------------------------------------------------
// 반환 타입
// ---------------------------------------------------------------------------

export type ChunkResult = {
  sequence: number;
  width: number;
  height: number;
  storagePath: string;
  publicUrl: string;
};

// ---------------------------------------------------------------------------
// 메인 함수
// ---------------------------------------------------------------------------

/**
 * 원본 이미지를 Storage에서 다운로드하여 조각으로 분할·변환 후 Storage에 저장.
 *
 * @param supabase  서비스 롤 클라이언트 (RLS 우회)
 * @param storagePath  원본 파일 Storage 경로 (예: "detail-originals/{productId}/{uploadId}")
 * @param productId   상품 UUID
 * @param uploadId    업로드 세션 UUID (재시도 시 동일 값 유지)
 * @returns ChunkResult[] — sequence 오름차순
 */
export async function processDetailImage(
  supabase: SupabaseClient,
  {
    storagePath,
    productId,
    uploadId,
  }: {
    storagePath: string;
    productId: string;
    uploadId: string;
  }
): Promise<ChunkResult[]> {
  // 1. 원본 파일 다운로드
  const { data: fileBlob, error: downloadError } = await supabase.storage
    .from(BUCKET)
    .download(storagePath);

  if (downloadError || !fileBlob) {
    // API 라우트에서 존재 확인 후 호출하므로 다운로드 실패는 일시적 Storage 오류
    throw new PipelineError(
      "processing_error",
      `Storage download failed: ${downloadError?.message ?? "empty blob"}`
    );
  }

  const buffer = Buffer.from(await fileBlob.arrayBuffer());

  // 2. sharp metadata 분석 — 형식 미지원·손상 → file_problem
  let metadata: Metadata;
  try {
    metadata = await sharp(buffer).metadata();
  } catch (err) {
    throw new PipelineError(
      "file_problem",
      `Metadata extraction failed: ${(err as Error).message}`
    );
  }

  if (!metadata.format || !ALLOWED_FORMATS.has(metadata.format)) {
    throw new PipelineError(
      "file_problem",
      `Unsupported format: ${metadata.format ?? "unknown"}`
    );
  }

  const imgWidth = metadata.width ?? 0;
  const imgHeight = metadata.height ?? 0;

  // 3. 세로 길이 초과 검사
  if (imgHeight > MAX_HEIGHT) {
    throw new PipelineError(
      "height_exceeded",
      `Image height ${imgHeight}px exceeds limit of ${MAX_HEIGHT}px`
    );
  }

  // 4. 조각 수 계산
  const chunkCount = Math.ceil(imgHeight / CHUNK_HEIGHT);
  const results: ChunkResult[] = [];

  for (let i = 0; i < chunkCount; i++) {
    const top = i * CHUNK_HEIGHT;
    const chunkH = Math.min(CHUNK_HEIGHT, imgHeight - top);

    // 5. 조각 추출 + WebP 변환 — extract()·webp() 오류 → processing_error
    let chunkBuffer: Buffer;
    try {
      chunkBuffer = await sharp(buffer)
        .extract({ left: 0, top, width: imgWidth, height: chunkH })
        .webp({ quality: WEBP_QUALITY })
        .toBuffer();
    } catch (err) {
      throw new PipelineError(
        "processing_error",
        `Chunk ${i} processing failed: ${(err as Error).message}`
      );
    }

    // 6. Storage 업로드 (upsert: true — 재시도 시 덮어쓰기)
    const chunkPath = `detail-chunks/${productId}/${uploadId}/${i}.webp`;
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(chunkPath, chunkBuffer, {
        contentType: "image/webp",
        upsert: true,
      });

    if (uploadError) {
      throw new PipelineError(
        "storage_error",
        `Chunk ${i} upload failed: ${uploadError.message}`
      );
    }

    const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(chunkPath);

    results.push({
      sequence: i,
      width: imgWidth,
      height: chunkH,
      storagePath: chunkPath,
      publicUrl: urlData.publicUrl,
    });
  }

  return results;
}
