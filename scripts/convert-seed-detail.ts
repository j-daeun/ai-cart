/**
 * scripts/convert-seed-detail.ts
 *
 * 로컬 Supabase에 시드된 15개 상세 이미지를 조각으로 분할·변환한다.
 *
 * 사용:
 *   npm run seed:convert:local   # .env.test.local 주입
 *
 * 환경 변수 (.env.test.local):
 *   NEXT_PUBLIC_SUPABASE_URL   / SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * 안전장치: .env.local (원격 Supabase)가 로드된 경우 실행 거부.
 */

import { createClient } from "@supabase/supabase-js";
import { processDetailImage } from "../src/lib/detail-image/pipeline.js";
import { saveChunksAndActivate } from "../src/lib/detail-image/queries.js";

// ---------------------------------------------------------------------------
// 원격 Supabase 안전장치
// ---------------------------------------------------------------------------

// dotenv-cli가 .env.test.local을 주입한 뒤 실행되므로
// 원격 URL(supabase.co)이 감지되면 실수로 원격을 건드리지 않도록 중단.
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  process.env.SUPABASE_URL ??
  "";

if (supabaseUrl.includes("supabase.co")) {
  console.error(
    "[convert-seed-detail] 오류: 원격 Supabase URL이 감지됩니다.\n" +
      "  이 스크립트는 로컬 환경 전용입니다.\n" +
      "  'npm run seed:convert:local' (dotenv -e .env.test.local) 로 실행하세요."
  );
  process.exit(1);
}

const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

if (!supabaseUrl || !serviceRoleKey) {
  console.error(
    "[convert-seed-detail] 오류: NEXT_PUBLIC_SUPABASE_URL(또는 SUPABASE_URL) 및 " +
      "SUPABASE_SERVICE_ROLE_KEY가 필요합니다."
  );
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 메인
// ---------------------------------------------------------------------------

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false },
});

async function main() {
  console.log("[convert-seed-detail] 시작 — 로컬 Supabase:", supabaseUrl);

  // 1. 아직 변환되지 않은 상세 이미지가 있는 상품 조회 (최대 15개)
  const { data: products, error: productError } = await supabase
    .from("products")
    .select("id, detail_image_id")
    .not("detail_image_id", "is", null)
    .is("active_upload_id", null)
    .limit(15);

  if (productError) {
    console.error("[convert-seed-detail] 상품 조회 실패:", productError.message);
    process.exit(1);
  }

  if (!products || products.length === 0) {
    console.log("[convert-seed-detail] 변환할 상품이 없습니다.");
    console.log(
      "  모두 변환됐거나 detail_image_id가 없는 상품만 존재합니다."
    );
    process.exit(0);
  }

  console.log(`[convert-seed-detail] 변환 대상: ${products.length}개 상품`);

  let successCount = 0;
  let failCount = 0;

  for (const product of products) {
    const productId = product.id as string;
    const detailImageId = product.detail_image_id as string;

    // 2. images 테이블에서 원본 storage_path 조회
    const { data: image, error: imageError } = await supabase
      .from("images")
      .select("storage_path")
      .eq("id", detailImageId)
      .single();

    if (imageError || !image) {
      console.warn(
        `  [${productId}] images 테이블에서 storage_path 조회 실패: ${imageError?.message ?? "null"}`
      );
      failCount++;
      continue;
    }

    const storagePath = image.storage_path as string;
    const uploadId = crypto.randomUUID();

    process.stdout.write(`  [${productId}] ${storagePath} → 처리 중...`);

    try {
      // 3. 파이프라인 실행 (Storage 다운로드 → 분할·변환 → 업로드)
      const chunks = await processDetailImage(supabase, {
        storagePath,
        productId,
        uploadId,
      });

      // 4. DB 저장 + active_upload_id 갱신
      await saveChunksAndActivate(supabase, productId, uploadId, chunks);

      process.stdout.write(` ✓ (${chunks.length}조각)\n`);
      successCount++;
    } catch (err) {
      process.stdout.write(` ✗\n`);
      console.error(
        `    오류: ${err instanceof Error ? err.message : String(err)}`
      );
      failCount++;
    }
  }

  console.log(
    `\n[convert-seed-detail] 완료 — 성공: ${successCount}, 실패: ${failCount}`
  );

  if (failCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[convert-seed-detail] 예기치 않은 오류:", err);
  process.exit(1);
});
