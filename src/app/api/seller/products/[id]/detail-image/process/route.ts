/**
 * POST /api/seller/products/{id}/detail-image/process
 *
 * Storage에 업로드된 원본 이미지를 읽어 조각으로 분할·변환 후 DB에 저장한다.
 * products.active_upload_id를 원자적으로 갱신한다.
 *
 * contracts/seller-upload-api.md 참조.
 */

import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { processDetailImage, PipelineError } from "@/lib/detail-image/pipeline";
import { saveChunksAndActivate } from "@/lib/detail-image/queries";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

interface RequestBody {
  token?: string;
  uploadId?: string;
  contentType?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: productId } = await params;

  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return NextResponse.json({ code: "invalid_request" }, { status: 400 });
  }

  // 1. 토큰 검증
  if (body.token !== process.env.SELLER_UPLOAD_TOKEN) {
    return NextResponse.json({ code: "unauthorized" }, { status: 403 });
  }

  // 2. productId UUID 형식 검사
  if (!UUID_REGEX.test(productId)) {
    return NextResponse.json({ code: "invalid_product_id" }, { status: 400 });
  }

  // 3. uploadId 필수 검사
  if (!body.uploadId) {
    return NextResponse.json({ code: "missing_upload_id" }, { status: 400 });
  }

  // 4. contentType 허용값 검사 (있는 경우만)
  if (body.contentType && !ALLOWED_CONTENT_TYPES.has(body.contentType)) {
    return NextResponse.json(
      { code: "invalid_content_type" },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();

  // 5. 상품 존재 확인
  const { data: product, error: productError } = await supabase
    .from("products")
    .select("id")
    .eq("id", productId)
    .single();

  if (productError || !product) {
    return NextResponse.json({ code: "product_not_found" }, { status: 404 });
  }

  // 6. Storage에 원본 파일 존재 확인
  const storagePath = `detail-originals/${productId}/${body.uploadId}`;
  const { data: fileList, error: listError } = await supabase.storage
    .from("product-images")
    .list(`detail-originals/${productId}`, {
      search: body.uploadId,
    });

  if (listError || !fileList || fileList.length === 0) {
    return NextResponse.json({ code: "upload_not_found" }, { status: 404 });
  }

  // 7. 분할·변환 파이프라인 실행
  let chunks: Awaited<ReturnType<typeof processDetailImage>>;
  try {
    chunks = await processDetailImage(supabase, {
      storagePath,
      productId,
      uploadId: body.uploadId,
    });
  } catch (err) {
    if (err instanceof PipelineError) {
      if (
        err.code === "height_exceeded" ||
        err.code === "file_problem" ||
        err.code === "processing_error"
      ) {
        return NextResponse.json({ code: err.code }, { status: 422 });
      }
      // storage_error → 500
      return NextResponse.json({ code: err.code }, { status: 500 });
    }
    return NextResponse.json({ code: "processing_error" }, { status: 422 });
  }

  // 8. DB 저장 + active_upload_id 원자적 갱신
  try {
    await saveChunksAndActivate(supabase, productId, body.uploadId, chunks);
  } catch {
    return NextResponse.json({ code: "db_error" }, { status: 500 });
  }

  return NextResponse.json({
    chunks: chunks.map((c) => ({
      sequence: c.sequence,
      width: c.width,
      height: c.height,
    })),
  });
}
