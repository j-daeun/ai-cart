/**
 * src/lib/detail-image/queries.ts
 *
 * image_chunks 테이블 관련 DB 쿼리. 서버 전용.
 *
 * saveChunksAndActivate: 조각 upsert → active_upload_id 갱신 → 구 조각 삭제
 * fetchDetailChunks:     sequence ASC 조각 목록 조회
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { DetailImageChunk } from "@/types/product";
import type { ChunkResult } from "./pipeline";

// ---------------------------------------------------------------------------
// saveChunksAndActivate
// ---------------------------------------------------------------------------

/**
 * 새 조각 세트를 DB에 저장하고 active_upload_id를 원자적으로 교체한다.
 *
 * 순서:
 * 1. image_chunks upsert (ON CONFLICT product_id+upload_id+sequence DO UPDATE)
 * 2. products.active_upload_id = newUploadId
 * 3. 구 upload_id 조각 DELETE
 * 4. 구 Storage 조각 경로 remove (best-effort, 실패해도 무시)
 *
 * 2번이 완료된 뒤 3·4번이 실패해도 기능에 영향 없음 (구 조각만 Storage에 잔류).
 */
export async function saveChunksAndActivate(
  supabase: SupabaseClient,
  productId: string,
  uploadId: string,
  chunks: ChunkResult[]
): Promise<void> {
  // 1. 현재 active_upload_id 조회 (삭제 대상 파악용)
  const { data: productRow } = await supabase
    .from("products")
    .select("active_upload_id")
    .eq("id", productId)
    .single();

  const prevUploadId: string | null = productRow?.active_upload_id ?? null;

  // 2. image_chunks upsert
  const rows = chunks.map((c) => ({
    product_id: productId,
    upload_id: uploadId,
    sequence: c.sequence,
    width: c.width,
    height: c.height,
    storage_path: c.storagePath,
    public_url: c.publicUrl,
  }));

  const { error: upsertError } = await supabase
    .from("image_chunks")
    .upsert(rows, { onConflict: "product_id,upload_id,sequence" });

  if (upsertError) {
    throw new Error(`image_chunks upsert failed: ${upsertError.message}`);
  }

  // 3. products.active_upload_id 원자적 갱신 ← 이 시점이 "커밋"
  const { error: updateError } = await supabase
    .from("products")
    .update({ active_upload_id: uploadId })
    .eq("id", productId);

  if (updateError) {
    throw new Error(`products update failed: ${updateError.message}`);
  }

  // 4. 구 조각 삭제 (active_upload_id 갱신 후이므로 구 조각은 더 이상 표시 안 됨)
  if (prevUploadId && prevUploadId !== uploadId) {
    // Storage 경로를 먼저 조회 후 삭제 (순서 중요: DELETE 전에 경로 확보)
    const { data: oldRows } = await supabase
      .from("image_chunks")
      .select("storage_path")
      .eq("product_id", productId)
      .eq("upload_id", prevUploadId);

    // 구 image_chunks DB 행 삭제
    await supabase
      .from("image_chunks")
      .delete()
      .eq("product_id", productId)
      .eq("upload_id", prevUploadId);

    // 구 Storage 조각 삭제 (best-effort, 실패해도 기능에 영향 없음)
    if (oldRows && oldRows.length > 0) {
      await supabase.storage
        .from("product-images")
        .remove(oldRows.map((r: { storage_path: string }) => r.storage_path));
    }
  }
}

// ---------------------------------------------------------------------------
// fetchDetailChunks
// ---------------------------------------------------------------------------

/**
 * 특정 upload_id에 속한 조각을 sequence ASC 순으로 조회한다.
 *
 * active_upload_id가 있는 경우에만 호출하므로 빈 배열도 유효한 반환값.
 */
export async function fetchDetailChunks(
  supabase: SupabaseClient,
  productId: string,
  uploadId: string
): Promise<DetailImageChunk[]> {
  const { data, error } = await supabase
    .from("image_chunks")
    .select("sequence, width, height, public_url")
    .eq("product_id", productId)
    .eq("upload_id", uploadId)
    .order("sequence", { ascending: true });

  if (error) {
    throw new Error(`fetchDetailChunks failed: ${error.message}`);
  }

  return (data ?? []).map((row) => ({
    sequence: row.sequence as number,
    width: row.width as number,
    height: row.height as number,
    url: row.public_url as string,
  }));
}
