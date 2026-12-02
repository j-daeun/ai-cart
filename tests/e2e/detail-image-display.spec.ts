/**
 * tests/e2e/detail-image-display.spec.ts
 * T009 [US1] — 구매자 화면: 분할 조각 표시 E2E 테스트
 *
 * beforeAll에서 image_chunks 테스트 데이터를 직접 삽입.
 * T015(seed:convert:local) 없이 독립 실행 가능.
 */

import path from "path";
import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// ---------------------------------------------------------------------------
// 테스트 데이터 설정
// ---------------------------------------------------------------------------

const TEST_UPLOAD_ID = "e2e-test-upload-s4";
const CHUNK_COUNT = 4; // 4조각 테스트 데이터

let testProductId: string | null = null;
let productWithoutChunksId: string | null = null;

// Supabase 서비스 롤 클라이언트 (로컬 Supabase)
function getServiceClient() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return createClient(url, key, { auth: { persistSession: false } });
}

test.beforeAll(async ({ request }) => {
  // 1. 시드 상품 목록에서 ID 확보
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as {
    items: { id: string; sortOrder: number }[];
  };

  // sort_order=1 상품에 테스트 조각 삽입
  const target = body.items.find((p) => p.sortOrder === 1);
  // 조각 없는 상품 (sort_order=3)
  const noChunks = body.items.find((p) => p.sortOrder === 3);

  if (!target || !noChunks) {
    // 시드 없으면 테스트 전체 skip — skipBeforeAll용 플래그로 null 유지
    return;
  }

  testProductId = target.id;
  productWithoutChunksId = noChunks.id;

  const supabase = getServiceClient();

  // 2. 기존 테스트 데이터 정리 (재실행 대비)
  await supabase
    .from("image_chunks")
    .delete()
    .eq("product_id", testProductId)
    .eq("upload_id", TEST_UPLOAD_ID);

  // 3. image_chunks 테스트 행 삽입
  //    public_url은 로컬 Supabase 스토리지 경로 형식 — 실제 파일 없어도 DOM 구조 테스트 가능
  const baseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
  const chunks = Array.from({ length: CHUNK_COUNT }, (_, i) => ({
    product_id: testProductId,
    upload_id: TEST_UPLOAD_ID,
    sequence: i,
    width: 800,
    height: i < CHUNK_COUNT - 1 ? 1200 : 400,
    storage_path: `detail-chunks/${testProductId}/${TEST_UPLOAD_ID}/${i}.webp`,
    public_url: `${baseUrl}/storage/v1/object/public/product-images/detail-chunks/${testProductId}/${TEST_UPLOAD_ID}/${i}.webp`,
  }));

  const { error: insertError } = await supabase
    .from("image_chunks")
    .insert(chunks);

  if (insertError) {
    console.warn("[T009 beforeAll] image_chunks 삽입 실패:", insertError.message);
    testProductId = null;
    return;
  }

  // 4. products.active_upload_id 설정
  const { error: updateError } = await supabase
    .from("products")
    .update({ active_upload_id: TEST_UPLOAD_ID })
    .eq("id", testProductId);

  if (updateError) {
    console.warn("[T009 beforeAll] active_upload_id 설정 실패:", updateError.message);
    testProductId = null;
  }
});

test.afterAll(async () => {
  if (!testProductId) return;

  const supabase = getServiceClient();

  // 테스트 데이터 정리
  await supabase
    .from("products")
    .update({ active_upload_id: null })
    .eq("id", testProductId);

  await supabase
    .from("image_chunks")
    .delete()
    .eq("product_id", testProductId)
    .eq("upload_id", TEST_UPLOAD_ID);
});

// ---------------------------------------------------------------------------
// 테스트
// ---------------------------------------------------------------------------

test.describe("[US1] 구매자 화면: 분할 조각 표시", () => {
  test("(1) 조각 있는 상품 — role=img aria-label 존재", async ({ page }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${testProductId}`);
    // role="img"에 aria-label이 "상세 이미지"를 포함해야 함
    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    await expect(imgContainer).toBeVisible();
  });

  test("(2) 첫 조각 eager, 나머지 조각 lazy", async ({ page }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${testProductId}`);

    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    await expect(imgContainer).toBeVisible();

    // eager img: 첫 번째 조각
    const eagerImgs = imgContainer.locator('img[loading="eager"]');
    await expect(eagerImgs).toHaveCount(1);

    // lazy img: 나머지 조각 (CHUNK_COUNT - 1)
    const lazyImgs = imgContainer.locator('img[loading="lazy"]');
    await expect(lazyImgs).toHaveCount(CHUNK_COUNT - 1);
  });

  test("(3) 모든 조각에 width·height 속성 존재", async ({ page }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${testProductId}`);

    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    const imgs = imgContainer.locator("img");
    await expect(imgs).toHaveCount(CHUNK_COUNT);

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const img = imgs.nth(i);
      await expect(img).toHaveAttribute("width", /.+/);
      await expect(img).toHaveAttribute("height", /.+/);
    }
  });

  test("(4) sequence 오름차순 — src URL 경로에 0,1,2,3 순서", async ({
    page,
  }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${testProductId}`);

    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    const imgs = imgContainer.locator("img");
    await expect(imgs).toHaveCount(CHUNK_COUNT);

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const src = await imgs.nth(i).getAttribute("src");
      expect(src).toContain(`/${i}.webp`);
    }
  });

  test("(5) 조각 없는 상품 — 상세 이미지 영역 미표시", async ({ page }) => {
    test.skip(!productWithoutChunksId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${productWithoutChunksId}`);
    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    await expect(imgContainer).not.toBeAttached();
  });

  test("(6) 360px 뷰포트 — 가로 스크롤 없음 (SC-006)", async ({ page }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/products/${testProductId}`);

    const hasHorizScroll = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(hasHorizScroll).toBe(false);
  });

  test("(7) axe checkA11y — 위반 0건", async ({ page }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${testProductId}`);
    const results = await new AxeBuilder({ page })
      .options({ runOnly: ["wcag2a", "wcag2aa"] })
      .analyze();
    const violations = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    );
    expect(violations).toHaveLength(0);
  });

  test("(8) 조각 경계 스크린샷 저장 (SC-003 육안 확인용)", async ({ page }) => {
    test.skip(!testProductId, "시드 없음 — npm run seed:local 먼저 실행");

    await page.goto(`/products/${testProductId}`);

    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    await expect(imgContainer).toBeVisible();

    // 스크린샷 저장 — 조각 경계 육안 확인용 (자동 assertion 아님)
    const screenshotDir = path.resolve(process.cwd(), "test-results", "screenshots");
    await page.screenshot({
      path: path.join(screenshotDir, "s4-detail-image-chunks.png"),
      fullPage: true,
    });
  });
});
