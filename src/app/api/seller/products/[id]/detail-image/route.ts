/**
 * POST /api/seller/products/{id}/detail-image
 *
 * 셀러용 서명된 업로드 URL 발급. Vercel 4.5MB body 한도를 우회하기 위해
 * 파일은 이 URL로 Supabase Storage에 직접 업로드한다.
 *
 * contracts/seller-upload-api.md 참조.
 */

import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

interface RequestBody {
  token?: string;
  contentType?: string;
  uploadId?: string;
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

  // 3. contentType 허용값 검사
  if (!body.contentType || !ALLOWED_CONTENT_TYPES.has(body.contentType)) {
    return NextResponse.json(
      { code: "invalid_content_type" },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();

  // 4. 상품 존재 확인
  const { data: product, error: productError } = await supabase
    .from("products")
    .select("id")
    .eq("id", productId)
    .single();

  if (productError || !product) {
    return NextResponse.json({ code: "product_not_found" }, { status: 404 });
  }

  // 5. uploadId 결정 (재시도 시 기존 값 유지, 신규 시 새로 생성)
  const effectiveUploadId = body.uploadId ?? crypto.randomUUID();
  const storagePath = `detail-originals/${productId}/${effectiveUploadId}`;

  // 6. 서명된 업로드 URL 발급
  const { data: signedData, error: signedError } = await supabase.storage
    .from("product-images")
    .createSignedUploadUrl(storagePath);

  if (signedError || !signedData) {
    return NextResponse.json({ code: "storage_error" }, { status: 500 });
  }

  return NextResponse.json({
    uploadId: effectiveUploadId,
    signedUrl: signedData.signedUrl,
  });
}
