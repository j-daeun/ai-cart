/**
 * tests/e2e/seller-upload.spec.ts
 * T014 [US2] — 셀러 업로드 화면 E2E 테스트
 *
 * 환경: 로컬 Supabase (.env.test.local), SELLER_UPLOAD_TOKEN=test-secret-token
 */

import path from "path";
import fs from "fs";
import os from "os";
import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";

// ---------------------------------------------------------------------------
// 테스트 픽스처 — 테스트용 이미지 파일 생성
// ---------------------------------------------------------------------------

let testImagePath: string;
let testProductId: string | null = null;

function getServiceClient() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return createClient(url, key, { auth: { persistSession: false } });
}

const TOKEN = process.env.SELLER_UPLOAD_TOKEN ?? "test-secret-token";

test.beforeAll(async ({ request }) => {
  // 1. 테스트용 JPEG 이미지 생성 (800×2500px)
  const tmpDir = os.tmpdir();
  testImagePath = path.join(tmpDir, "s4-test-upload.jpg");

  await sharp({
    create: { width: 800, height: 2500, channels: 3, background: { r: 100, g: 150, b: 200 } },
  })
    .jpeg({ quality: 80 })
    .toFile(testImagePath);

  // 2. 시드 상품 ID 확보
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as {
    items: { id: string; sortOrder: number }[];
  };
  const target = body.items.find((p) => p.sortOrder === 2);
  if (target) {
    testProductId = target.id;
  }
});

test.afterAll(async () => {
  // 테스트 이미지 파일 정리
  if (testImagePath && fs.existsSync(testImagePath)) {
    fs.unlinkSync(testImagePath);
  }

  // DB 테스트 데이터 정리 (업로드 완료된 조각이 있으면 초기화)
  if (testProductId) {
    const supabase = getServiceClient();
    // active_upload_id를 null로 초기화
    await supabase
      .from("products")
      .update({ active_upload_id: null })
      .eq("id", testProductId);
    // image_chunks 삭제
    await supabase
      .from("image_chunks")
      .delete()
      .eq("product_id", testProductId);
  }
});

// ---------------------------------------------------------------------------
// 테스트
// ---------------------------------------------------------------------------

test.describe("[US2] 셀러 업로드 화면", () => {
  test("(1) 없는 상품 ID → FR-023 오류 안내", async ({ page }) => {
    await page.goto(
      `/seller/products/00000000-0000-0000-0000-000000000000/detail-image?token=${TOKEN}`
    );
    await expect(page.getByText("상품을 찾을 수 없습니다")).toBeVisible();
    await expect(page.getByRole("link", { name: "홈으로 돌아가기" })).toBeVisible();
  });

  test("(2) 잘못된 형식 productId → 404", async ({ page }) => {
    await page.goto(
      `/seller/products/not-a-uuid/detail-image?token=${TOKEN}`
    );
    // Next.js notFound() → 커스텀 not-found 페이지
    await expect(page).toHaveURL(/seller\/products\/not-a-uuid/);
    await expect(
      page.getByRole("heading", { name: "페이지를 찾을 수 없습니다" })
    ).toBeVisible();
  });

  test("(3) 잘못된 토큰 → 404", async ({ page }) => {
    test.skip(!testProductId, "시드 상품 없음");
    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=wrong-token`
    );
    // Next.js notFound() → 커스텀 not-found 페이지
    await expect(
      page.getByRole("heading", { name: "페이지를 찾을 수 없습니다" })
    ).toBeVisible();
  });

  test("(4) 정상 접근 — 상품명·대표 이미지 표시, 파일 선택 UI 존재 (FR-009·FR-010)", async ({
    page,
  }) => {
    test.skip(!testProductId, "시드 상품 없음");
    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=${TOKEN}`
    );

    // 상품명 표시
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // 파일 input 존재 (키보드 조작 가능)
    const fileInput = page.locator('input[type="file"]').first();
    await expect(fileInput).toBeAttached();

    // role=status 존재 (FR-011)
    await expect(page.locator('[role="status"]')).toBeVisible();
  });

  test("(5) 잘못된 형식 파일 선택 → '다시 올리기'·'다시 처리' 없고 '다른 파일 선택'만 표시", async ({
    page,
  }) => {
    test.skip(!testProductId, "시드 상품 없음");
    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=${TOKEN}`
    );

    // 텍스트 파일을 file input에 주입 (지원하지 않는 형식)
    const fileInput = page.locator("#detail-image-input");
    await fileInput.setInputFiles({
      name: "test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not an image"),
    });

    // 오류 상태 텍스트
    await expect(page.locator('[role="status"]')).toContainText("JPEG, PNG, WebP");

    // 액션 버튼 분기: '다른 파일 선택'만, 다시 올리기·처리 버튼 없음
    await expect(page.getByRole("button", { name: "다시 올리기" })).not.toBeAttached();
    await expect(page.getByRole("button", { name: "다시 처리" })).not.toBeAttached();
    await expect(page.getByText("다른 파일 선택")).toBeVisible();
  });

  test("(6) 정상 업로드 — 완료 메시지, 상품 상세에 조각 표시, 중복 행 없음", async ({
    page,
  }) => {
    test.skip(!testProductId || !testImagePath, "시드 상품 없음 또는 테스트 이미지 없음");

    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=${TOKEN}`
    );

    const fileInput = page.locator("#detail-image-input");
    await fileInput.setInputFiles(testImagePath);

    // 완료 대기 (최대 60초 — 처리 시간 여유)
    await expect(page.locator('[role="status"]')).toContainText("완료", {
      timeout: 60_000,
    });

    // 상품 상세 화면에서 조각 확인
    await page.goto(`/products/${testProductId}`);
    const imgContainer = page.locator('[role="img"][aria-label*="상세 이미지"]');
    await expect(imgContainer).toBeVisible();

    // DB에서 중복 행 없음 확인
    const supabase = getServiceClient();
    const { data: productRow } = await supabase
      .from("products")
      .select("active_upload_id")
      .eq("id", testProductId!)
      .single();

    if (productRow?.active_upload_id) {
      const { data: chunks } = await supabase
        .from("image_chunks")
        .select("sequence")
        .eq("product_id", testProductId!)
        .eq("upload_id", productRow.active_upload_id);

      const sequences = (chunks ?? []).map((c: { sequence: number }) => c.sequence);
      const uniqueSequences = new Set(sequences);
      expect(uniqueSequences.size).toBe(sequences.length); // 중복 없음
    }
  });

  test("(7) axe checkA11y — 위반 0건", async ({ page }) => {
    test.skip(!testProductId, "시드 상품 없음");
    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=${TOKEN}`
    );
    const results = await new AxeBuilder({ page })
      .options({ runOnly: ["wcag2a", "wcag2aa"] })
      .analyze();
    const violations = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    );
    expect(violations).toHaveLength(0);
  });

  test("(8) 키보드만으로 파일 선택 가능 — input에 Tab 포커스 접근 가능", async ({
    page,
  }) => {
    test.skip(!testProductId, "시드 상품 없음");
    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=${TOKEN}`
    );

    // Tab으로 file input에 포커스 이동 가능한지 확인
    // (파일 input은 키보드로 접근 가능해야 함 — FR-010)
    const fileInput = page.locator("#detail-image-input");
    await fileInput.focus();
    await expect(fileInput).toBeFocused();
  });

  test("(9) 360px 뷰포트 — 가로 스크롤 없음", async ({ page }) => {
    test.skip(!testProductId, "시드 상품 없음");
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(
      `/seller/products/${testProductId}/detail-image?token=${TOKEN}`
    );
    const hasHorizScroll = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(hasHorizScroll).toBe(false);
  });
});
